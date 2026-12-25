"use client";

import { useState, useEffect } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Timer,
  User as UserIcon,
} from "lucide-react";
import { Call, CallCategory } from "@/types/index";
import {
  CALL_CATEGORIES,
  getTimeUntilExpiry,
  getPresetLocationById,
  getCategoryConfig,
} from "@/lib/connect";
import { Avatar } from "@/components/UI/Avatar";

interface CallCardProps {
  call: Call;
  currentEntryNumber: string;
  onClick: (call: Call) => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SeatsBar({ filled, total, compact }: { filled: number; total: number; compact?: boolean }) {
  // When total is 0, it means unlimited capacity (study-notes category)
  const isUnlimited = total === 0;
  const pct = isUnlimited ? 0 : Math.min(100, (filled / total) * 100);
  const isFull = !isUnlimited && filled >= total;

  return (
    <div className="w-full">
      <div className={`flex items-center justify-between ${compact ? "text-[10px]" : "text-xs"} mb-1`}>
        <span className="text-[var(--fg-muted)]">
          {isUnlimited ? "Open to all" : `${filled}/${total} seats filled`}
        </span>
        {isFull && !isUnlimited && (
          <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-dim)] text-[var(--accent)] font-semibold">
            FULL
          </span>
        )}
      </div>
      <div className={`w-full ${compact ? "h-1.5" : "h-2"} rounded-full bg-[var(--surface)] overflow-hidden`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isFull ? "bg-[var(--accent)]" : "bg-[var(--spark-gold)]"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}


export function getCategoryMeta(category: CallCategory) {
  return CALL_CATEGORIES.find((c) => c.id === category) || CALL_CATEGORIES[0];
}

export function SeatsBarInline({ filled, total }: { filled: number; total: number }) {
  return <SeatsBar filled={filled} total={total} compact />;
}

export function CallCard({ call, currentEntryNumber, onClick }: CallCardProps) {
  const [timeLeft, setTimeLeft] = useState<{ hours: number; minutes: number; expired: boolean }>(() =>
    getTimeUntilExpiry(call.expiresAt)
  );
  const [expandedDesc, setExpandedDesc] = useState(false);

  // Live countdown update
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(getTimeUntilExpiry(call.expiresAt));
    }, 30000);
    return () => clearInterval(timer);
  }, [call.expiresAt]);

  const meta = getCategoryMeta(call.category);
  const isCreator = call.authorEntryNumber === currentEntryNumber;
  // study-notes have capacity 0 (unlimited/participants don't need requests)
  const isFull = call.capacity > 0 && call.acceptedCount >= call.capacity;

  const locationName = call.location
    ? call.location.customName || call.location.presetName || ""
    : call.destination || "";

  return (
    <article
      onClick={() => onClick(call)}
      className="interactive-card card-glow group relative rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-4 cursor-pointer select-none hover-dim-group"
    >
      {/* Top row: category + expiry */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border shrink-0"
          style={{
            borderColor: `${meta.color}45`,
            backgroundColor: `${meta.color}18`,
            color: meta.color,
          }}
        >
          <Users className="w-3 h-3" />
          {meta.name}
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium shrink-0 ${
            timeLeft.expired
              ? "bg-[var(--error)]/10 text-[var(--error)]"
              : "bg-[var(--surface)] text-[var(--fg-muted)]"
          }`}
        >
          <Timer className="w-3 h-3" />
          {timeLeft.expired ? "Expired" : `${timeLeft.hours}h ${timeLeft.minutes}m left`}
        </span>
      </div>

      {/* Title */}
      <h3 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-[var(--fg)] leading-snug mb-1.5 group-hover:text-[var(--spark-text)] transition-colors line-clamp-1">
        {call.title}
      </h3>

      {/* Description preview - clamped to 2 lines, expandable on click */}
      {(call.description || call.taskDescription || call.resourceRequired || call.helpNeeded) && (
        <div onClick={(e) => { e.stopPropagation(); onClick(call); }}>
          <p className={`text-xs text-[var(--fg-secondary)] mb-1 ${!expandedDesc ? "line-clamp-2" : ""}`}>
            {call.description || call.taskDescription || call.resourceRequired || call.helpNeeded}
          </p>
          {(call.description || call.taskDescription || call.resourceRequired || call.helpNeeded)!.length > 120 && (
            <span className="text-[10px] text-[var(--spark-gold)] hover:underline cursor-pointer">
              {expandedDesc ? "Show less" : "Read more"}
            </span>
          )}
        </div>
      )}

      {/* Meta info */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--fg-muted)] mb-3">
        {locationName && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3 h-3" />
            {locationName}
          </span>
        )}
        {call.dateTime && (
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            {formatDateTime(call.dateTime)}
          </span>
        )}
      </div>

      {/* Author + seats */}
      <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-[var(--border)]/70">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={call.authorName} src={call.authorAvatarUrl} size="xs" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[var(--fg)] truncate">
              {isCreator ? "You" : call.authorName}
            </p>
            <p className="text-[9px] font-mono text-[var(--fg-muted)] truncate">
              {call.authorEntryNumber}
            </p>
          </div>
        </div>
        <div className="w-28 shrink-0">
          <SeatsBar filled={call.acceptedCount} total={call.capacity} compact />
        </div>
      </div>
    </article>
  );
}