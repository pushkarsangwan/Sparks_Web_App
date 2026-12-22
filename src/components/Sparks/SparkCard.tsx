"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Heart,
  MessageCircle,
  Send,
  Share2,
  Sparkles,
  X,
  Edit,
} from "lucide-react";
import { Spark, Session } from "@/types/index";
import { CATEGORIES } from "@/lib/constants";
import {
  loadSavedSparkIds,
  toggleSavedSpark,
  toggleSparkLike,
  updateSpark,
} from "@/lib/storage";
import { getSession, getPublicProfile, getCurrentUserRole, canEditAnyPost, canDeleteAnyPost, isOperatorAuthor } from "@/lib/auth";
import { loadSettings, getHoverZoomSetting, getSwipeActionsSetting } from "@/lib/settings";
import { Avatar } from "@/components/UI/Avatar";
import { UserProfilePopover } from "@/components/UI/UserProfilePopover";
import { CommentsSection } from "@/components/Sparks/CommentsSection";
import { SparkContentView } from "./SparkContentView";
import { toast } from "sonner";

interface SparkCardProps {
  spark: Spark;
  currentEntryNumber: string;
  isSaved?: boolean;
  onLike: (sparkId: string) => void;
  onSave: (sparkId: string) => void;
  onExpand: (spark: Spark) => void;
  onSwipeToChat: (spark: Spark) => void;
  onSendTo?: (spark: Spark) => void;
  onAuthorClick?: (entryNumber: string, name: string) => void;
  hoverFocusEnabled?: boolean;
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function SparkCard({
  spark,
  currentEntryNumber,
  isSaved,
  onLike,
  onSave,
  onExpand,
  onSwipeToChat,
  onSendTo,
  onAuthorClick,
  hoverFocusEnabled,
}: SparkCardProps) {
  const [saved, setSaved] = useState(isSaved ?? loadSavedSparkIds().includes(spark.id));
  const isLiked = spark.likes.includes(currentEntryNumber);
  const categoryObj = CATEGORIES.find((c) => c.name === spark.category);
  const [dragXState, setDragXState] = useState(0);
  const [heartFlash, setHeartFlash] = useState(false);
  const [isHoverFocused, setIsHoverFocused] = useState(false);
  const [settingEnabled, setSettingEnabled] = useState(true);
  const [swipeEnabled, setSwipeEnabled] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentsCount, setCommentsCount] = useState(spark.commentsCount);
  const [commentDraft, setCommentDraft] = useState("");
  const [showProfilePopover, setShowProfilePopover] = useState(false);

  const [sessionName, setSessionName] = useState("Student");
  const [authorAvatar, setAuthorAvatar] = useState<string | undefined>(spark.authorAvatarUrl);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState(spark.title);
  const [editBody, setEditBody] = useState(spark.body);
  const [editCategory, setEditCategory] = useState(spark.category);
  const [editError, setEditError] = useState("");
  useEffect(() => {
    const s = getSession();
    if (s?.name) setSessionName(s.name);
  }, []);

  // Resolve the author's live avatar from the account directory so profile
  // picture updates propagate to every spark they've posted.
  useEffect(() => {
    setAuthorAvatar(getPublicProfile(spark.authorEntryNumber)?.avatarUrl || spark.authorAvatarUrl);
  }, [spark.authorEntryNumber, spark.authorAvatarUrl]);

