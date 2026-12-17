"use client";

import { ReactNode, Suspense, useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
  Settings as SettingsIcon,
} from "lucide-react";
import { clearSession, getSession } from "@/lib/auth";
import { CATEGORIES } from "@/lib/constants";
import { applyTheme, getSavedTheme, ThemeMode } from "@/lib/theme";
import { loadChats, loadNotifications } from "@/lib/storage";
import { Session } from "@/types/index";
import { Avatar } from "@/components/UI/Avatar";
import { ThemeSlider } from "@/components/UI/ThemeSlider";
import { SettingsModal } from "@/components/Settings/SettingsModal";
import { PublishPopup } from "@/components/UI/PublishPopup";
import { ScreenMagnifier } from "@/components/UI/ScreenMagnifier";

const NAV_ITEMS = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/connect", label: "Sparks Connect", icon: Users },
  { href: "/studio", label: "Spark Studio", icon: Sparkles },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile", label: "Profile", icon: UserIcon },
];

function NavLinksList({
  collapsed,
  unreadTotal,
  unreadNotifications,
}: {
  collapsed: boolean;
  unreadTotal: number;
  unreadNotifications: number;
}) {
  const pathname = usePathname();

  return (
    <nav className="space-y-1.5" aria-label="Primary navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href;
        const showBadge =
          (item.href === "/chat" && unreadTotal > 0) ||
          (item.href === "/notifications" && unreadNotifications > 0);
        const badgeValue = item.href === "/chat" ? unreadTotal : unreadNotifications;
        return (
          <Link
            key={item.href}
            href={item.href}
            title={collapsed ? item.label : undefined}
            className={`relative flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-sm)] text-sm font-medium transition-all ${
              isActive
                ? "bg-[var(--accent-dim)] text-[var(--accent)] border border-[var(--accent)]/30"
                : "text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--surface)]"
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            {!collapsed && <span className="flex-1">{item.label}</span>}
            {showBadge && (
              <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-[var(--error)] text-white text-[10px] font-bold">
                {badgeValue}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function MobileNavLinks({
  unreadTotal,
  unreadNotifications,
}: {
  unreadTotal: number;
  unreadNotifications: number;
}) {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <nav
      aria-label="Mobile navigation"
      className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--bg-elevated)]/95 backdrop-blur-md border-t border-[var(--border)] px-3 py-2 flex items-center justify-around"
    >
      <Link
        href="/home"
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${
          pathname === "/home"
            ? "text-[var(--accent)] font-semibold"
            : "text-[var(--fg-muted)]"
        }`}
      >
        <Home className="w-5 h-5" />
        <span>Home</span>
      </Link>

      <Link
        href="/chat"
        className={`relative flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${
          pathname === "/chat"
            ? "text-[var(--accent-secondary)] font-semibold"
            : "text-[var(--fg-muted)]"
        }`}
      >
        <MessageSquare className="w-5 h-5" />
        {unreadTotal > 0 && (
          <span className="absolute -top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--error)] text-white text-[9px] font-bold flex items-center justify-center">
            {unreadTotal}
          </span>
        )}
        <span>Chat</span>
      </Link>

      <Link
        href="/connect"
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${
          pathname === "/connect"
            ? "text-[var(--accent)] font-semibold"
            : "text-[var(--fg-muted)]"
        }`}
      >
        <Users className="w-5 h-5" />
        <span>Connect</span>
      </Link>

      <Link
        href="/notifications"
        className={`relative flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${
          pathname === "/notifications"
            ? "text-[var(--accent)] font-semibold"
            : "text-[var(--fg-muted)]"
        }`}
      >
        <Bell className="w-5 h-5" />
        {unreadNotifications > 0 && (
          <span className="absolute -top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--error)] text-white text-[9px] font-bold flex items-center justify-center">
            {unreadNotifications}
          </span>
        )}
        <span>Alerts</span>
      </Link>

      <Link
        href="/profile"
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${
          pathname === "/profile"
            ? "text-[var(--accent)] font-semibold"
            : "text-[var(--fg-muted)]"
        }`}
      >
        <UserIcon className="w-5 h-5" />
        <span>Profile</span>
      </Link>
    </nav>
  );
}

