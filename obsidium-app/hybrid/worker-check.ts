import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { Lexical } from "./lexical.ts";
import { fingerprint, validate } from "./worker.ts";

test("lexical ranking and request validation", () => {
  const lex = new Lexical([{ title: "First", text: "unique search phrase" }, { title: "Second", text: "another text" }]);
  assert.equal(lex.search("unique", 2)[0].id, 0);
  const request = { root: "/tmp/workspace", query: "", tags: [], limit: 4, autoIndex: true, idleSeconds: 60, reindex: true };
  assert.equal(validate(request).root, request.root);
  assert.throws(() => validate({ ...request, folder: "../private" }));
  assert.throws(() => validate({ ...request, root: "/tmp/../tmp/workspace" }));
});

test("workspace opt-in and source change detection use isolated fixtures", async () => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "hybrid-test-")));
  const home = join(temp, "home"), root = join(temp, "workspace"), docs = join(root, "notes");
  mkdirSync(docs, { recursive: true });
  mkdirSync(join(home, ".local/share/obsidium/hybrid"), { recursive: true });
  writeFileSync(join(home, ".local/share/obsidium/hybrid/workspaces.json"), JSON.stringify({ [root]: ["notes"] }));
  writeFileSync(join(docs, "note.md"), "first");
  const initial = fingerprint(root, ["notes"]);
  writeFileSync(join(docs, "note.md"), "changed");
  assert.notEqual(fingerprint(root, ["notes"]), initial);
  symlinkSync(temp, join(docs, "link"));
  const withLink = fingerprint(root, ["notes"]);
  writeFileSync(join(temp, "outside.md"), "not indexed");
  assert.equal(fingerprint(root, ["notes"]), withLink);
  const child = spawn(process.execPath, [new URL("./worker.ts", import.meta.url).pathname], { env: { ...process.env, HOME: home }, stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function send(data: object) { child.stdin.write(JSON.stringify(data) + "\n"); const line = await lines.next(); return JSON.parse(line.value!); }
  const request = { root, query: "needle", tags: [], limit: 4, autoIndex: false, idleSeconds: 60, reindex: false };
  try {
    assert.deepEqual(await send({ ...request, root: temp }), { error: "not_allowed" });
    assert.deepEqual(await send({ ...request, folder: "../notes" }), { error: "invalid_request" });
    assert.deepEqual(await send(request), { error: "stale" });
    assert.deepEqual(await send({ ...request, query: "", reindex: true }), { error: "indexing" });
    let response: { error: string } = { error: "indexing" };
    for (let i = 0; i < 100 && response.error === "indexing"; i++) {
      await sleep(30);
      response = await send({ ...request, autoIndex: true });
    }
    assert.equal(response.error, "index_failed");
  } finally {
    child.stdin.end();
    await new Promise(resolve => child.once("exit", resolve));
    rmSync(temp, { recursive: true, force: true });
  }
});

test("incremental index removes ignored and deleted vectors and retries source changes", async () => {
  const { execFileSync } = await import("node:child_process");
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "hybrid-index-test-")));
  const root = join(temp, "workspace"), docs = join(root, "notes"), home = join(temp, "home");
  mkdirSync(join(docs, "agent-rules"), { recursive: true });
  mkdirSync(join(home, ".local/share/obsidium/hybrid"), { recursive: true });
  writeFileSync(join(home, ".local/share/obsidium/hybrid/workspaces.json"), JSON.stringify({ [root]: ["notes"] }));
  writeFileSync(join(docs, "keep.md"), "keep content");
  writeFileSync(join(docs, "_sidebar.md"), "ignored");
  writeFileSync(join(docs, "_coverpage.md"), "ignored");
  writeFileSync(join(docs, "_navbar.md"), "ignored");
  writeFileSync(join(docs, "agent-rules", "note.md"), "ignored");
  const code = `
    import assert from 'node:assert/strict';
    import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
    import { join } from 'node:path';
    import { DatabaseSync } from 'node:sqlite';
    import { build, format } from ${JSON.stringify(new URL("./index.ts", import.meta.url).href)};
    import { chunk } from ${JSON.stringify(new URL("./chunk.ts", import.meta.url).href)};
    import { hash, home, revision } from ${JSON.stringify(new URL("./runtime.ts", import.meta.url).href)};
    import { index, fingerprint, workspace } from ${JSON.stringify(new URL("./worker.ts", import.meta.url).href)};
    const root = process.argv[1];
    const dir = join(home, hash(root).slice(0, 16));
    mkdirSync(dir, { recursive: true });
    const dbPath = join(dir, 'obsidium-gemma.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE docs(path TEXT PRIMARY KEY, digest TEXT, data TEXT); CREATE TABLE vectors(key TEXT PRIMARY KEY, v BLOB)');
    const path = 'notes/keep.md', markdown = 'keep content';
    const p = { ...chunk(path, markdown)[0], path };
    const key = hash(revision('gemma') + format(p, 'gemma'));
    const save = db.prepare('INSERT INTO docs VALUES (?,?,?)');
    save.run(path, hash('2:' + revision('gemma') + markdown), JSON.stringify([{ ...p, key }]));
    for (const old of ['notes/deleted.md', 'notes/_sidebar.md', 'notes/agent-rules/note.md']) save.run(old, 'old', JSON.stringify([{ key: old }]));
    const vec = db.prepare('INSERT INTO vectors VALUES (?,?)');
    vec.run(key, Buffer.from(new Float32Array([1, 0]).buffer));
    for (const old of ['notes/deleted.md', 'notes/_sidebar.md', 'notes/agent-rules/note.md']) vec.run(old, Buffer.from(new Float32Array([1, 0]).buffer));
    db.close();
    const stats = await build('gemma', root, ['notes'], 'obsidium-');
    assert.equal(stats.removed, 3);
    const read = new DatabaseSync(dbPath, { readOnly: true });
    assert.deepEqual(read.prepare('SELECT path FROM docs').all().map(row => row.path), [path]);
    assert.deepEqual(read.prepare('SELECT key FROM vectors').all().map(row => row.key), [key]);
    read.close();
    const before = fingerprint(root, ['notes']);
    writeFileSync(join(root, 'notes/_sidebar.md'), 'new ignored content');
    assert.equal(fingerprint(root, ['notes']), before);
    writeFileSync(join(process.env.HOME, '.local/share/obsidium/hybrid/workspaces.json'), JSON.stringify({ [root]: ['agent-rules'] }));
    assert.throws(() => workspace(root));
    writeFileSync(join(process.env.HOME, '.local/share/obsidium/hybrid/workspaces.json'), JSON.stringify({ [root]: ['notes'] }));
    const failed = join(dir, 'obsidium-index-failed');
    writeFileSync(failed, 'prior failure');
    await index(root, async () => { writeFileSync(join(root, 'notes/keep.md'), 'edited during build'); return {}; });
    assert(!existsSync(failed));
    assert(!existsSync(join(dir, 'obsidium-index.lock')));
    assert(!existsSync(join(dir, 'obsidium-state.json')));
    await index(root, async () => ({}));
    assert(existsSync(join(dir, 'obsidium-state.json')));
  `;
  try { execFileSync(process.execPath, ["--input-type=module", "-e", code, root], { env: { ...process.env, HOME: home }, stdio: "pipe" }); }
  finally { rmSync(temp, { recursive: true, force: true }); }
});
