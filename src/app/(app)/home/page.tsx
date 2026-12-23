"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Spark, Session } from "@/types/index";
import { CATEGORIES, SEED_SPARKS } from "@/lib/constants";
import { loadSparks, toggleSparkLike, toggleSavedSpark, loadSavedSparkIds, startOrOpenSparkChat, appendChatMessage, subscribeSparksRealtime, subscribeChatsRealtime, normalizeEntry, loadChats, checkChatRateLimit } from "@/lib/storage";
import { toast } from "sonner";
import { getSession } from "@/lib/auth";
import { SparkCard } from "@/components/Sparks/SparkCard";
import { Plus } from "lucide-react";
import { loadSettings } from "@/lib/settings";
import { SendToModal } from "@/components/Sparks/SendToModal";
import { PublishPopup } from "@/components/UI/PublishPopup";

export default function HomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<Session | null>(null);
  const [sparks, setSparks] = useState<Spark[]>([]);
  const [chats, setChats] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [hoverZoomEnabled, setHoverZoomEnabled] = useState(true);
  const [sendToSpark, setSendToSpark] = useState<Spark | null>(null);
  const [showPublishPopup, setShowPublishPopup] = useState(false);

  // Get category from URL
  const categoryParam = useMemo(() => {
    return searchParams?.get("category");
  }, [searchParams]);

  // Track if chats listener was set up to avoid re-subscription
  const chatsUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);

    const allSparks = loadSparks();
    setSparks(allSparks);

    // Set up real-time Firestore listener for cross-device sync (PRIMARY DATA SOURCE)
    const unsubSparks = subscribeSparksRealtime((merged) => {
      setSparks(merged);
    });

    // Load and subscribe to chats
    setChats(loadChats());
    if (chatsUnsubRef.current) {
      chatsUnsubRef.current();
    }
    chatsUnsubRef.current = subscribeChatsRealtime(s.entryNumber, (mergedChats) => {
      setChats(mergedChats);
    });

    const settings = loadSettings();
    setHoverZoomEnabled(settings.hoverZoom);

    // Listen for settings changes
    const handleSettingsUpdate = () => {
      const updated = loadSettings();
      setHoverZoomEnabled(updated.hoverZoom);
    };

    window.addEventListener("sparks:settings-updated", handleSettingsUpdate);

    // Listen for session changes (user switching accounts in same tab)
    const handleSessionChange = () => {
      const newSession = getSession();
      if (newSession) {
        setSession(newSession);
      }
    };
    window.addEventListener("sparks:user-updated", handleSessionChange);

    return () => {
      unsubSparks();
      if (chatsUnsubRef.current) {
        chatsUnsubRef.current();
        chatsUnsubRef.current = null;
      }
      window.removeEventListener("sparks:settings-updated", handleSettingsUpdate);
      window.removeEventListener("sparks:user-updated", handleSessionChange);
    };
  }, [router]);

  const handleLike = useCallback(async (id: string) => {
    if (!session) return;
    try {
      await toggleSparkLike(id, session.entryNumber);
      // Force refresh from localStorage to get the latest state
      setSparks(loadSparks());
    } catch (err) {
      console.error("Failed to toggle like:", err);
    }
  }, [session]);

  const handleSave = useCallback((id: string) => {
    toggleSavedSpark(id);
    // Real-time listener will update state automatically
  }, []);

  const handleExpand = useCallback((spark: Spark) => {
    router.push(`/sparks/${spark.id}`);
  }, [router]);

  const handleSwipeToChat = useCallback(
    async (spark: Spark) => {
      if (!session) return;
      if (normalizeEntry(spark.authorEntryNumber) === normalizeEntry(session.entryNumber)) {
        return;
      }
      try {
        // Create chat - this writes to Firestore and updates localStorage
        const chat = await startOrOpenSparkChat({
          currentUserEntry: session.entryNumber,
          currentUserName: session.name,
          spark,
        });

        // Update local chat state optimistically
        setChats((prev) => [chat, ...prev.filter((c) => c.id !== chat.id)]);

        // Navigate after a short delay (debounce time) to let the real-time listener sync
        setTimeout(() => {
          router.push(`/chat?chatId=${encodeURIComponent(chat.id)}`);
        }, 350);
      } catch (err) {
        console.error("[SwipeToChat] Failed to open chat:", err);
        toast.error(err instanceof Error ? err.message : "Could not open chat. Please try again.");
      }
    },
    [session, router]
  );

  const handleSendTo = useCallback((spark: Spark) => {
    setSendToSpark(spark);
  }, []);

  const handleSendToChat = useCallback(async (chat: any) => {
    if (!session || !sendToSpark) return;

    // If the chat is with the spark author (new chat), open or create the direct chat first
    if (chat.id.startsWith("author-")) {
      await startOrOpenSparkChat({
        currentUserEntry: session.entryNumber,
        currentUserName: session.name,
        spark: sendToSpark,
      });
    } else {
      // Rate limiting check for spark share
      if (!checkChatRateLimit(chat.id)) {
        // Could show toast, but silently fail for now
        setSendToSpark(null);
        return;
      }

      // Send the spark as a message in the selected existing chat
      const sparkPreview = {
        id: sendToSpark.id,
        title: sendToSpark.title,
        category: sendToSpark.category,
        authorName: sendToSpark.authorName,
      };

      await appendChatMessage({
        chatId: chat.id,
        senderEntryNumber: session.entryNumber,
        senderName: session.name,
        content: `Shared a spark: ${sendToSpark.title}`,
        sharedSpark: sparkPreview,
      });
    }

    setSendToSpark(null);
  }, [session, sendToSpark]);

  const handleAuthorClick = useCallback((entryNumber: string, name: string) => {
    router.push(`/profile?entry=${encodeURIComponent(entryNumber)}`);
  }, [router]);

  // Filter by category if specified
  const filteredSparks = useMemo(() => {
    let filtered = sparks;

    // Category filter
    if (categoryParam && categoryParam !== "All") {
      filtered = filtered.filter(
        (s) => s.category.toLowerCase() === categoryParam.toLowerCase()
      );
    }

    // Search filter
    if (search.trim()) {
      const lowerSearch = search.toLowerCase().trim();
      filtered = filtered.filter(
        (s) =>
          s.title.toLowerCase().includes(lowerSearch) ||
          s.body.toLowerCase().includes(lowerSearch) ||
          s.tags.some((t) => t.toLowerCase().includes(lowerSearch))
      );
    }

    return filtered;
  }, [sparks, search, categoryParam]);

  const savedIds = loadSavedSparkIds();

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading session...</p>
      </div>
    );
  }

  const activeCategory = CATEGORIES.find((c) => c.name === categoryParam);

  return (
    <div className="space-y-3 pb-24">
      {/* Search */}
      <div className="px-1">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sparks..."
          className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)]"
        />
      </div>

      {/* Header with category selector */}
      <div className="px-1">
        <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
          {activeCategory ? activeCategory.name : "All Sparks"}
        </h2>
      </div>

      {/* Feed */}
      <div className="space-y-4 hover-dim-group">
        {filteredSparks.length === 0 ? (
          <div className="text-center py-10 text-[var(--fg-muted)]">
            <p>No sparks found{search ? " matching your search" : ""}.</p>
            <button
              onClick={() => router.push("/create")}
              className="mt-3 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
            >
              Create a Spark →
            </button>
          </div>
        ) : (
          filteredSparks.map((spark) => (
            <SparkCard
              key={spark.id}
              spark={spark}
              currentEntryNumber={session.entryNumber}
              isSaved={savedIds.includes(spark.id)}
              onLike={handleLike}
              onSave={handleSave}
              onExpand={() => handleExpand(spark)}
              onSwipeToChat={() => handleSwipeToChat(spark)}
              onSendTo={handleSendTo}
              onAuthorClick={handleAuthorClick}
              hoverFocusEnabled={hoverZoomEnabled}
            />
          ))
        )}
      </div>

      {/* Floating "Create Spark" Button - Desktop only, shown on page */}
      {filteredSparks.length > 0 && (
        <div className="hidden sm:block">
          <button
            onClick={() => setShowPublishPopup(true)}
            className="fixed bottom-20 right-4 w-14 h-14 rounded-full bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] shadow-lg shadow-[#FCD34D]/25 flex items-center justify-center z-40 transition-all duration-200 cursor-pointer"
            aria-label="Create new Spark"
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* Publish Popup */}
      <PublishPopup isOpen={showPublishPopup} onClose={() => setShowPublishPopup(false)} />

      {/* Send To Modal */}
      {sendToSpark && (
        <SendToModal
          spark={sendToSpark}
          currentSession={session}
          onClose={() => setSendToSpark(null)}
          onSend={handleSendToChat}
        />
      )}
    </div>
  );
}