"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Spark, Session } from "@/types/index";
import { CATEGORIES, SEED_SPARKS } from "@/lib/constants";
import { loadSparks, toggleSparkLike, toggleSavedSpark, loadSavedSparkIds, startOrOpenSparkChat, appendChatMessage, subscribeSparksRealtime, subscribeChatsRealtime, normalizeEntry, loadChats, checkChatRateLimit } from "@/lib/storage";
import { toast } from "sonner";
import { getSession } from "@/lib/auth";
import { SparkCard } from "@/components/Sparks/SparkCard";
import { SendToModal } from "@/components/Sparks/SendToModal";
import { Plus } from "lucide-react";
import { loadSettings } from "@/lib/settings";
import { PublishPopup } from "@/components/UI/PublishPopup";

export default function SparksPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const categoryParam: string | null | undefined = searchParams?.get("category") ?? undefined;
  const [session, setSession] = useState<Session | null>(null);
  const [sparks, setSparks] = useState<Spark[]>([]);
  const [chats, setChats] = useState<any[]>([]);
  const [hoverZoomEnabled, setHoverZoomEnabled] = useState(true);
  const [sendToSpark, setSendToSpark] = useState<Spark | null>(null);
  const [showPublishPopup, setShowPublishPopup] = useState(false);

  // Track chats listener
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

    const unsubSparks = subscribeSparksRealtime((remote) => {
      setSparks(remote);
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

    // Keep the feed live: new posts, likes and comments update instantly
    const handlePostsUpdate = () => setSparks(loadSparks());
    window.addEventListener("sparks:posts-updated", handlePostsUpdate);
    window.addEventListener("storage", handlePostsUpdate);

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
      window.removeEventListener("sparks:posts-updated", handlePostsUpdate);
      window.removeEventListener("storage", handlePostsUpdate);
      window.removeEventListener("sparks:user-updated", handleSessionChange);
    };
  }, [router]);

  const handleLike = useCallback(async (id: string) => {
    if (!session) return;
    try {
      await toggleSparkLike(id, session.entryNumber);
      // The optimistic update + subscriber notification handles UI update
      // No need to manually refresh - the event listener will catch the Firestore sync
    } catch (err) {
      console.error("Failed to toggle like:", err);
    }
  }, [session]);

  const handleSave = useCallback((id: string) => {
    toggleSavedSpark(id);
    setSparks(loadSparks());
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
    if (!categoryParam || categoryParam === "All") return sparks;
    return sparks.filter((s) => s.category.toLowerCase() === categoryParam.toLowerCase());
  }, [sparks, categoryParam]);

  const savedIds = loadSavedSparkIds();

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading session...</p>
      </div>
    );
  }

  const activeCategory = categoryParam ? CATEGORIES.find((c) => c.name === categoryParam) : undefined;

  return (
    <div className="space-y-3 pb-24">
      {/* Header with category selector */}
      <div className="px-1">
        <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
          {activeCategory?.name ?? "All Sparks"}
        </h2>
        {activeCategory && (
          <button
            onClick={() => router.push("/sparks")}
            className="text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer mt-1"
          >
            Show all categories
          </button>
        )}
      </div>

      {/* Feed */}
      <div className="space-y-4 hover-dim-group">
        {filteredSparks.length === 0 ? (
          <div className="text-center py-10 text-[var(--fg-muted)]">
            <p>No sparks in this category yet.</p>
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

      {/* Send To Modal */}
      {sendToSpark && (
        <SendToModal
          spark={sendToSpark}
          currentSession={session}
          onClose={() => setSendToSpark(null)}
          onSend={handleSendToChat}
        />
      )}

      {/* Spacer for FAB */}
      <div className="h-16" />

      {/* Floating "Create Spark" Button */}
      <button
        onClick={() => setShowPublishPopup(true)}
        className="fixed bottom-20 right-4 w-14 h-14 rounded-full bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] shadow-lg shadow-[#FCD34D]/25 flex items-center justify-center z-40 transition-all duration-200 cursor-pointer"
        aria-label="Create new Spark"
      >
        <Plus className="w-6 h-6 stroke-[2.5]" />
      </button>

      {/* Publish Popup */}
      <PublishPopup isOpen={showPublishPopup} onClose={() => setShowPublishPopup(false)} />
    </div>
  );
}