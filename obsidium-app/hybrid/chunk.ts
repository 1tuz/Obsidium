export type MarkdownChunk = {
  title: string;
  text: string;
  start: number;
  end: number;
  tags: string[];
};

const TARGET = 850;

function frontmatter(markdown: string): { body: string; title?: string; tags: string[]; lineOffset: number } {
  const match = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) return { body: markdown, tags: [], lineOffset: 0 };

  let title: string | undefined;
  const tags: string[] = [];
  let listKey = "";
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([\w-]+):\s*(.*?)\s*$/.exec(line);
    if (pair) {
      listKey = pair[1].toLowerCase();
      const value = pair[2].replace(/^['"]|['"]$/g, "");
      if (listKey === "title" && value) title = value;
      if (["tags", "component", "environment", "project"].includes(listKey) && value) {
        tags.push(...value.replace(/^\[|\]$/g, "").split(/[,;]/).map((tag) => tag.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean));
      }
      continue;
    }
    const item = /^\s+-\s*(.*?)\s*$/.exec(line);
    if (item && ["tags", "component", "environment", "project"].includes(listKey)) {
      tags.push(item[1].replace(/^['"]|['"]$/g, ""));
    } else if (line.trim()) {
      listKey = "";
    }
  }
  return {
    body: markdown.slice(match[0].length),
    title,
    tags: [...new Set(tags)],
    lineOffset: match[0].match(/\n/g)?.length || 0,
  };
}

function fragments(text: string, limit: number): string[] {
  const result: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    let split = remaining.lastIndexOf("\n", limit);
    if (split < Math.floor(limit * 0.55)) {
      const space = remaining.lastIndexOf(" ", limit);
      split = space >= Math.floor(limit * 0.55) ? space + 1 : limit;
    } else {
      split += 1;
    }
    result.push(remaining.slice(0, split));
    remaining = remaining.slice(split);
  }
  if (remaining) result.push(remaining);
  return result;
}

export function chunk(path: string, markdown: string): MarkdownChunk[] {
  const parsed = frontmatter(markdown);
  const lines = parsed.body.split(/(?<=\n)/);
  const basename = path.split(/[\\/]/).pop() || path;
  const rootTitle = parsed.title || basename;
  const headings: { level: number; text: string }[] = [];
  const chunks: MarkdownChunk[] = [];
  let buffer = "";
  let startLine = 1;
  let lineNumber = 1;
  let marker = "";

  const title = () => [rootTitle, ...headings.map((heading) => heading.text)].join(" / ");
  const flush = () => {
    if (!buffer) return;
    for (const part of fragments(buffer, TARGET)) {
      const start = startLine + parsed.lineOffset;
      const end = start + (part.match(/\n/g)?.length || 0) - (part.endsWith("\n") ? 1 : 0);
      chunks.push({ title: title(), text: part, start, end: Math.max(start, end), tags: parsed.tags });
      startLine += part.match(/\n/g)?.length || 0;
    }
    buffer = "";
  };

  for (const line of lines) {
    const fence = /^\s{0,3}(```+|~~~+)/.exec(line);
    const heading = !marker && /^(#{1,6})\s+(.+?)\s*#*\s*(?:\r?\n)?$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length;
      while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
      headings.push({ level, text: heading[2].trim() });
    }
    if (!buffer) startLine = lineNumber;
    buffer += line;
    if (fence && !marker) marker = fence[1];
    else if (fence && fence[1].startsWith(marker) && line.trim() === fence[1]) marker = "";
    lineNumber += line.match(/\n/g)?.length || 0;
  }
  flush();
  return chunks;
}
