"use client";

import type { MarkdownBlock } from "@/lib/markdown";
import { parseMarkdown, buildPreview } from "@/lib/markdown";

interface SparkContentViewProps {
  body: string;
  /** If true, render preview (first 3 lines + hint). If false, render full body. */
  preview?: boolean;
  /** Callback when the "View full Spark" hint is clicked (preview mode only). */
  onViewFull?: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  /** Optional max lines for preview (default 3). */
  maxPreviewLines?: number;
  /** Additional className for the root element. */
  className?: string;
}

/** Render a single parsed markdown block. */
function renderBlock(block: MarkdownBlock): React.ReactNode {
  if (block.type === "divider") {
    return <hr key={block.key} className="my-3 border-[var(--border)]" />;
  }
  return (
    <p key={block.key} className="leading-relaxed whitespace-pre-wrap">
      {block.inline}
    </p>
  );
}

export function SparkContentView({
  body,
  preview = false,
  onViewFull,
  maxPreviewLines = 3,
  className = "",
}: SparkContentViewProps) {
  if (!body || !body.trim()) {
    return <p className={`text-[var(--fg-secondary)] ${className}`}>No content</p>;
  }

  if (preview) {
    const { blocks, truncated } = buildPreview(body, maxPreviewLines);
    return (
      <div className={className}>
        {blocks.map(renderBlock)}
        {truncated && onViewFull && (
          <button
            type="button"
            onClick={onViewFull}
            className="mt-2 text-xs text-[var(--spark-gold)] hover:underline cursor-pointer transition-colors"
          >
            View full Spark for further content.
          </button>
        )}
      </div>
    );
  }

  // Full view: render all blocks
  const blocks = parseMarkdown(body);
  return (
    <div className={className}>
      {blocks.map(renderBlock)}
    </div>
  );
}