function MobileFab({ onCreateSpark }: { onCreateSpark: () => void }) {
  return (
    <button
      onClick={onCreateSpark}
      aria-label="Create Spark"
      className="sm:hidden fixed bottom-20 right-4 z-40 w-12 h-12 rounded-full bg-[#FCD34D] text-[#991B1B] shadow-xl shadow-[#FCD34D]/40 border-2 border-[var(--bg)] cursor-pointer flex items-center justify-center animate-expandBR"
    >
      <Plus className="w-6 h-6 stroke-[2.5]" />
    </button>
  );
}

export default function AppLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showPublishPopup, setShowPublishPopup] = useState(false);

  useEffect(() => {
    const current = getSession();
    if (!current) {
      router.replace("/");
      return;
    }
    setSession(current);
    const savedTheme = getSavedTheme();
    setTheme(savedTheme);
    applyTheme(savedTheme);
    setReady(true);

    const syncUnread = () => {
      const chats = loadChats();
      const total = chats.reduce(
        (acc, c) => acc + (c.unreadCount?.[current.entryNumber] || 0),
        0
      );
      setUnreadTotal(total);

      const notifs = loadNotifications();
      setUnreadNotifications(notifs.filter((n) => !n.read).length);
    };
    const syncUser = () => {
      const updated = getSession();
      if (updated) setSession(updated);
    };

    syncUnread();
    window.addEventListener("sparks:chats-updated", syncUnread);
    window.addEventListener("sparks:notifications-updated", syncUnread);
    window.addEventListener("sparks:posts-updated", syncUnread);
    window.addEventListener("sparks:user-updated", syncUser);
    window.addEventListener("storage", syncUnread);
    window.addEventListener("storage", syncUser);
    const poll = setInterval(syncUnread, 5000);
    return () => {
      window.removeEventListener("sparks:chats-updated", syncUnread);
      window.removeEventListener("sparks:notifications-updated", syncUnread);
      window.removeEventListener("sparks:posts-updated", syncUnread);
      window.removeEventListener("sparks:user-updated", syncUser);
      window.removeEventListener("storage", syncUnread);
      window.removeEventListener("storage", syncUser);
      clearInterval(poll);
    };
  }, [router]);

  const handleThemeChange = (next: ThemeMode) => {
    setTheme(next);
    applyTheme(next);
  };

  const handleSignOut = () => {
    clearSession();
    router.replace("/");
  };

  const displayName = session?.name || "Student";
  const displayEntry = session?.entryNumber || "";

  if (!ready || !session) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg)]"
      >
        <div className="w-8 h-8 rounded-full border-2 border-[var(--spark-gold)]/30 border-t-[var(--spark-gold)] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)] flex flex-col sm:flex-row transition-colors duration-200">
      {/* Desktop Left Sidebar Rail (> 640px) */}
      <aside
        className={`hidden sm:flex flex-col justify-between sticky top-0 h-screen border-r border-[var(--border)] bg-[var(--bg-elevated)] transition-all duration-200 shrink-0 ${
          collapsed ? "w-[76px] px-3 py-5" : "w-[244px] px-4 py-5"
        }`}
      >
        <div>
          {/* Brand Header with Sparks Logo */}
          <div className="flex items-center gap-3 mb-7 px-1">
            <Link href="/home" className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-[10px] overflow-hidden shadow-sm shrink-0">
                <img
                  src="/sparks-logo.png"
                  alt="Sparks logo"
                  className="w-full h-full object-cover"
                />
              </div>
              {!collapsed && (
                <span className="font-[family-name:var(--font-space-grotesk)] text-xl font-bold text-[var(--spark-text)] tracking-tight truncate">
                  Sparks
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer shrink-0"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Nav Links wrapped in Suspense */}
          <Suspense fallback={<div className="h-40" />}>
            <NavLinksList
              collapsed={collapsed}
              unreadTotal={unreadTotal}
              unreadNotifications={unreadNotifications}
            />
          </Suspense>

          {/* Create Spark CTA */}
          <button
            onClick={() => setShowPublishPopup(true)}
            className={`mt-5 w-full flex items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] font-semibold text-sm py-2.5 transition-all shadow-md shadow-[#FCD34D]/20 cursor-pointer ${
              collapsed ? "px-2" : "px-4"
            }`}
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            {!collapsed && <span>New Spark</span>}
          </button>
        </div>

        {/* Bottom Left Panel Controls */}
        <div className="space-y-3">
          <ThemeSlider
            theme={theme}
            onChange={handleThemeChange}
            collapsed={collapsed}
          />

          <div className="pt-3 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2">
              <Link
                href="/profile"
                className="flex items-center gap-2.5 min-w-0 hover:opacity-90"
              >
                <Avatar
                  name={displayName}
                  src={session?.avatarUrl}
                  size="sm"
                  online
                />
                {!collapsed && (
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--fg)] truncate">
                      {displayName}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--fg-muted)] truncate">
                      {displayEntry}
                    </p>
                  </div>
                )}
              </Link>
              {!collapsed && (
                <>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    title="Settings"
                    aria-label="Open settings"
                    className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                  >
                    <SettingsIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title="Log out"
                    aria-label="Log out"
                    className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header (≤ 640px) */}
      <header className="sm:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-[var(--bg-elevated)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <Link href="/home" className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg overflow-hidden shadow-sm">
            <img
              src="/sparks-logo.png"
              alt="Sparks logo"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold text-[var(--spark-text)]">
            Sparks
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)] hover:text-[var(--fg)] transition-colors"
          >
            <SettingsIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              handleThemeChange(theme === "light" ? "dark" : "light")
            }
            aria-label="Toggle light and dark mode"
            className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)]"
          >
            {theme === "light" ? (
              <Sun className="w-4 h-4 text-[#D97706]" />
            ) : (
              <Moon className="w-4 h-4 text-[#F5BA42]" />
            )}
          </button>
          <Link href="/profile" className="flex items-center gap-2">
            <span className="text-xs font-mono text-[var(--fg-muted)]">
              {displayEntry}
            </span>
            <Avatar
              name={displayName}
              src={session?.avatarUrl}
              size="xs"
              online
            />
          </Link>
        </div>
      </header>

      {/* Center Main Content Area */}
      <main className="flex-1 min-w-0 pb-24 sm:pb-8">
        <div className="max-w-3xl mx-auto px-4 py-5 sm:py-7">{children}</div>
      </main>

      {/* Desktop Right Sticky Rail (xl+) */}
      <aside className="hidden xl:block w-[290px] shrink-0 border-l border-[var(--border)] bg-[var(--bg-elevated)]/50 px-5 py-6">
        <div className="sticky top-6 space-y-5">
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border)] p-4">
            <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-semibold text-[var(--fg)] mb-1">
              Articulate an Idea
            </h3>
            <p className="text-xs text-[var(--fg-secondary)] leading-relaxed mb-3">
              Turn a rough campus thought into a clear Spark using guided
              templates.
            </p>
            <Link
              href="/studio"
              className="inline-flex items-center justify-center w-full py-2 px-3 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--spark-gold)]/60 text-xs font-semibold text-[var(--spark-text)] transition-colors"
            >
              Open Spark Studio →
            </Link>
          </div>

          <div className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border)] p-4">
            <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-semibold text-[var(--fg)] mb-3">
              Idea Categories
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/home?category=${encodeURIComponent(cat.name)}`}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:border-[var(--fg-muted)] transition-colors"
                >
                  {cat.name}
                </Link>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-[var(--fg-muted)] px-1">
            Built By: Pushkar Sangwan
          </p>
        </div>
      </aside>

      {/* Mobile Navigation */}
      <Suspense fallback={null}>
        <MobileNavLinks
          unreadTotal={unreadTotal}
          unreadNotifications={unreadNotifications}
        />
        <MobileFab onCreateSpark={() => setShowPublishPopup(true)} />
      </Suspense>

      {/* Settings Modal */}
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Publish Popup */}
      <PublishPopup isOpen={showPublishPopup} onClose={() => setShowPublishPopup(false)} />

      {/* Screen Magnifier */}
      <ScreenMagnifier />
    </div>
  );
}
