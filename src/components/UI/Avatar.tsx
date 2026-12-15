"use client";

interface AvatarProps {
  name: string;
  src?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  xs: "w-6 h-6 text-[10px]",
  sm: "w-8 h-8 text-xs",
  md: "w-10 h-10 text-sm",
  lg: "w-12 h-12 text-base",
  xl: "w-16 h-16 text-xl",
};

const BG_PALETTE = [
  "bg-[#FF2D75]/20 text-[#FF6B9D] border-[#FF2D75]/35",
  "bg-[#00D4AA]/20 text-[#00D4AA] border-[#00D4AA]/35",
  "bg-[#F5BA42]/20 text-[#FCD34D] border-[#F5BA42]/35",
  "bg-[#60A5FA]/20 text-[#93C5FD] border-[#60A5FA]/35",
  "bg-[#A78BFA]/20 text-[#C4B5FD] border-[#A78BFA]/35",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return BG_PALETTE[Math.abs(hash) % BG_PALETTE.length];
}

export function Avatar({
  name,
  src,
  size = "md",
  online = false,
  className = "",
}: AvatarProps) {
  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {/* Opaque, clipped circle: the wrapper owns the shape and a solid
          theme-token background so transparent PNGs never bleed the page
          background through, and the photo always fills the circle. */}
      <div
        className={`${SIZE_CLASSES[size]} relative inline-flex items-center justify-center overflow-hidden rounded-full ${
          src
            ? "bg-[var(--surface)]"
            : `${getColorClass(name)} font-semibold font-[family-name:var(--font-space-grotesk)] select-none`
        }`}
      >
        {src ? (
          <img
            src={src}
            alt={name}
            draggable={false}
            className="block h-full w-full rounded-full object-cover ring-0"
          />
        ) : (
          <span aria-label={name}>{getInitials(name)}</span>
        )}
      </div>
      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--accent-secondary)] ring-2 ring-[var(--bg-elevated)]"
        />
      )}
    </div>
  );
}
