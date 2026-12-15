"use client";

import { useEffect, useRef, useState } from "react";
import { X, MessageSquare, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { Avatar } from "./Avatar";
import { getPublicProfile } from "@/lib/auth";
import { loadSparks } from "@/lib/storage";

interface UserProfilePopoverProps {
  entryNumber: string;
  name: string;
  avatarUrl?: string;
  onClose: () => void;
  onMessage?: () => void;
}

export function UserProfilePopover({
  entryNumber,
  name,
  avatarUrl,
  onClose,
  onMessage,
}: UserProfilePopoverProps) {
  const router = useRouter();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  // Resolve the live profile: registered account wins over stale spark snapshot
  const profile = getPublicProfile(entryNumber);
  const resolvedName = profile?.name || name;
  const resolvedAvatar = profile?.avatarUrl || avatarUrl;
  const sparkCount = loadSparks().filter(
    (s) => s.authorEntryNumber.toUpperCase() === entryNumber.toUpperCase()
  ).length;

  useEffect(() => {
    setMounted(true);
    // Focus trap
    popoverRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    // Click outside to close
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  if (!mounted) return null;

  const handleMessageClick = () => {
    onClose();
    if (onMessage) {
      onMessage();
    } else {
      router.push("/chat");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="popover-title"
    >
      <div
        ref={popoverRef}
        tabIndex={-1}
        className="relative w-full max-w-md mx-4 bg-[var(--bg-elevated)] border border-[var(--border)] rounded-[var(--radius-lg)] shadow-2xl overflow-hidden animate-popIn"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <h2 id="popover-title" className="text-lg font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
            Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="p-2 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 text-center">
          <Avatar name={resolvedName} src={resolvedAvatar} size="xl" />
          <h3 className="mt-4 text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
            {resolvedName}
          </h3>
          <p className="mt-1 text-sm text-[var(--fg-muted)] font-mono">
            {entryNumber}
          </p>

          {profile?.bio && (
            <p className="mt-2.5 text-sm text-[var(--fg-secondary)] leading-relaxed">
              {profile.bio}
            </p>
          )}

          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
            <Sparkles className="w-3 h-3 text-[var(--spark-text)]" />
            {sparkCount} Spark{sparkCount !== 1 ? "s" : ""} posted
          </p>

          {/* Action Buttons */}
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleMessageClick}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 hover:bg-[var(--accent-secondary)]/25 transition-colors cursor-pointer"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Message</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                router.push(
                  `/profile?entry=${encodeURIComponent(entryNumber)}&name=${encodeURIComponent(resolvedName)}`
                );
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <span>View Full Profile</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}