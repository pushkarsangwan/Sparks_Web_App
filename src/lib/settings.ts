export interface SettingsState {
  hoverZoom: boolean;
  swipeActionsEnabled: boolean;
  compactMode: boolean;
}

export const DEFAULT_SETTINGS: SettingsState = {
  hoverZoom: true,
  swipeActionsEnabled: true,
  compactMode: false,
};

const SETTINGS_KEY = "sparks_app_settings";

export function loadSettings(): SettingsState {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Partial<SettingsState>): SettingsState {
  const current = loadSettings();
  const updated = { ...current, ...settings };
  if (typeof window !== "undefined") {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event("sparks:settings-updated"));
  }
  return updated;
}

export function getHoverZoomSetting(): boolean {
  return loadSettings().hoverZoom;
}

export function getSwipeActionsSetting(): boolean {
  return loadSettings().swipeActionsEnabled;
}