  const dragStartX = useRef<number | null>(null);
  const dragStartY = useRef<number | null>(null);
  const currentDragX = useRef(0);
  const isHorizontalSwipe = useRef<boolean | null>(null);
  const didDrag = useRef(false);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragX, setDragX] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    // Initialize with hover zoom setting
    const enabled = hoverFocusEnabled !== undefined ? hoverFocusEnabled : getHoverZoomSetting();
    setSettingEnabled(enabled);

    // Initialize swipe actions setting
    const swipeEnabledSetting = getSwipeActionsSetting();
    setSwipeEnabled(swipeEnabledSetting);

    // Listen for settings changes
    const syncSetting = () => {
      if (hoverFocusEnabled !== undefined) {
        setSettingEnabled(hoverFocusEnabled);
      } else {
        setSettingEnabled(getHoverZoomSetting());
      }
      setSwipeEnabled(getSwipeActionsSetting());
    };
    window.addEventListener("sparks:settings-updated", syncSetting);

    return () => {
      window.removeEventListener("sparks:settings-updated", syncSetting);
    };
  }, [hoverFocusEnabled]);

  useEffect(() => {
    if (!isHoverFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsHoverFocused(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isHoverFocused]);

  const handleMouseEnter = () => {
    // Apply base hover scale immediately (slight enlargement)
    if (!settingEnabled) return;
    setIsHovered(true);

    // Clear any existing timer
    if (hoverTimer.current) clearTimeout(hoverTimer.current);

    // Start the 1-second timer for full zoom
    hoverTimer.current = setTimeout(() => {
      setIsHoverFocused(true);
    }, 1000);
  };

  useEffect(() => {
    if (hoverFocusEnabled === false) {
      if (hoverTimer.current) {
        clearTimeout(hoverTimer.current);
        hoverTimer.current = null;
      }
      setIsHoverFocused(false);
    }
  }, [hoverFocusEnabled]);

  const handleMouseLeave = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    setIsHovered(false);
    setIsHoverFocused(false);
    if (dragStartX.current !== null) endDrag();
  };

  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, []);

  const handleCardClick = () => {
    if (isHoverFocused) {
      setIsHoverFocused(false);
      return;
    }
    if (didDrag.current || Math.abs(dragX) > 10) {
      didDrag.current = false;
      return;
    }
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
      // Double-click: like
      if (!isLiked) {
        onLike(spark.id);
        setHeartFlash(true);
        setTimeout(() => setHeartFlash(false), 600);
      }
    } else {
      // Single-click: expand
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null;
        setExpanded(true);
        // Don't navigate - inline expansion handles this
      }, 220);
    }
  };

  const startDrag = (clientX: number, clientY = 0) => {
    if (!swipeEnabled) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    dragStartX.current = clientX;
    dragStartY.current = clientY;
    currentDragX.current = 0;
    isHorizontalSwipe.current = null;
    didDrag.current = false;
  };

  const moveDrag = (clientX: number, clientY = 0) => {
    if (!swipeEnabled) return;
    if (dragStartX.current === null || dragStartY.current === null) return;
    const deltaX = clientX - dragStartX.current;
    const deltaY = clientY - dragStartY.current;

    // Lock axis after 8px so vertical scrolling never triggers swipe-to-chat
    if (isHorizontalSwipe.current === null && (Math.abs(deltaX) > 8 || Math.abs(deltaY) > 8)) {
      isHorizontalSwipe.current = Math.abs(deltaX) > Math.abs(deltaY);
    }
    if (!isHorizontalSwipe.current) return;

    didDrag.current = true;
    const clamped = deltaX > 0 ? Math.min(deltaX, 104) : Math.max(deltaX, -80);
    currentDragX.current = clamped;
    setDragX(clamped);
  };

  const endDrag = () => {
    const finalX = currentDragX.current;
    dragStartX.current = null;
    dragStartY.current = null;
    currentDragX.current = 0;
    isHorizontalSwipe.current = null;
    setDragX(0);

    if (!swipeEnabled) return;
    if (finalX > 64) {
      onSwipeToChat(spark);
    } else if (finalX < -52) {
      onSave(spark.id);
      setSaved((prev) => !prev);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!swipeEnabled) return;
    startDrag(e.touches[0].clientX, e.touches[0].clientY);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!swipeEnabled) return;
    moveDrag(e.touches[0].clientX, e.touches[0].clientY);
  };

  const handleTouchEnd = () => {
    if (!swipeEnabled) return;
    endDrag();
  };

  const handleExpandClick = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setExpanded(true);
    setShowComments(true);
  };

  const handleToggleComments = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowComments((prev) => !prev);
  };

  const handleCollapse = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setExpanded(false);
    setCommentDraft("");
  };

  const isOwnSpark = spark.authorEntryNumber === currentEntryNumber;
  const role = getCurrentUserRole();
  const canEdit = canEditAnyPost(role, spark.authorEntryNumber, currentEntryNumber);
  const deleteDecision = canDeleteAnyPost(role, spark.authorEntryNumber, currentEntryNumber);
  const isDeveloperPost = isOperatorAuthor(spark.authorEntryNumber);

  // Calculate scale based on hover state
  const getCardScale = () => {
    if (isHoverFocused) return 1.15;
    if (isHovered && settingEnabled) return 1.02;
    return 1;
  };

  return (
    <>
      {/* Background blur backdrop when hover focus triggers after 1 second */}
      {isHoverFocused && (
        <div
          role="button"
          tabIndex={-1}
          aria-label="Close hover focus view"
          onClick={() => setIsHoverFocused(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-md transition-all duration-300 animate-fadeIn"
        />
      )}

      {/* Full expanded view (inline, not new page) */}
      {expanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-elevated)]/90 backdrop-blur-lg animate-popIn"
          onClick={handleCollapse}
        >
          <div
            className={`relative z-10 w-full max-w-3xl max-h-[65vh] rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl overflow-y-auto pr-2 transition-all duration-300 ${
              isDeveloperPost ? "bg-[var(--spark-gold)]/50" : ""
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button at top-right */}
            <button
              type="button"
              onClick={handleCollapse}
              className="absolute top-4 right-4 z-10 p-2 rounded-full bg-[var(--bg-elevated)]/90 text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              aria-label="Close expanded spark"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Expand header */}
            <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isHoverFocused) setIsHoverFocused(false);
                    onAuthorClick?.(spark.authorEntryNumber, spark.authorName);
                  }}
                  className="flex items-center gap-2 min-w-0 hover:opacity-90 cursor-pointer"
                >
                  <Avatar name={spark.authorName} src={authorAvatar} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--fg)] truncate font-[family-name:var(--font-space-grotesk)]">
                      {spark.authorName}
                    </p>
                    <p className="text-xs text-[var(--fg-muted)] font-mono truncate">
                      {spark.authorEntryNumber} · {formatRelativeTime(spark.createdAt)}
                    </p>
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
            </div>

            {/* Body */}
            <div className="px-6 py-4">
              <h2 className="font-[family-name:var(--font-space-grotesk)] text-xl font-semibold text-[var(--fg)] leading-snug mb-3">
                {spark.title}
              </h2>
              <SparkContentView body={spark.body} />

              {/* "Edited by admin" note */}
              {spark.editedBy && spark.editedByRole === 'admin' && (
                <p className="text-xs text-[var(--fg-muted)] mt-2 italic">
                  Edited by admin
                </p>
              )}

              {/* Tags */}
              {spark.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-4">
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
            </div>

            {/* Actions */}
            <div className="px-6 py-4 border-t border-[var(--border)]/70 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    if (isHoverFocused) setIsHoverFocused(false);
                    onLike(spark.id);
                  }}
                  className="flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
                >
                  <Heart
                    className={`w-4 h-4 ${isLiked ? "fill-[var(--accent)] text-[var(--accent)]" : "text-[var(--fg-muted)]"}`}
                  />
                  <span>{spark.likes.length}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleComments}
                  className={`flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    showComments ? "text-[var(--accent-secondary)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{commentsCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isHoverFocused) setIsHoverFocused(false);
                    onSave(spark.id);
                  }}
                  className="flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
                >
                  <Bookmark
                    className={`w-4 h-4 ${saved ? "fill-[var(--spark-gold)] text-[var(--spark-gold)]" : "text-[var(--fg-muted)]"}`}
                  />
                </button>

                {/* Edit button — own Sparks only (or admin/operator for any spark) */}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isHoverFocused) setIsHoverFocused(false);
                      setShowEditModal(true);
                    }}
                    className="flex items-center gap-1.5 text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                    aria-label="Edit Spark"
                  >
                    <Edit className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isOwnSpark && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isHoverFocused) setIsHoverFocused(false);
                      onSwipeToChat(spark);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 hover:bg-[var(--accent-secondary)]/25 transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Chat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isHoverFocused) setIsHoverFocused(false);
                    if (onSendTo) onSendTo(spark);
                    else handleExpandClick({ currentTarget: {} } as any);
                  }}
                  title="Send Spark to chat contact"
                  aria-label="Send Spark to chat contact"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send to</span>
                </button>
              </div>
            </div>

            {/* Comments thread */}
            {showComments && (
              <div className="px-6 py-4 border-t border-[var(--border)] bg-[var(--bg)]/40 max-h-[40vh] overflow-y-auto">
                <CommentsSection
                  sparkId={spark.id}
                  currentEntryNumber={currentEntryNumber}
                  currentUserName={sessionName}
                  onCountChange={setCommentsCount}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <div
        className={`relative rounded-[var(--radius-md)] transition-all duration-300 ${
          isHoverFocused ? "z-50 shadow-2xl ring-2 ring-[var(--spark-gold)]" : ""
        }`}
        style={{ transform: `scale(${getCardScale()})` }}
      >
        {/* Swipe Reveal Background */}
        {dragX !== 0 && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 flex items-center px-5 text-xs font-semibold rounded-[var(--radius-md)] ${
              dragX > 0
                ? "justify-start bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)]"
                : "justify-end bg-[var(--spark-gold)]/15 text-[var(--spark-text)]"
            }`}
          >
            {dragX > 0 ? "Release to Chat →" : `← Release to ${saved ? "Unsave" : "Save"}`}
          </div>
        )}

        <article
          onClick={handleCardClick}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={(e) => {
            if (e.button === 0 && swipeEnabled) startDrag(e.clientX, e.clientY);
          }}
          onMouseMove={(e) => {
            if (dragStartX.current !== null && swipeEnabled) moveDrag(e.clientX, e.clientY);
          }}
          onMouseUp={endDrag}
          style={{
            transform: dragX ? `translateX(${dragX}px)` : undefined,
            touchAction: "pan-y",
          }}
          className={`interactive-card card-glow group relative rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-5 transition-all duration-200 cursor-pointer select-none ${
            isDeveloperPost ? "bg-[var(--spark-gold)]/50" : ""
          }`}
        >
          {heartFlash && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
            >
              <Heart className="w-14 h-14 text-[var(--accent)] fill-[var(--accent)] animate-ping" />
            </div>
          )}

          {/* Top metadata row */}
          <div className="flex items-center justify-between gap-3 mb-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isHoverFocused) setIsHoverFocused(false);
                setShowProfilePopover(true);
              }}
              className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 cursor-pointer"
            >
              <Avatar name={spark.authorName} src={authorAvatar} size="sm" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--fg)] truncate font-[family-name:var(--font-space-grotesk)]">
                  {spark.authorName}
                </p>
                <p className="text-xs text-[var(--fg-muted)] font-mono truncate">
                  {spark.authorEntryNumber} · {formatRelativeTime(spark.createdAt)}
                </p>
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

          {/* Spark Title & Body preview */}
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-[var(--fg)] leading-snug mb-2 group-hover:text-[var(--spark-text)] transition-colors">
            {spark.title}
          </h2>
          <SparkContentView
            body={spark.body}
            preview
            onViewFull={handleExpandClick}
            maxPreviewLines={3}
          />

          {/* "Edited by admin" note in collapsed preview */}
          {spark.editedBy && spark.editedByRole === 'admin' && (
            <p className="text-xs text-[var(--fg-muted)] mt-2 italic">
              Edited by admin
            </p>
          )}

          {/* Bottom Action Bar */}
          <div
            className="flex items-center justify-between pt-3 border-t border-[var(--border)]/70"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (isHoverFocused) setIsHoverFocused(false);
                  onLike(spark.id);
                }}
                aria-label={isLiked ? "Unlike spark" : "Like spark"}
                className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isLiked
                    ? "text-[var(--accent)]"
                    : "text-[var(--fg-secondary)] hover:text-[var(--accent)]"
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${isLiked ? "fill-[var(--accent)]" : ""}`}
                />
                <span>{spark.likes.length}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleComments}
                aria-label="Toggle comments"
                className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  showComments
                    ? "text-[var(--accent-secondary)]"
                    : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                }`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>{commentsCount}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isHoverFocused) setIsHoverFocused(false);
                  onSave(spark.id);
                }}
                aria-label={saved ? "Remove bookmark" : "Save spark"}
                className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  saved ? "text-[var(--spark-text)]" : "text-[var(--fg-secondary)] hover:text-[var(--spark-text)]"
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 ${saved ? "fill-[var(--spark-gold)]" : ""}`}
                />
              </button>

              {/* Edit button — own Sparks only (or admin/operator for any spark) (collapsed card) */}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    if (isHoverFocused) setIsHoverFocused(false);
                    setShowEditModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                  aria-label="Edit Spark"
                >
                  <Edit className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!isOwnSpark && (
                <button
                  type="button"
                  onClick={() => {
                    if (isHoverFocused) setIsHoverFocused(false);
                    onSwipeToChat(spark);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 hover:bg-[var(--accent-secondary)]/25 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Chat</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (isHoverFocused) setIsHoverFocused(false);
                  if (onSendTo) onSendTo(spark);
                }}
                title="Send Spark to chat contact"
                aria-label="Send Spark to chat contact"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Send to</span>
              </button>
            </div>
          </div>

          {/* Inline comments thread (collapsed card) */}
          {showComments && (
            <div
              className="mt-4 pt-4 border-t border-[var(--border)]/70"
              onClick={(e) => e.stopPropagation()}
            >
              <CommentsSection
                sparkId={spark.id}
                currentEntryNumber={currentEntryNumber}
                currentUserName={sessionName}
                onCountChange={setCommentsCount}
                compact
              />
            </div>
          )}
        </article>
      </div>

      {/* Profile Popover */}
      {showProfilePopover && (
        <UserProfilePopover
          entryNumber={spark.authorEntryNumber}
          name={spark.authorName}
          avatarUrl={authorAvatar}
          onClose={() => setShowProfilePopover(false)}
          onMessage={() => {
            onSwipeToChat(spark);
          }}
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

            <div className="px-5 py-4 border-t border-[var(--border)] flex items-center justify-between">
              {/* Delete button in edit modal footer */}
              <div className="flex items-center gap-3">
                {deleteDecision.allowed && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.confirm("Are you sure you want to delete this spark? This action cannot be undone.")) {
                        try {
                          const { deleteSpark } = await import("@/lib/storage");
                          await deleteSpark(spark.id);
                          setShowEditModal(false);
                        } catch (err: any) {
                          setEditError(err.message || "Failed to delete spark. Please try again.");
                        }
                      }
                    }}
                    className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors cursor-pointer"
                  >
                    Delete Spark
                  </button>
                )}
                {deleteDecision.needsApproval && !deleteDecision.allowed && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const { requestSparkDeletion } = await import("@/lib/storage");
                        await requestSparkDeletion('spark', spark.id, spark.title, spark.authorEntryNumber);
                        setShowEditModal(false);
                      } catch (err: any) {
                        setEditError(err.message || "Failed to request deletion. Please try again.");
                      }
                    }}
                    className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--accent-secondary)] hover:bg-[var(--accent-secondary)]/10 transition-colors cursor-pointer"
                  >
                    Request Deletion from Operator
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-[var(--radius-md)] text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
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
                      const updated = await updateSpark(spark.id, { title, body, category: editCategory }, currentEntryNumber);
                      if (updated) {
                        setShowEditModal(false);
                        // The spark:posts-updated event will refresh the UI
                      } else {
                        setEditError("Failed to update Spark. You don't have permission to edit this Spark.");
                      }
                    } catch (err: any) {
                      setEditError(err.message || "Failed to update Spark. Please try again.");
                    }
                  }}
                  className="px-4 py-2 rounded-[var(--radius-md)] bg-[var(--accent)] text-white text-sm font-medium hover:bg-[var(--accent)]/90 transition-colors cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}