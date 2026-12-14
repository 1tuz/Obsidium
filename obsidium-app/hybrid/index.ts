import { constants, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, lstatSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, relative } from "node:path";
import { chunk, type MarkdownChunk } from "./chunk.ts";
import { hash, home, revision, start, type Encoder } from "./runtime.ts";

export type Passage = MarkdownChunk & { path: string };
export const ignored = (name: string) => /^\.|^agent-rules$|^_(sidebar|coverpage|navbar)\.md$/i.test(name);
export const format = (p: Passage, model: Encoder) => model.startsWith("gemma")
  ? "title: " + p.title + " | text: " + p.text : p.title + "\n" + p.text;

function files(dir: string): string[] {
  if (realpathSync(dir) !== dir) throw Error("source_changed");
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    if (ignored(f.name)) return [];
    const path = join(dir, f.name);
    if (f.isDirectory()) return files(path);
    return f.isFile() && /\.md$/i.test(f.name) ? [path] : [];
  });
}

function database(base: string, model: Encoder | "lexical", readOnly: boolean, prefix = "") {
  const dir = join(home, hash(base).slice(0, 16));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, prefix + model + ".sqlite");
  if (readOnly && !existsSync(path)) throw Error("Run index --model " + model + " first");
  return new DatabaseSync(path, { readOnly });
}

export async function build(model: Encoder | "lexical", base: string, folders: string[], prefix = "") {
  const t = performance.now();
  const db = database(base, model, false, prefix);
  db.exec(`CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, digest TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS vectors(key TEXT PRIMARY KEY, v BLOB);`);
  const old = new Map(db.prepare("SELECT path,digest,data FROM docs").all().map(row => [row.path, row]));
  const docs = [];
  const needed = new Map<string, string>();
  let changed = 0;
  for (const folder of folders) {
    const dir = join(base, folder);
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) continue;
    for (const file of files(dir).sort()) {
      const path = relative(base, file);
      if (realpathSync(file) !== file) throw Error("source_changed");
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
      let markdown: string;
      try {
        const before = fstatSync(fd, { bigint: true });
        markdown = readFileSync(fd, "utf8");
        const after = fstatSync(fd, { bigint: true });
        if (before.ino !== after.ino || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || realpathSync(file) !== file) throw Error("source_changed");
      } finally { closeSync(fd); }
      const digest = hash("2:" + (model === "lexical" ? model : revision(model)) + markdown);
      const prev = old.get(path);
      let data;
      if (prev?.digest === digest) data = prev.data as string;
      else {
        changed++;
        const parts = chunk(path, markdown).filter(p => p.text.trim()).map(part => {
          const p = { ...part, path };
          if (model === "lexical") return p;
          const input = format(p, model);
          const key = hash(revision(model) + input);
          needed.set(key, input);
          return { ...p, key };
        });
        data = JSON.stringify(parts);
      }
      docs.push({ path, data, digest, dirty: prev?.digest !== digest });
      old.delete(path);
    }
  }
  if (!docs.length) throw Error("Empty source. Previous index retained.");
  const chunks = docs.reduce((n, d) => n + JSON.parse(d.data).length, 0);
  for (const row of db.prepare("SELECT key FROM vectors").iterate()) needed.delete(String(row.key));
  let seconds = 0;
  try {
    if (needed.size && model !== "lexical") {
      const engine = await start(model);
      const rows = [...needed];
      const put = db.prepare("INSERT OR IGNORE INTO vectors VALUES (?,?)");
      const begin = performance.now();
      try {
        for (let i = 0; i < rows.length; i += 32) {
          const batch = rows.slice(i, i + 32);
          const vectors = await engine.embed(batch.map(r => r[1]));
          db.exec("BEGIN");
          vectors.forEach((v, j) => put.run(batch[j][0], Buffer.from(v.buffer)));
          db.exec("COMMIT");
          if (i % 512 === 0) console.error(model, i + batch.length, "/", rows.length, Math.round(performance.now() - begin), "ms");
        }
        seconds = (performance.now() - begin) / 1000;
      } finally { await engine.close(); }
    }
    if (changed || old.size) {
      db.exec("BEGIN IMMEDIATE");
      const save = db.prepare("INSERT OR REPLACE INTO docs VALUES (?,?,?)");
      for (const { path, digest, data, dirty } of docs) if (dirty) save.run(path, digest, data);
      for (const path of old.keys()) db.prepare("DELETE FROM docs WHERE path=?").run(path);
      db.exec("DELETE FROM vectors WHERE key NOT IN (SELECT json_extract(value,'$.key') FROM docs,json_each(docs.data))");
      db.exec("COMMIT");
    }
    return { model, files: docs.length, changed, removed: old.size, chunks, encoded: needed.size, seconds,
      totalSeconds: (performance.now() - t) / 1000 };
  } finally { db.close(); }
}

export function load(model: Encoder | "lexical", base: string, prefix = "") {
  const db = database(base, model, true, prefix);
  try {
    db.exec("BEGIN");
    const parts: Passage[] = [];
    const vectors: Float32Array[] = [];
    const get = db.prepare("SELECT v FROM vectors WHERE key=?");
    for (const doc of db.prepare("SELECT data FROM docs ORDER BY path").iterate()) {
      for (const p of JSON.parse(String(doc.data))) {
        parts.push(p);
        if (model !== "lexical") {
          const bytes = get.get(p.key)?.v as Uint8Array;
          if (!bytes) throw Error("Incomplete index, run index again");
          vectors.push(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4));
        }
      }
    }
    if (!parts.length) throw Error("Index not ready");
    return { parts, vectors };
  } finally { db.close(); }
}
