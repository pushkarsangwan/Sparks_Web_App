"use client";

import { useEffect, useState } from "react";
import { X, Settings as SettingsIcon } from "lucide-react";
import { SettingsSection } from "./SettingsSection";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Popup card — centered, not a full page */}
      <div className="relative w-full max-w-lg max-h-[86vh] overflow-y-auto rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl animate-popIn">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2.5">
            <SettingsIcon className="w-5 h-5 text-[var(--spark-gold)]" />
            <h2 className="text-lg font-semibold font-[family-name:var(--font-space-grotesk)] text-[var(--fg)]">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section */}
        <div className="p-6">
          <SettingsSection />
        </div>
      </div>
    </div>
  );
}