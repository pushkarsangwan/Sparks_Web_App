import type { ReactNode } from "react";

/**
 * Minimal, safe markdown renderer for Spark content.
 *
 * Supported syntax:
 *  - **bold** / __bold__   -> <strong>
 *  - *italic* / _italic_   -> <em>
 *  - a line containing only --, --- or ____ -> horizontal divider
 *  - plain line breaks are preserved
 *
 * LINKS ARE NOT RENDERED FOR SECURITY. Markdown links [text](url) are stripped
 * and only the text part is shown. This prevents malicious links and external sharing.
 *
 * Rendering goes through React elements only (never innerHTML), so user
 * content can never inject raw HTML, scripts, or event handlers.
 */

interface RawBlock {
  type: "paragraph" | "divider";
  text: string;
}

export interface MarkdownBlock {
  type: "paragraph" | "divider";
  /** inline nodes for paragraphs; empty for dividers */
  inline: ReactNode[];
  key: string;
}

/** Remove markdown links, leaving only the link text */
function stripLinks(text: string): string {
  // Remove markdown link syntax [text](url) -> text
  return text.replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1");
}

/** Split raw text into blocks (paragraphs / dividers), preserving order. */
function splitBlocks(body: string): RawBlock[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: RawBlock[] = [];
  let para: string[] = [];

  const flush = () => {
    if (para.length > 0) {
      blocks.push({ type: "paragraph", text: para.join("\n") });
      para = [];
    }
  };

  for (const line of lines) {
    // A line that is only dashes/underscores (2+) becomes a horizontal rule.
    if (/^\s*[-_]{2,}\s*$/.test(line)) {
      flush();
      blocks.push({ type: "divider", text: "" });
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** Parse **bold** / *italic* inline markers inside a single line. */
function parseInline(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches **bold**, __bold__, *italic*, _italic_ (non-greedy, no nesting).
  const regex = /(\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) {
      nodes.push(line.slice(last, match.index));
    }
    if (match[2] !== undefined) {
      nodes.push(<strong key={`b${key++}`}>{match[2]}</strong>);
    } else if (match[3] !== undefined) {
      nodes.push(<strong key={`b${key++}`}>{match[3]}</strong>);
    } else if (match[4] !== undefined) {
      nodes.push(<em key={`i${key++}`}>{match[4]}</em>);
    } else if (match[5] !== undefined) {
      nodes.push(<em key={`i${key++}`}>{match[5]}</em>);
    }
    last = match.index + match[0].length;
  }
  if (last < line.length) {
    nodes.push(line.slice(last));
  }
  return nodes;
}

function renderBlock(block: RawBlock, key: string): MarkdownBlock {
  if (block.type === "divider") {
    return { type: "divider", inline: [], key };
  }
  const cleanText = stripLinks(block.text);
  const lines = cleanText.split("\n");
  const inline: ReactNode[] = [];
  lines.forEach((line, li) => {
    if (li > 0) inline.push(<br key={`br-${li}`} />);
    inline.push(<span key={`ln-${li}`}>{parseInline(line)}</span>);
  });
  return { type: "paragraph", inline, key };
}

/** Convert Spark body text into ordered markdown blocks ready for rendering. */
export function parseMarkdown(body: string): MarkdownBlock[] {
  return splitBlocks(body).map((b, i) => renderBlock(b, `blk-${i}`));
}

/** Number of visible lines a raw block occupies. */
function blockLineCount(block: RawBlock): number {
  if (block.type === "divider") return 1;
  return Math.max(1, block.text.split("\n").filter((l) => l.trim() !== "").length);
}

/**
 * Preview blocks: first `maxLines` lines of content (markdown rendered, so
 * previews match the full view styling). Returns blocks + whether content was
 * cut off; callers append the "View full Spark for further content." hint.
 */
export function buildPreview(body: string, maxLines = 3): { blocks: MarkdownBlock[]; truncated: boolean } {
  const raw = splitBlocks(body);
  const out: MarkdownBlock[] = [];
  let usedLines = 0;
  let truncated = false;

  for (let i = 0; i < raw.length; i += 1) {
    const block = raw[i];
    const count = blockLineCount(block);
    if (usedLines + count <= maxLines) {
      out.push(renderBlock(block, `pv-${i}`));
      usedLines += count;
    } else {
      truncated = true;
      break;
    }
  }
  return { blocks: out, truncated };
}

/** Strip markdown links [text](url) and raw URLs (http/https/www) from text */
export function sanitizeLinks(text: string): string {
  return text
    // Remove markdown links [text](url) -> text
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1")
    // Remove raw URLs
    .replace(/(https?:\/\/[^\s]+)/g, "[link removed]")
    .replace(/(www\.[^\s]+)/g, "[link removed]");
}

/** Plain-text preview: strips markdown markers but keeps line breaks. */
export function stripMarkdown(body: string): string {
  return body
    .replace(/^\s*[-_]{2,}\s*$/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}