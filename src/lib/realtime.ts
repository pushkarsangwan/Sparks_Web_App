import { io, Socket } from "socket.io-client";
import { collection, doc, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { Message } from "@/types/index";

export type RealtimeEvent =
  | { type: "message:new"; chatId: string; message: Message }
  | { type: "typing:start"; chatId: string; entryNumber: string; name: string }
  | { type: "typing:stop"; chatId: string; entryNumber: string }
  | { type: "message:read"; chatId: string; readBy: string };

const CHANNEL_NAME = "sparks_chat_realtime";

let socketInstance: Socket | null = null;
let broadcastChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return broadcastChannel;
}

export function getRealtimeSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  const url = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (!url) return null;

  if (!socketInstance) {
    socketInstance = io(url, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
    });
  }
  return socketInstance;
}

export function emitRealtimeEvent(event: RealtimeEvent): void {
  const ch = getChannel();
  try {
    ch?.postMessage(event);
  } catch {
    // Ignore channel errors
  }

  const sock = getRealtimeSocket();
  if (sock && sock.connected) {
    if (event.type === "message:new") {
      // Send the FULL message object via socket.io for cross-browser/device sync
      // BroadcastChannel only works within same browser, so socket.io needs complete data
      sock.emit("message:send", {
        chatId: event.chatId,
        message: event.message, // Full Message object with all fields
      });
    } else if (event.type === "typing:start") {
      sock.emit("typing:start", { chatId: event.chatId });
    } else if (event.type === "typing:stop") {
      sock.emit("typing:stop", { chatId: event.chatId });
    } else if (event.type === "message:read") {
      sock.emit("message:read", { chatId: event.chatId, readBy: event.readBy });
    }
  }
}

export function subscribeChatRealtime(params: {
  chatId: string;
  entryNumber: string;
  onEvent: (event: RealtimeEvent) => void;
  onFirestoreMessages?: (messages: Message[]) => void;
}): () => void {
  const { chatId, entryNumber, onEvent, onFirestoreMessages } = params;
  const cleanups: Array<() => void> = [];

  // 1. BroadcastChannel cross-tab real-time sync
  const ch = getChannel();
  if (ch) {
    const handler = (e: MessageEvent<RealtimeEvent>) => {
      if (e.data && e.data.chatId === chatId) {
        onEvent(e.data);
      }
    };
    ch.addEventListener("message", handler);
    cleanups.push(() => ch.removeEventListener("message", handler));
  }

  // 2. Socket.io client (when NEXT_PUBLIC_SOCKET_URL is configured)
  const sock = getRealtimeSocket();
  if (sock) {
    sock.emit("join", { chatId, entryNumber });

    const onNew = (payload: { chatId: string; message: Message }) => {
      if (payload.chatId === chatId && payload.message) {
        onEvent({ type: "message:new", chatId: payload.chatId, message: payload.message });
      }
    };
    const onTypingStart = (payload: { chatId: string; entryNumber: string; name: string }) => {
      if (payload.chatId === chatId) {
        onEvent({
          type: "typing:start",
          chatId,
          entryNumber: payload.entryNumber,
          name: payload.name,
        });
      }
    };
    const onTypingStop = (payload: { chatId: string; entryNumber: string }) => {
      if (payload.chatId === chatId) {
        onEvent({
          type: "typing:stop",
          chatId,
          entryNumber: payload.entryNumber,
        });
      }
    };
    const onRead = (payload: { chatId: string; readBy: string }) => {
      if (payload.chatId === chatId) {
        onEvent({ type: "message:read", chatId, readBy: payload.readBy });
      }
    };

    sock.on("message:new", onNew);
    sock.on("typing:start", onTypingStart);
    sock.on("typing:stop", onTypingStop);
    sock.on("message:read", onRead);

    cleanups.push(() => {
      sock.off("message:new", onNew);
      sock.off("typing:start", onTypingStart);
      sock.off("typing:stop", onTypingStop);
      sock.off("message:read", onRead);
    });
  }

  // 3. Firestore onSnapshot listener (500ms debounced)
  if (onFirestoreMessages) {
    try {
      let debounceTimer: ReturnType<typeof setTimeout> | null = null;
      const messagesQuery = query(
        collection(db, "messages"),
        where("chatId", "==", chatId),
        orderBy("createdAt", "asc")
      );
      const unsub = onSnapshot(
        messagesQuery,
        (snapshot) => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            const list: Message[] = snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Message, "id">),
            }));
            if (list.length > 0) {
              onFirestoreMessages(list);
            }
          }, 500);
        },
        () => {
          // Silently fall back to localStorage when offline / rules restrict
        }
      );
      cleanups.push(() => {
        if (debounceTimer) clearTimeout(debounceTimer);
        unsub();
      });
    } catch {
      // Ignore Firestore listener setup errors
    }
  }

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export function subscribeChatsListFirestore(
  entryNumber: string,
  onChatsUpdate: () => void
): () => void {
  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const chatsQuery = query(
      collection(db, "chats"),
      where("participants", "array-contains", entryNumber.trim().toUpperCase())
    );
    const unsub = onSnapshot(
      chatsQuery,
      () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(onChatsUpdate, 300);
      },
      (err) => {
        console.error("[Realtime] Chats list listener error:", err);
      }
    );
    // Keep doc import used cleanly if needed
    void doc;
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch {
    return () => {};
  }
}
