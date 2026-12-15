"use client";

import { useEffect, useState } from "react";
import { Bell, Shield, Sliders, Sparkles, User, Maximize2, Minimize2, Move } from "lucide-react";
import { loadSettings, saveSettings, SettingsState } from "@/lib/settings";

export function SettingsSection() {
  const [settings, setSettings] = useState<SettingsState>(loadSettings());
  const [savedMessage, setSavedMessage] = useState(false);

  useEffect(() => {
    const handleSync = () => setSettings(loadSettings());
    window.addEventListener("sparks:settings-updated", handleSync);
    return () => window.removeEventListener("sparks:settings-updated", handleSync);
  }, []);

  const updateSetting = (key: keyof SettingsState, val: boolean) => {
    const next = saveSettings({ [key]: val });
    setSettings(next);
    setSavedMessage(true);
    setTimeout(() => setSavedMessage(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold font-[family-name:var(--font-space-grotesk)] text-[var(--fg)]">
            App Settings & Preferences
          </h2>
          <p className="text-sm text-[var(--fg-muted)]">
            Customize your Sparks experience and visual interactions.
          </p>
        </div>
        {savedMessage && (
          <span className="text-xs font-medium text-[var(--spark-gold)] bg-[var(--spark-gold)]/10 px-3 py-1 rounded-full animate-fadeIn">
            Saved changes
          </span>
        )}
      </div>

      <div className="rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
        {/* Hover zoom setting */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-[var(--radius-md)] bg-[var(--spark-gold)]/10 text-[var(--spark-gold)] mt-0.5">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">
                1-Second Hover Zoom & Focus
              </h3>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Automatically enlarge a Spark card by 1.5x when hovering over it for 1 second.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.hoverZoom}
            onClick={() => updateSetting("hoverZoom", !settings.hoverZoom)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              settings.hoverZoom ? "bg-[var(--accent)]" : "bg-[var(--surface)] border-[var(--border)]"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                settings.hoverZoom ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Compact Mode */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-[var(--radius-md)] bg-[var(--accent-secondary)]/10 text-[var(--accent-secondary)] mt-0.5">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">
                Compact Feed Mode
              </h3>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Display cards with reduced padding and tighter spacing in feeds.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.compactMode}
            onClick={() => updateSetting("compactMode", !settings.compactMode)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              settings.compactMode ? "bg-[var(--accent)]" : "bg-[var(--surface)] border-[var(--border)]"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                settings.compactMode ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Screen Magnifier */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-[var(--radius-md)] bg-[var(--accent)]/10 text-[var(--accent)] mt-0.5">
              <Maximize2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">
                Screen Magnifier
              </h3>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Movable viewport showing a magnified view of the screen content. Drag to reposition; toggle follow-mouse mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.screenMagnifier}
            onClick={() => updateSetting("screenMagnifier", !settings.screenMagnifier)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              settings.screenMagnifier ? "bg-[var(--accent)]" : "bg-[var(--surface)] border-[var(--border)]"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                settings.screenMagnifier ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
