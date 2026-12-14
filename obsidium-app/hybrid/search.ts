import { load, type Passage } from "./index.ts";
import { Lexical } from "./lexical.ts";
import { start, type Runtime } from "./runtime.ts";

export type Filters = { folder?: string; tags?: string[] };
type Hit = { id: number; score: number };
export function matches(p: Passage, filters: Filters) {
  const { folder, tags } = filters;
  if (folder && !p.path.startsWith(folder.replace(/\/$/, "") + "/")) return false;
  return !tags?.some(tag => !p.tags.some(t => t.toLowerCase() === tag.toLowerCase()));
}

export function dense(query: Float32Array, vectors: Float32Array[], allowed?: Set<number>) {
  if (query.length !== vectors[0].length) throw Error("Wrong embedding dimension");
  const hits: Hit[] = [];
  for (let id = 0; id < vectors.length; id++) {
    if (allowed && !allowed.has(id)) continue;
    const v = vectors[id];
    let score = 0;
    for (let i = 0; i < v.length; i++) score += query[i] * v[i];
    hits.push({ id, score });
  }
  return hits.sort((a, b) => b.score - a.score);
}

export function combine(lists: Hit[][], parts: Passage[], depth = 60) {
  const merged = new Map<string, Hit>();
  for (const [index, list] of lists.entries()) {
    const seen = new Set<string>();
    for (const { id } of list) {
      const path = parts[id].path;
      if (seen.has(path)) continue;
      seen.add(path);
      const old = merged.get(path);
      // Give the dense ranking more weight.
      const score = (index === 0 ? 2 : 1) / (5 + seen.size);
      merged.set(path, { id: old?.id ?? id, score: (old?.score ?? 0) + score });
      if (seen.size >= depth) break;
    }
  }
  return [...merged.values()].sort((a, b) => b.score - a.score);
}

export type Candidate = Passage & { score: number };

export async function open(filters: Filters, base: string, limit = 16) {
  const { parts, vectors } = load("gemma", base, "obsidium-");
  const lex = new Lexical(parts);
  const allowed = Object.values(filters).some(Boolean)
    ? new Set(parts.flatMap((p, i) => matches(p, filters) ? [i] : [])) : undefined;
  const encoder: Runtime = await start("gemma");
  const close = () => encoder.close();
  const cache = new Map<string, Candidate[]>();
  const ids = new WeakMap<Candidate, number>();

  async function search(q: string, useCache = true) {
    const query = q.trim();
    if (!query || allowed?.size === 0) return [];
    if (query.length > 512) throw Error("Максимум 512 символов");
    const cached = cache.get(query);
    if (useCache && cached) return cached;
    const vector = encoder.embed(["task: search result | query: " + query]);
    const lists: Hit[][] = [];
    lists.push(lex.search(query, parts.length, allowed));
    lists.unshift(dense((await vector)[0], vectors, allowed));
    const selected = combine(lists, parts, Math.max(60, limit)).slice(0, limit);
    const top = selected.map(({ id, score }) => ({ ...parts[id], score }));
    const result = top;
    const byPath = new Map(selected.map(({ id }) => [parts[id].path, id]));
    for (const hit of result) ids.set(hit, byPath.get(hit.path)!);
    if (useCache) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      cache.set(query, result);
    }
    return result;
  }

  function neighbors(hit: Candidate) {
    const id = ids.get(hit);
    if (id === undefined) return {};
    const pick = (direction: number) => {
      let i = id + direction;
      while (parts[i] && !parts[i].text.trim()) i += direction;
      const p = parts[i];
      if (!p || p.path !== hit.path || p.title !== hit.title || (allowed && !allowed.has(i)) ||
          (p.start === hit.start && p.end === hit.end && p.text === hit.text)) return undefined;
      const { path, title, start, end, text } = p;
      return { path, title, start, end, text };
    };
    const before = pick(-1), after = pick(1);
    return { ...(before && { before }), ...(after && { after }) };
  }

  return { search, neighbors, close, pids: [process.pid, encoder.pid].filter(Boolean) as number[],
    files: new Set(parts.map(p => p.path)), count: parts.length };
}
