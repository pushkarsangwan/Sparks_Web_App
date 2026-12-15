"use client";

import { useMemo, useState } from "react";
import { Flame, GraduationCap, Heart, Search, Smile, ThumbsUp, X } from "lucide-react";

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

interface EmojiCategory {
  id: string;
  name: string;
  icon: typeof Smile;
  emojis: string[];
}

const CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    name: "Smileys",
    icon: Smile,
    emojis: [
      "😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "🙃", "😉", "😊",
      "😇", "🥰", "😍", "🤩", "😘", "😗", "😋", "😛", "😜", "🤪", "😝", "🤗",
      "🤭", "🤫", "🤔", "🤐", "🤨", "😐", "😑", "😶", "😏", "😒", "🙄", "😬",
      "🤥", "😌", "😔", "😪", "🤤", "😴", "😷", "🤒", "🤕", "🤢", "🤮", "🥵",
      "🥶", "🥴", "😵", "🤯", "🤠", "🥳", "😎", "🤓", "🧐", "😕", "😟", "🙁",
      "😮", "😯", "😲", "😳", "🥺", "😦", "😧", "😨", "😰", "😥", "😢", "😭",
      "😱", "😖", "😣", "😞", "😓", "😩", "😫", "🥱", "😤", "😡", "😠", "🤬",
      "💀", "☠️", "💩", "🤡", "👻", "👽", "🤖",
    ],
  },
  {
    id: "gestures",
    name: "Gestures",
    icon: ThumbsUp,
    emojis: [
      "👍", "👎", "👊", "✊", "🤛", "🤜", "🤞", "✌️", "🤟", "🤘", "👌", "🤌",
      "🤏", "👈", "👉", "👆", "👇", "☝️", "✋", "🤚", "🖐️", "🖖", "👋", "🤙",
      "💪", "🦾", "🙏", "🤝", "👏", "🙌", "👐", "🤲", "🫂", "🧑‍💻", "👩‍💻", "👨‍💻",
      "🧑‍🎓", "👩‍🎓", "👨‍🎓", "🙋", "🙋‍♂️", "🙋‍♀️", "🙆", "🙆‍♂️", "🙆‍♀️", "🤷", "🤷‍♂️", "🤷‍♀️",
    ],
  },
  {
    id: "sparks",
    name: "Sparks & Ideas",
    icon: Flame,
    emojis: [
      "🔥", "✨", "⚡", "💡", "🌟", "⭐", "💫", "💥", "🎯", "🚀", "🛸", "🧠",
      "🔮", "🎨", "🛠️", "🔬", "🔭", "🧪", "📐", "📈", "📊", "💎", "🌈", "☀️",
      "🌙", "🪐", "🪄", "🏆", "🥇", "🥈", "🥉", "🏅", "🎖️", "🎪", "📍", "🔑",
    ],
  },
  {
    id: "campus",
    name: "Campus & Life",
    icon: GraduationCap,
    emojis: [
      "📚", "📖", "📝", "✏️", "✒️", "📎", "📌", "💻", "🖥️", "📱", "🎓", "🎒",
      "🏫", "☕", "🍕", "🍔", "🍟", "🥪", "🍩", "🍪", "🍎", "🍜", "🥤", "🎮",
      "🕹️", "🎧", "🎤", "🎬", "⚽", "🏀", "🏈", "🎾", "🏸", "🏃", "🚴", "🎸",
    ],
  },
  {
    id: "hearts",
    name: "Hearts & Symbols",
    icon: Heart,
    emojis: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕",
      "💞", "💓", "💗", "💖", "💘", "💝", "💟", "💯", "💢", "💬", "💭", "🗯️",
      "✅", "❌", "⚠️", "ℹ️", "🔔", "🔕", "🟢", "🟡", "🔴", "🔵", "🟣", "⬛",
      "⬜", "⭐", "🎉", "🎊", "🚩", "🏁", "☕", "🍻",
    ],
  },
];

export function EmojiPicker({ onSelect, onClose }: EmojiPickerProps) {
  const [activeCategory, setActiveCategory] = useState("smileys");
  const [search, setSearch] = useState("");

  const currentCategory = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];

  const displayedEmojis = useMemo(() => {
    if (!search.trim()) {
      return currentCategory.emojis;
    }
    const all = CATEGORIES.flatMap((c) => c.emojis);
    // When searching, filter by unique list
    return Array.from(new Set(all));
  }, [search, currentCategory]);

  return (
    <div className="border-t border-[var(--border)] bg-[var(--bg-elevated)] p-3 space-y-2.5 animate-in fade-in duration-150">
      <div className="flex items-center justify-between gap-2">
        {/* Category Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id && !search;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.id);
                  setSearch("");
                }}
                title={cat.name}
                aria-label={cat.name}
                className={`p-1.5 rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[var(--accent-dim)] text-[var(--accent)] border border-[var(--accent)]/30"
                    : "text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)]"
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close emoji picker"
          className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[var(--fg-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter emojis..."
          className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:border-[var(--accent-secondary)]"
        />
      </div>

      {/* Emoji Grid */}
      <div className="grid grid-cols-8 sm:grid-cols-10 gap-1 max-h-44 overflow-y-auto p-1 bg-[var(--surface)]/50 rounded-[var(--radius-sm)] border border-[var(--border)]/60">
        {displayedEmojis.map((emoji, index) => (
          <button
            key={`${emoji}-${index}`}
            type="button"
            onClick={() => onSelect(emoji)}
            className="h-8 w-8 flex items-center justify-center rounded hover:bg-[var(--surface-hover)] active:scale-110 transition-transform text-lg cursor-pointer select-none"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
