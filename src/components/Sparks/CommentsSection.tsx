"use client";

import { useEffect, useState } from "react";
import { Heart, Send, Trash2 } from "lucide-react";
import { Comment } from "@/types/index";
import {
  addComment,
  deleteComment,
  loadComments,
  toggleCommentLike,
  subscribeCommentsRealtime,
} from "@/lib/storage";
import { Avatar } from "@/components/UI/Avatar";

interface CommentsSectionProps {
  sparkId: string;
  currentEntryNumber: string;
  currentUserName: string;
  onCountChange?: (count: number) => void;
  compact?: boolean;
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(isoDate).toLocaleDateString();
}

export function CommentsSection({
  sparkId,
  currentEntryNumber,
  currentUserName,
  onCountChange,
  compact = false,
}: CommentsSectionProps) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    // Initial load from local cache
    setComments(loadComments(sparkId));

    // Subscribe to real-time updates
    const unsub = subscribeCommentsRealtime(sparkId, (remoteComments) => {
      setComments(remoteComments);
      onCountChange?.(remoteComments.length);
    });

    return () => {
      unsub();
    };
  }, [sparkId]);

  const handleSubmit = async () => {
    if (!draft.trim()) return;
    const sessionAvatar = (() => {
      try {
        const raw = localStorage.getItem("sparks_session");
        return raw ? JSON.parse(raw).avatarUrl : undefined;
      } catch {
        return undefined;
      }
    })();

    // Capture draft content before clearing for the async operation
    const contentToSend = draft;

    // Clear draft immediately for better UX (before async operation)
    setDraft("");
    setError("");

    try {
      const created = await addComment({
        sparkId,
        authorEntryNumber: currentEntryNumber,
        authorName: currentUserName,
        authorAvatarUrl: sessionAvatar,
        content: contentToSend,
      });

      if (!created) {
        setError("Could not post the comment. Try again.");
        return;
      }
      // Comments will update via real-time listener
    } catch {
      setError("Could not post the comment. Try again.");
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await deleteComment(sparkId, commentId);
      // Comments will update via real-time listener
    } catch {
      setError("Could not delete comment. Try again.");
    }
  };

  const handleLike = async (commentId: string) => {
    try {
      await toggleCommentLike(sparkId, commentId, currentEntryNumber);
      // Comments will update via real-time listener
    } catch {
      setError("Could not update like. Try again.");
    }
  };

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      {/* Composer */}
      <div className="flex items-start gap-2.5">
        <Avatar name={currentUserName} size="sm" />
        <div className="flex-1 min-w-0">
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Add a comment..."
              rows={compact ? 1 : 2}
              maxLength={1000}
              className="flex-1 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:border-[var(--accent-secondary)] resize-none"
            />
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!draft.trim()}
              aria-label="Post comment"
              className="p-2 rounded-[var(--radius-sm)] bg-[var(--accent)] text-white disabled:opacity-40 hover:bg-[var(--accent-hover)] transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
          {error && <p className="text-xs text-[var(--error)] mt-1">{error}</p>}
        </div>
      </div>

      {/* Comment list */}
      {comments.length === 0 ? (
        <p className="text-xs text-[var(--fg-muted)] px-1 py-2">
          No comments yet. Be the first to react!
        </p>
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => {
            const isOwn = comment.authorEntryNumber === currentEntryNumber;
            const liked = comment.likes.includes(currentEntryNumber);
            return (
              <li key={comment.id} className="flex items-start gap-2.5 group/comment">
                <Avatar name={comment.authorName} src={comment.authorAvatarUrl} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="rounded-[var(--radius-md)] bg-[var(--surface)] border border-[var(--border)] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--fg)] truncate">
                        {comment.authorName}
                        <span className="ml-2 font-normal text-[10px] text-[var(--fg-muted)] font-mono">
                          {formatRelativeTime(comment.createdAt)}
                        </span>
                      </p>
                      {isOwn && (
                        <button
                          type="button"
                          onClick={() => handleDelete(comment.id)}
                          aria-label="Delete comment"
                          className="opacity-100 md:opacity-0 md:group-hover/comment:opacity-100 p-1 rounded text-[var(--fg-muted)] hover:text-[var(--error)] transition-all cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-[var(--fg-secondary)] whitespace-pre-wrap break-words mt-0.5">
                      {comment.content}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLike(comment.id)}
                    aria-label={liked ? "Unlike comment" : "Like comment"}
                    className={`mt-1 inline-flex items-center gap-1 text-[10px] font-medium transition-colors cursor-pointer ${
                      liked ? "text-[var(--accent)]" : "text-[var(--fg-muted)] hover:text-[var(--accent)]"
                    }`}
                  >
                    <Heart className={`w-3 h-3 ${liked ? "fill-[var(--accent)]" : ""}`} />
                    {comment.likes.length > 0 ? comment.likes.length : "Like"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
