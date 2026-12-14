type Chunk = { title: string; text: string };
type Posting = { id: number; tf: number; titleTf: number; length: number };

const ruEndings = [
  "иями", "ями", "ами", "ией", "иям", "иях", "ого", "ему", "ыми", "ими", "ее", "ие", "ые", "ое", "ей", "ий", "ый", "ой", "ая", "яя", "ую", "юю", "ам", "ям", "ах", "ях", "ом", "ем", "ы", "и", "а", "я", "у", "ю", "е", "о",
];
const enEndings = ["ization", "ations", "ation", "ments", "ment", "ingly", "edly", "ing", "ies", "ers", "ed", "es", "s"];

function stem(token: string): string {
  if (/^[а-я]+$/u.test(token)) {
    for (const ending of ruEndings) {
      if (token.endsWith(ending) && token.length - ending.length >= 3) return token.slice(0, -ending.length);
    }
  } else if (/^[a-z]+$/u.test(token)) {
    for (const ending of enEndings) {
      if (token.endsWith(ending) && token.length - ending.length >= 3) {
        const base = token.slice(0, -ending.length);
        return ending === "ies" ? `${base}y` : base;
      }
    }
  }
  return token;
}

function tokenize(value: string): string[] {
  return (value.toLocaleLowerCase("ru-RU").replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(stem)
    .filter((token) => token.length > 1);
}

function grams(word: string): Set<string> {
  const padded = `^${word}$`;
  const result = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) result.add(padded.slice(i, i + 3));
  return result;
}

function editDistanceAtMost(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      min = Math.min(min, row[j]);
    }
    if (min > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

export class Lexical {
  private readonly postings = new Map<string, Posting[]>();
  private readonly vocabulary = new Set<string>();
  private readonly gramIndex = new Map<string, string[]>();
  private readonly averageLength: number;
  private readonly count: number;

  constructor(chunks: Chunk[]) {
    this.count = chunks.length;
    let totalLength = 0;
    chunks.forEach(({ title, text }, id) => {
      const titleTerms = tokenize(title);
      const bodyTerms = tokenize(text);
      const frequencies = new Map<string, { tf: number; titleTf: number }>();
      for (const term of titleTerms) {
        const item = frequencies.get(term) ?? { tf: 0, titleTf: 0 };
        item.tf++;
        item.titleTf++;
        frequencies.set(term, item);
      }
      for (const term of bodyTerms) {
        const item = frequencies.get(term) ?? { tf: 0, titleTf: 0 };
        item.tf++;
        frequencies.set(term, item);
      }
      const length = bodyTerms.length + titleTerms.length * 2.5;
      totalLength += length;
      for (const [term, { tf, titleTf }] of frequencies) {
        this.vocabulary.add(term);
        const list = this.postings.get(term) ?? [];
        list.push({ id, tf, titleTf, length });
        this.postings.set(term, list);
      }
    });
    this.averageLength = totalLength / Math.max(1, this.count);
    for (const word of this.vocabulary) {
      for (const gram of grams(word)) {
        const list = this.gramIndex.get(gram) ?? [];
        list.push(word);
        this.gramIndex.set(gram, list);
      }
    }
  }

  search(query: string, limit: number, allowed?: Set<number>): { id: number; score: number }[] {
    if (!Number.isFinite(limit) || limit <= 0 || !query.trim()) return [];
    const queryTerms = new Set(tokenize(query));
    const scores = new Map<number, number>();
    for (const term of queryTerms) {
      const matches = new Map<string, number>([[term, 1]]);
      if (term.length >= 5) {
        const counts = new Map<string, number>();
        for (const gram of grams(term)) {
          for (const candidate of this.gramIndex.get(gram) ?? []) counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
        }
        const maxDistance = term.length >= 8 ? 2 : 1;
        const candidates = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 128);
        for (const [candidate] of candidates) {
          if (candidate !== term && editDistanceAtMost(term, candidate, maxDistance)) matches.set(candidate, 0.65);
        }
      }
      for (const [matchedTerm, weight] of matches) {
        const list = this.postings.get(matchedTerm);
        if (!list) continue;
        const df = list.length;
        const idf = Math.log(1 + (this.count - df + 0.5) / (df + 0.5));
        for (const posting of list) {
          if (allowed && !allowed.has(posting.id)) continue;
          const norm = 1.2 * (1 - 0.75 + 0.75 * posting.length / Math.max(1, this.averageLength));
          const tf = posting.tf + posting.titleTf * 2.5;
          const score = idf * ((tf * 2.2) / (tf + norm)) * weight;
          scores.set(posting.id, (scores.get(posting.id) ?? 0) + score);
        }
      }
    }
    return [...scores].sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, Math.floor(limit))
      .map(([id, score]) => ({ id, score }));
  }
}
