"use client";

import { useState } from "react";
import { Sparkles, Trash2 } from "lucide-react";
import { Chat } from "@/types/index";
import { Avatar } from "@/components/UI/Avatar";
import { getPublicProfile } from "@/lib/auth";

interface ChatCardProps {
  chat: Chat;
  currentEntryNumber: string;
  isSelected?: boolean;
  onSelect: (chat: Chat) => void;
  onDelete?: (chatId: string) => void;
  onOpenProfile?: (entryNumber: string, name: string) => void;
}

export function formatChatTimestamp(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) {
    return "Yesterday";
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function ChatCard({
  chat,
  currentEntryNumber,
  isSelected = false,
  onSelect,
  onDelete,
  onOpenProfile,
}: ChatCardProps) {
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  const otherEntry =
    chat.participants.find((p) => p !== currentEntryNumber) ||
    chat.participants[0] ||
    "";
  const otherName = chat.participantNames[otherEntry] || otherEntry || "Student";
  const otherAvatar =
    chat.participantAvatars?.[otherEntry] || getPublicProfile(otherEntry)?.avatarUrl;
  const unread = chat.unreadCount?.[currentEntryNumber] || 0;

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDelete) {
      onDelete(chat.id);
    }
    setShowConfirmDelete(false);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(chat)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(chat);
        }
      }}
      className={`group relative w-full text-left p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border flex items-center gap-3 transition-all cursor-pointer ${
        isSelected
          ? "border-[var(--accent-secondary)] ring-1 ring-[var(--accent-secondary)]/30"
          : "border-[var(--border)] hover:border-[var(--border-hover)]"
      }`}
    >
      <Avatar name={otherName} src={otherAvatar} size="md" online />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              if (onOpenProfile) {
                e.stopPropagation();
                onOpenProfile(otherEntry, otherName);
              }
            }}
            className="text-sm font-medium text-[var(--fg)] truncate hover:underline text-left cursor-pointer"
          >
            {otherName}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-[var(--fg-muted)]">
              {formatChatTimestamp(chat.lastMessage.timestamp || chat.updatedAt)}
            </span>
            {onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowConfirmDelete(true);
                }}
                title="Delete Chat"
                aria-label="Delete Chat"
                className="sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p className="text-xs text-[var(--fg-secondary)] truncate">
            {chat.lastMessage.content}
          </p>
          {unread > 0 && (
            <span
              aria-label={`${unread} unread messages`}
              className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-[var(--error)] border border-red-400 text-white text-[10px] font-bold shrink-0"
            >
              {unread}
            </span>
          )}
        </div>

        {chat.referencedSpark && (
          <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-[var(--spark-text)] truncate max-w-full">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate">{chat.referencedSpark.title}</span>
          </p>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {showConfirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-20 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]/98 border border-[var(--error)]/40 p-3 flex flex-col justify-center items-center gap-2 backdrop-blur-sm"
        >
          <p className="text-xs font-semibold text-[var(--fg)] text-center">
            Delete chat with {otherName}?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowConfirmDelete(false);
              }}
              className="px-2.5 py-1 text-xs rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)] hover:text-[var(--fg)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="px-2.5 py-1 text-xs rounded bg-[var(--error)] text-white font-medium hover:bg-red-600 transition-colors cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
