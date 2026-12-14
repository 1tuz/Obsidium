import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export type Encoder = "gemma";
export const home = join(homedir(), ".cache", "kb-search");
export const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const checksum = "2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135";
export const revision = (_model: Encoder) => checksum;

export async function start(_model: Encoder) {
  const file = join(home, "models", "embeddinggemma-2-Q8_0.gguf");
  if (!existsSync(file)) throw Error("model_missing");
  const digest = createHash("sha256"), bytes = Buffer.allocUnsafe(1024 * 1024);
  const fd = openSync(file, "r");
  try { let n; while ((n = readSync(fd, bytes))) digest.update(bytes.subarray(0, n)); }
  finally { closeSync(fd); }
  if (digest.digest("hex") !== checksum) throw Error("model_checksum");
  const dir = mkdtempSync(join(tmpdir(), "obsidium-hybrid-"));
  const socketPath = join(dir, "local.sock");
  const proc = spawn(process.env.LLAMA_SERVER || "llama-server", ["--offline", "--host", socketPath, "--no-webui", "-m", file,
    "--embedding", "-np", "8", "-c", "16384", "-b", "2048", "-ub", "2048"],
    { stdio: ["ignore", "ignore", "ignore"], env: { HOME: homedir(), PATH: process.env.PATH } });
  proc.on("error", () => {});
  const stopped = new Promise<void>(resolve => proc.once("close", () => resolve()));
  const cleanup = () => { proc.kill(); rmSync(dir, { recursive: true, force: true }); };
  const close = () => { process.off("exit", cleanup); cleanup(); return stopped; };
  process.once("exit", cleanup);
  function call(path: string, data?: object): Promise<any> {
    return new Promise((resolve, reject) => {
      const req = request({ socketPath, path, method: data ? "POST" : "GET", headers: { "Content-Type": "application/json" } }, res => {
        let body = "";
        res.on("data", chunk => body += chunk);
        res.on("error", reject);
        res.on("end", () => { try { if (res.statusCode !== 200) throw Error("inference"); resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      });
      req.on("error", reject);
      req.setTimeout(120000, () => req.destroy(Error("timeout")));
      req.end(data && JSON.stringify(data));
    });
  }
  for (let i = 0; i < 600; i++) {
    if (!proc.pid || proc.exitCode !== null || proc.signalCode || i === 599) { await close(); throw Error("startup"); }
    if (existsSync(socketPath) && await call("/health").catch(() => false)) break;
    await sleep(100);
  }
  return {
    close, pid: proc.pid!,
    async embed(input: string[]) {
      const { data } = await call("/v1/embeddings", { input });
      if (!Array.isArray(data) || data.length !== input.length) throw Error("embedding");
      return data.sort((a: any, b: any) => a.index - b.index).map(({ embedding }: any, i: number) => {
        const norm = Math.hypot(...embedding);
        if (!norm || !Number.isFinite(norm) || data[i].index !== i) throw Error("embedding");
        return Float32Array.from(embedding, (x: number) => x / norm);
      }) as Float32Array[];
    },
  };
}
export type Runtime = Awaited<ReturnType<typeof start>>;
