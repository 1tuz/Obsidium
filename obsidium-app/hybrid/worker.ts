import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { build, ignored } from "./index.ts";
import { hash, home } from "./runtime.ts";
import { open } from "./search.ts";

const config = join(homedir(), ".local/share/obsidium/hybrid/workspaces.json");
const script = fileURLToPath(import.meta.url);
type Request = { root: string; query: string; folder?: string | null; tags: string[]; limit: number; autoIndex: boolean; idleSeconds: number; reindex: boolean };
type State = { source: string; database: string };

export function validate(value: unknown): Request {
  if (!value || typeof value !== "object") throw Error("invalid_request");
  const r = value as Request;
  if (typeof r.root !== "string" || !isAbsolute(r.root) || normalize(r.root) !== r.root ||
      typeof r.query !== "string" || r.query.length > 512 || (!r.query.trim() && !r.reindex) ||
      !Array.isArray(r.tags) || r.tags.some(t => typeof t !== "string" || !t.trim()) ||
      !Number.isInteger(r.limit) || r.limit < 1 || r.limit > 16 ||
      typeof r.autoIndex !== "boolean" || typeof r.reindex !== "boolean" ||
      !Number.isFinite(r.idleSeconds) || r.idleSeconds < 0 || r.idleSeconds > 86400 ||
      (r.folder != null && (typeof r.folder !== "string" || !r.folder || isAbsolute(r.folder) ||
       normalize(r.folder) !== r.folder || r.folder === ".." || r.folder.startsWith("../") || r.folder.includes("\\")))) throw Error("invalid_request");
  return r;
}

export function workspace(root: string): string[] {
  let data: unknown;
  try { data = JSON.parse(readFileSync(config, "utf8")); } catch { throw Error("not_allowed"); }
  if (!data || typeof data !== "object" || Array.isArray(data) || !Object.hasOwn(data, root)) throw Error("not_allowed");
  const folders = (data as Record<string, unknown>)[root];
  if (!Array.isArray(folders) || !folders.length || folders.some(f => typeof f !== "string" || !f || basename(f) !== f || ignored(f))) throw Error("not_allowed");
  try { if (realpathSync(root) !== root) throw Error(); } catch { throw Error("not_allowed"); }
  return [...new Set(folders)] as string[];
}

// Metadata scan deliberately follows the same exclusions and symlink policy as the indexer.
export function fingerprint(root: string, folders: string[]): string {
  const digest = createHash("sha256").update(JSON.stringify(folders));
  function scan(dir: string) {
    if (realpathSync(dir) !== dir) throw Error("source_changed");
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ignored(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        const s = lstatSync(path, { bigint: true });
        digest.update(JSON.stringify([relative(root, path), String(s.size), String(s.mtimeNs), String(s.ctimeNs), String(s.ino)]));
      }
    }
  }
  for (const folder of folders) {
    const path = join(root, folder);
    if (existsSync(path) && lstatSync(path).isDirectory()) scan(path);
  }
  return digest.digest("hex");
}

function paths(root: string) {
  const dir = join(home, hash(root).slice(0, 16));
  return { dir, db: join(dir, "obsidium-gemma.sqlite"), state: join(dir, "obsidium-state.json"), lock: join(dir, "obsidium-index.lock"), failed: join(dir, "obsidium-index-failed") };
}
function dbVersion(path: string) {
  const s = statSync(path, { bigint: true });
  return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}
function readState(path: string): State | undefined {
  try { return JSON.parse(readFileSync(path, "utf8")) as State; } catch { return undefined; }
}
function locked(path: string) { return existsSync(path); }

