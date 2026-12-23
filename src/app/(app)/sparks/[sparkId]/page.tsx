"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { Spark, Session } from "@/types/index";
import {
  loadSparks,
  toggleSparkLike,
  toggleSavedSpark,
  loadSavedSparkIds,
  startOrOpenSparkChat,
  updateSpark,
  appendChatMessage,
  checkChatRateLimit,
} from "@/lib/storage";
import { getSession, getPublicProfile, getCurrentUserRole, canEditAnyPost, canDeleteAnyPost, isOperatorAuthor } from "@/lib/auth";
import { CATEGORIES } from "@/lib/constants";
import { CommentsSection } from "@/components/Sparks/CommentsSection";
import { Avatar } from "@/components/UI/Avatar";
import { SparkContentView } from "@/components/Sparks/SparkContentView";
import { SendToModal } from "@/components/Sparks/SendToModal";
import {
  Heart,
  Bookmark,
  MessageCircle,
  Send,
  Share2,
  Sparkles,
  ArrowLeft,
  Edit,
  X,
} from "lucide-react";
import { toast } from "sonner";

export default function SparkDetailPage() {
  const params = useParams<{ sparkId: string }>();
  const router = useRouter();
  const sparkId = params?.sparkId;

  const [session, setSession] = useState<Session | null>(null);
  const [spark, setSpark] = useState<Spark | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editError, setEditError] = useState("");
  const [sendToSpark, setSendToSpark] = useState<Spark | null>(null);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);

    if (sparkId) {
      const sparks = loadSparks();
      const found = sparks.find((sp) => sp.id === sparkId);
      if (found) {
        setSpark(found);
        setEditTitle(found.title);
        setEditBody(found.body);
        setEditCategory(found.category);
      } else {
        setSpark(null);
      }
    }
  }, [sparkId, router]);

  // Refresh when likes/comments change elsewhere (other tabs, hover cards…)
  useEffect(() => {
    const sync = () => {
      if (!sparkId) return;
      const found = loadSparks().find((sp) => sp.id === sparkId);
      if (found) {
        setSpark(found);
        setEditTitle(found.title);
        setEditBody(found.body);
        setEditCategory(found.category);
      }
    };
    window.addEventListener("sparks:posts-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("sparks:posts-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, [sparkId]);

  const authorProfile = useMemo(() => {
    if (!spark) return null;
    return getPublicProfile(spark.authorEntryNumber);
  }, [spark]);

  const handleLike = useCallback(async () => {
    if (!spark || !session) return;
    try {
      await toggleSparkLike(spark.id, session.entryNumber);
      // Update local spark state from localStorage (has the optimistic update)
      const updated = loadSparks().find((sp) => sp.id === spark.id);
      if (updated) {
        setSpark(updated);
        setEditTitle(updated.title);
        setEditBody(updated.body);
        setEditCategory(updated.category);
      }
    } catch (err) {
      console.error("Failed to toggle like:", err);
    }
  }, [spark, session]);

  const handleSave = useCallback(() => {
    if (!spark) return;
    toggleSavedSpark(spark.id);
    setSpark((prev) => (prev ? { ...prev } : prev));
  }, [spark]);

  const handleSwipeToChat = useCallback(() => {
    if (!spark || !session) return;
    startOrOpenSparkChat({
      currentUserEntry: session.entryNumber,
      currentUserName: session.name,
      spark,
    });
    router.push("/chat");
  }, [spark, session, router]);

  const handleSendTo = useCallback(() => {
    if (spark) setSendToSpark(spark);
  }, [spark]);

  const handleSendToChat = useCallback((chat: any) => {
    if (!session || !sendToSpark) return;

    // If the chat is with the spark author (new chat), open or create the direct chat first
    if (chat.id.startsWith("author-")) {
      startOrOpenSparkChat({
        currentUserEntry: session.entryNumber,
        currentUserName: session.name,
        spark: sendToSpark,
      });
    } else {
      // Rate limiting check for spark share
      if (!checkChatRateLimit(chat.id)) {
        // Could show toast, but silently fail for now
        setSendToSpark(null);
        return;
      }

      // Send the spark as a message in the selected existing chat
      const sparkPreview = {
        id: sendToSpark.id,
        title: sendToSpark.title,
        category: sendToSpark.category,
        authorName: sendToSpark.authorName,
      };

      appendChatMessage({
        chatId: chat.id,
        senderEntryNumber: session.entryNumber,
        senderName: session.name,
        content: `Shared a spark: ${sendToSpark.title}`,
        sharedSpark: sparkPreview,
      });
    }

    setSendToSpark(null);
  }, [session, sendToSpark]);

  const isLiked = spark ? spark.likes.includes(session?.entryNumber || "") : false;
  const isSaved = spark ? loadSavedSparkIds().includes(spark.id) : false;
  const categoryObj = spark ? CATEGORIES.find((c) => c.name === spark.category) : null;
  const isOwnSpark = spark && session ? spark.authorEntryNumber === session.entryNumber : false;
  const role = getCurrentUserRole();
  const canEdit = spark && session ? canEditAnyPost(role, spark.authorEntryNumber, session.entryNumber) : false;
  const isDeveloperPost = spark ? isOperatorAuthor(spark.authorEntryNumber) : false;

  const handleSaveEdit = async () => {
    if (!spark || !session) return;
    setEditError("");
    const title = editTitle.trim();
    const body = editBody.trim();
    if (!title) {
      setEditError("Title cannot be empty.");
      return;
    }
    if (!body) {
      setEditError("Content cannot be empty.");
      return;
    }
    try {
      const updated = await updateSpark(spark.id, { title, body, category: editCategory }, session.entryNumber);
      if (updated) {
        setShowEditModal(false);
        setSpark(updated);
        setEditTitle(updated.title);
        setEditBody(updated.body);
        setEditCategory(updated.category);
        toast.success("Spark updated");
      } else {
        setEditError("Failed to update Spark. You can only edit your own Sparks.");
      }
    } catch (err: any) {
      setEditError(err.message || "Failed to update Spark. Please try again.");
    }
  };

  if (!session || !spark) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading...</p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 pb-24 ${isDeveloperPost ? "bg-[var(--spark-gold)]/50" : ""}`}>
      {/* Header row */}
      <div className="flex items-center justify-between mb-3 px-1">
        <button
          type="button"
          onClick={() =>
            router.push(`/profile?entry=${encodeURIComponent(spark.authorEntryNumber)}`)
          }
          className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-90"
        >
          <Avatar
            name={spark.authorName}
            src={authorProfile?.avatarUrl || spark.authorAvatarUrl}
            size="sm"
          />
          <div className="text-left min-w-0">
            <h3 className="text-sm font-semibold text-[var(--fg)] truncate">
              {spark.authorName}
            </h3>
            <span className="text-xs font-mono text-[var(--fg-muted)]">
              {spark.authorEntryNumber}
            </span>
          </div>
        </button>
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border shrink-0"
          style={{
            borderColor: `${categoryObj?.color || "#F5BA42"}45`,
            backgroundColor: `${categoryObj?.color || "#F5BA42"}18`,
            color: categoryObj?.color || "var(--spark-text)",
          }}
        >
          <Sparkles className="w-3 h-3" />
          {spark.category}
        </span>
      </div>

      {/* Title */}
      <h1 className="font-[family-name:var(--font-space-grotesk)] text-xl font-semibold text-[var(--fg)] leading-snug px-1">
        {spark.title}
      </h1>

      {/* Body — full markdown rendering with scrolling */}
      <div className="px-1 max-h-[65vh] overflow-y-auto pr-2">
        <SparkContentView body={spark.body} />

        {/* "Edited by admin" note */}
        {spark.editedBy && spark.editedByRole === 'admin' && (
          <p className="text-xs text-[var(--fg-muted)] mt-2 italic">
            Edited by admin
          </p>
        )}
      </div>

      {/* Tags */}
      {spark.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1">
          {spark.tags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--surface)] text-[var(--fg-muted)]"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Action bar */}
      <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]/70 px-1">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={handleLike}
            className="flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            <Heart
              className={`w-4 h-4 ${
                isLiked ? "fill-[var(--accent)] text-[var(--accent)]" : "text-[var(--fg-muted)]"
              }`}
            />
            <span>{spark.likes.length}</span>
          </button>

          <a
            href="#comments"
            className="flex items-center gap-1.5 text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{spark.commentsCount}</span>
          </a>

          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            <Bookmark
              className={`w-4 h-4 ${
                isSaved
                  ? "fill-[var(--spark-gold)] text-[var(--spark-gold)]"
                  : "text-[var(--fg-muted)]"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSwipeToChat}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 hover:bg-[var(--accent-secondary)]/25 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Chat</span>
          </button>

          <button
            type="button"
            onClick={handleSendTo}
            title="Send Spark to chat"
            aria-label="Send Spark to chat"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>

          {/* Edit button — own Sparks only (or admin/operator for any spark) */}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              aria-label="Edit Spark"
            >
              <Edit className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Comments */}
      <div
        id="comments"
        className="card-glow rounded-[var(--radius-md)] p-4 mt-4"
      >
        <h3 className="text-sm font-semibold text-[var(--fg)] mb-3 flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-[var(--accent-secondary)]" />
          Comments ({spark.commentsCount})
        </h3>
        <CommentsSection
          sparkId={spark.id}
          currentEntryNumber={session.entryNumber}
          currentUserName={session.name}
        />
      </div>

      {/* Back link */}
      <div className="pt-2">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to feed</span>
        </button>
      </div>

      {/* Send To Modal */}
      {sendToSpark && (
        <SendToModal
          spark={sendToSpark}
          currentSession={session}
          onClose={() => setSendToSpark(null)}
          onSend={handleSendToChat}
        />
      )}

      {/* Edit Spark Modal */}
      {showEditModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn"
          onClick={() => setShowEditModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-spark-title"
        >
          <div
            className="relative w-full max-w-lg rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl overflow-hidden animate-popIn"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <h3 id="edit-spark-title" className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-[var(--fg)]">
                Edit Spark
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="p-1 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                aria-label="Close edit modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* Title */}
              <div>
                <label htmlFor="edit-title" className="block text-sm font-medium text-[var(--fg)] mb-1.5">
                  Title
                </label>
                <input
                  id="edit-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={120}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-all"
                  placeholder="Spark title"
                  autoFocus
                />
              </div>

              {/* Category */}
              <div>
                <label htmlFor="edit-category" className="block text-sm font-medium text-[var(--fg)] mb-1.5">
                  Category
                </label>
                <select
                  id="edit-category"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-all cursor-pointer"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Body */}
              <div>
                <label htmlFor="edit-body" className="block text-sm font-medium text-[var(--fg)] mb-1.5">
                  Content
                </label>
                <textarea
                  id="edit-body"
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  maxLength={5000}
                  rows={8}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-all resize-y font-[family-name:var(--font-dm-sans)]"
                  placeholder="Describe your idea…"
                />
                <p className="text-xs text-[var(--fg-muted)] mt-1 text-right">
                  {editBody.length}/5000
                </p>
              </div>

              {editError && (
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--error)]/15 border border-[var(--error)]/30 text-[var(--error)] text-sm">
                  {editError}
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-[var(--border)] flex items-center justify-between gap-3">
              <div className="flex gap-2">
                {/* Delete / request-deletion affordance inside edit modal */}
                {spark && session && (() => {
                  const role = getCurrentUserRole();
                  const deleteDecision = canDeleteAnyPost(role, spark.authorEntryNumber, session.entryNumber);
                  if (!deleteDecision.allowed && !deleteDecision.needsApproval) return null;
                  if (deleteDecision.needsApproval) {
                    // Admin on someone else's post → "Request deletion from operator"
                    return (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await import("@/lib/storage").then(m => m.requestSparkDeletion('spark', spark.id, spark.title, spark.authorEntryNumber, "Requested by admin"));
                            toast.success("Deletion request sent to operator");
                            setShowEditModal(false);
                          } catch (e: any) {
                            toast.error(e.message || "Failed to request deletion");
                          }
                        }}
                        className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors cursor-pointer"
                      >
                        Request Deletion
                      </button>
                    );
                  }
                  // Operator → "Delete spark"
                  return (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await import("@/lib/storage").then(m => m.deleteSpark(spark.id));
                          toast.success("Spark deleted");
                          setShowEditModal(false);
                          router.push("/home");
                        } catch (e: any) {
                          toast.error(e.message || "Failed to delete spark");
                        }
                      }}
                      className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors cursor-pointer"
                    >
                      Delete Spark
                    </button>
                  );
                })()}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-4 py-2 rounded-[var(--radius-md)] bg-[var(--accent)] text-white text-sm font-medium hover:bg-[var(--accent)]/90 transition-colors cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