export async function index(root: string, buildIndex = build) {
  const folders = workspace(root);
  const p = paths(root);
  mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  try { writeFileSync(p.lock, String(process.pid), { flag: "wx", mode: 0o600 }); } catch { return; }
  try {
    const source = fingerprint(root, folders);
    await buildIndex("gemma", root, folders, "obsidium-");
    if (source !== fingerprint(root, workspace(root))) throw Error("stale");
    const state = { source, database: dbVersion(p.db) };
    const tmp = join(p.dir, `obsidium-state-${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    renameSync(tmp, p.state);
    rmSync(p.failed, { force: true });
  } catch (e) {
    if (["stale", "source_changed"].includes((e as Error).message) ||
        ["ENOENT", "ENOTDIR", "ELOOP", "ESTALE"].includes((e as NodeJS.ErrnoException).code ?? "")) rmSync(p.failed, { force: true });
    else writeFileSync(p.failed, "failed", { mode: 0o600 });
  } finally { rmSync(p.lock, { force: true }); }
}

function launch(root: string) {
  const child = spawn(process.execPath, [script, "--index", root], { detached: true, stdio: "ignore", env: process.env });
  child.on("error", () => {});
  child.unref();
}

async function serve() {
  let engine: Awaited<ReturnType<typeof open>> | undefined;
  let key = "";
  let timer: NodeJS.Timeout | undefined;
  async function close() { if (timer) clearTimeout(timer); timer = undefined; const old = engine; engine = undefined; key = ""; await old?.close(); }
  async function request(r: Request) {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const folders = workspace(r.root);
    if (r.folder && !folders.includes(r.folder.split("/")[0])) throw Error("not_allowed");
    const p = paths(r.root);
    const source = fingerprint(r.root, folders);
    const state = readState(p.state);
    let version = "";
    try { version = dbVersion(p.db); } catch { /* Missing index. */ }
    const current = !!version && state?.source === source && state.database === version;
    if (locked(p.lock)) throw Error("indexing");
    if (r.reindex || (!current && r.autoIndex)) {
      if (!r.reindex && existsSync(p.failed)) throw Error("index_failed");
      if (r.reindex) rmSync(p.failed, { force: true });
      launch(r.root);
      throw Error("indexing");
    }
    if (!current) throw Error("stale");
    const nextKey = JSON.stringify([r.root, version, r.folder, r.tags, r.limit]);
    if (key !== nextKey) {
      await close();
      engine = await open({ folder: r.folder ?? undefined, tags: r.tags }, r.root, r.limit);
      key = nextKey;
    }
    const selected = engine!;
    const result = await selected.search(r.query);
    if (locked(p.lock) || fingerprint(r.root, workspace(r.root)) !== source || dbVersion(p.db) !== version) { await close(); throw Error("stale"); }
    const fields = (p: { path: string; title: string; text: string; start: number; end: number }) => ({ path: p.path.split(sep).join("/"), title: p.title, text: p.text, start: p.start, end: p.end });
    const hits = result.slice(0, r.limit).map(p => {
      const { before, after } = selected.neighbors(p);
      return { ...fields(p), ...(before && { before: fields(before) }), ...(after && { after: fields(after) }) };
    });
    return { hits };
  }
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const stop = () => rl.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    for await (const line of rl) {
      let idleSeconds = 60;
      try {
        let value: unknown;
        try { value = JSON.parse(line); } catch { throw Error("invalid_request"); }
        const parsed = validate(value);
        idleSeconds = parsed.idleSeconds || 60;
        console.log(JSON.stringify(await request(parsed)));
      }
      catch (e) {
        const code = (e as Error).message;
        console.log(JSON.stringify({ error: ["invalid_request", "not_allowed", "stale", "indexing", "index_failed"].includes(code) ? code : "unavailable" }));
      } finally {
        if (timer) clearTimeout(timer);
        if (engine) {
          timer = setTimeout(() => { void close(); }, idleSeconds * 1000);
          timer.unref();
        }
      }
    }
  } finally { await close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  process.umask(0o077);
  if (process.argv[2] === "--index" && process.argv[3]) void index(process.argv[3]);
  else void serve();
}
