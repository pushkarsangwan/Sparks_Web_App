import { Call, JoinRequest, CallCategory, CallStatus, RequestStatus, VisibilityScope, Notification } from "@/types/index";
import { getSession, getPublicProfile, getCurrentUserRole, canEditAnyPost, canDeleteAnyPost } from "./auth";
import { emitRealtimeEvent } from "./realtime";
import {
  addNotification,
  deleteNotificationByRequestId,
  buildOneToOneChatId,
  enforceOneToOneChat,
  openOrCreateDirectChat,
  appendChatMessage,
  sanitizeMessageContent,
  loadChats,
  loadMessages,
  stripUndefined,
  toIsoString,
  requestSparkDeletion,
} from "./storage";
import { formatExpiryDate, isExpired, getTimeUntilExpiry } from "./connect";
import { doc, setDoc, collection, getDocs, query, orderBy, limit, where, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Import merge helper from storage
import { mergeCallsLists } from "./storage";

/* ---------------------------------------------------------------------------
 * Helper functions
 * ------------------------------------------------------------------------- */

/* ---------------------------------------------------------------------------
 * Sparks Connect — LocalStorage Keys
 * ------------------------------------------------------------------------- */

const CALLS_KEY = "sparks_connect_calls_v1";
const REQUESTS_KEY = "sparks_connect_requests_v1";

/* ---------------------------------------------------------------------------
 * Helper functions
 * ------------------------------------------------------------------------- */

function getCurrentEntryNumber(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const session = localStorage.getItem("sparks_session");
    if (!session) return null;
    const parsed = JSON.parse(session);
    return parsed.entryNumber || null;
  } catch {
    return null;
  }
}

function getSessionSafe(): { entryNumber: string; name: string; avatarUrl?: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("sparks_session");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function notifyCallsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sparks:connect-calls-updated"));
  }
}

function notifyRequestsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sparks:connect-requests-updated"));
  }
}

/* ---------------------------------------------------------------------------
 * Calls — Load / Save
 * ------------------------------------------------------------------------- */

function loadAllCalls(): Call[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CALLS_KEY);
    return raw ? (JSON.parse(raw) as Call[]) : [];
  } catch {
    return [];
  }
}

function saveAllCalls(calls: Call[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(CALLS_KEY, JSON.stringify(calls));
  notifyCallsUpdated();
}

/* ---------------------------------------------------------------------------
 * Join Requests — Load / Save
 * ------------------------------------------------------------------------- */

function loadAllRequests(): JoinRequest[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(REQUESTS_KEY);
    return raw ? (JSON.parse(raw) as JoinRequest[]) : [];
  } catch {
    return [];
  }
}

function saveAllRequests(requests: JoinRequest[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(REQUESTS_KEY, JSON.stringify(requests));
  notifyRequestsUpdated();
}

/* ---------------------------------------------------------------------------
 * Firestore Sync for Calls (cross-device visibility)
 * ------------------------------------------------------------------------- */

const CALLS_COLLECTION = "connect_calls";
const REQUESTS_COLLECTION = "connect_requests";

/** Sync a single Call to Firestore for cross-device visibility */
export async function syncCallToFirestore(call: Call): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    await setDoc(doc(db, CALLS_COLLECTION, call.id), stripUndefined(call), { merge: true });
  } catch (err) {
    console.error("[Connect] Failed to sync call to Firestore:", err);
  }
}

/** Sync a JoinRequest to Firestore for cross-device visibility */
export async function syncRequestToFirestore(request: JoinRequest): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    await setDoc(doc(db, REQUESTS_COLLECTION, request.id), stripUndefined(request), {
      merge: true,
    });
  } catch (err) {
    console.error("[Connect] Failed to sync request to Firestore:", err);
  }
}

/** Pull Calls from Firestore and merge with local */
export async function pullCallsFromFirestore(): Promise<Call[]> {
  if (typeof window === "undefined") return loadCalls();
  try {
    const callsQuery = query(
      collection(db, CALLS_COLLECTION),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const snap = await Promise.race([
      getDocs(callsQuery),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);
    if (!snap) return loadCalls();

    const remoteCalls: Call[] = [];
    snap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      remoteCalls.push({
        ...(data as Omit<Call, "id">),
        id: (data.id as string) || d.id,
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      });
    });

    const merged = remoteCalls.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    saveAllCalls(merged);
    return merged;
  } catch (err) {
    console.error("[Connect] Failed to pull calls:", err);
    return loadCalls();
  }
}

/** Subscribe to real-time Calls updates from Firestore - returns only ACTIVE calls */
export function subscribeCallsRealtime(onUpdate: (calls: Call[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  // Use a ref to track the current callback
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  try {
    const callsQuery = query(
      collection(db, CALLS_COLLECTION),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const unsub = onSnapshot(
      callsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteCalls: Call[] = snapshot.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              ...(data as Omit<Call, "id">),
              id: (data.id as string) || d.id,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });

          // Filter out deleted and auto-expire based on server time
          // Only return ACTIVE calls (matching loadActiveCalls behavior)
          // Note: We do NOT auto-upgrade expired/full status here - Firestore is source of truth
          // The processExpiredCalls() function handles status updates and syncs to Firestore
          const now = new Date();
          const activeCalls = remoteCalls
            .filter((c) => c.status !== "deleted")
            .filter((c) => c.status === "active") // Only active calls - let Firestore be source of truth
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

          // Save all calls (including expired/full) to localStorage for other views
          // Note: capacity === 0 means study-notes (unlimited participants, no join requests needed)
          const allCalls = remoteCalls
            .filter((c) => c.status !== "deleted")
            .map((c) => {
              // Auto-expire based on expiry timestamp
              if (c.status === "active" && isExpired(c.expiresAt)) {
                return { ...c, status: "expired" as CallStatus, updatedAt: new Date().toISOString() };
              }
              // Full check only applies when capacity > 0 (study-notes have unlimited capacity)
              if (c.status === "active" && c.capacity > 0 && c.acceptedCount >= c.capacity) {
                return { ...c, status: "full" as CallStatus, updatedAt: new Date().toISOString() };
              }
              return c;
            })
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

          saveAllCalls(allCalls);
          // Use the current callback ref
          callbackRef.current(activeCalls);
        }, 300);
      },
      (err) => {
        console.error("[Connect] Calls listener error:", err);
        callbackRef.current(loadActiveCalls());
      }
    );

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch (err) {
    console.error("[Connect] Failed to subscribe to calls:", err);
    return () => {};
  }
}

/** Subscribe to real-time JoinRequests updates from Firestore */
export function subscribeRequestsRealtime(onUpdate: (requests: JoinRequest[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  // Use a ref to track the current callback
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  try {
    const reqQuery = query(collection(db, REQUESTS_COLLECTION), limit(200));

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const unsub = onSnapshot(
      reqQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteReqs: JoinRequest[] = snapshot.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              ...(data as Omit<JoinRequest, "id">),
              id: (data.id as string) || d.id,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          saveAllRequests(remoteReqs);
          // Use the current callback ref
          callbackRef.current(remoteReqs);
        }, 300);
      },
      (err) => {
        console.error("[Connect] Requests listener error:", err);
        callbackRef.current(loadAllRequests());
      }
    );

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch (err) {
    console.error("[Connect] Failed to subscribe to requests:", err);
    return () => {};
  }
}

/* ---------------------------------------------------------------------------
 * Public API — Calls
 * ------------------------------------------------------------------------- */

export function loadCalls(): Call[] {
  const calls = loadAllCalls();
  // Filter out expired/deleted calls by default, but keep them for creator view
  const now = new Date();
  return calls
    .filter((c) => c.status !== "deleted")
    .map((c) => {
      // Auto-update status if expired
      // Note: capacity === 0 means study-notes (unlimited/participants don't need requests)
      if (c.status === "active" && isExpired(c.expiresAt)) {
        return { ...c, status: "expired" as CallStatus, updatedAt: new Date().toISOString() };
      }
      if (c.status === "active" && c.capacity > 0 && c.acceptedCount >= c.capacity) {
        return { ...c, status: "full" as CallStatus, updatedAt: new Date().toISOString() };
      }
      return c;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function loadActiveCalls(): Call[] {
  return loadCalls().filter((c) => c.status === "active");
}

export function loadCallById(callId: string): Call | null {
  const calls = loadAllCalls();
  return calls.find((c) => c.id === callId) || null;
}

export function loadCallsByAuthor(entryNumber: string): Call[] {
  return loadAllCalls().filter((c) => c.authorEntryNumber === entryNumber);
}

export function loadCallsByCategory(category: CallCategory): Call[] {
  return loadActiveCalls().filter((c) => c.category === category);
}

export function loadCallsByLocation(locationName: string): Call[] {
  const lower = locationName.toLowerCase();
  return loadActiveCalls().filter((c) =>
    c.location?.presetName?.toLowerCase().includes(lower) ||
    c.location?.customName?.toLowerCase().includes(lower)
  );
}

export function createCall(callInput: Omit<Call, "id" | "acceptedCount" | "halfwayNotified" | "status" | "createdAt" | "updatedAt" | "authorRole">): Call {
  const now = new Date().toISOString();
  const newCall: Call = {
    ...callInput,
    authorRole: getCurrentUserRole(),
    id: `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    acceptedCount: 0,
    halfwayNotified: false,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
  const current = loadAllCalls();
  const updated = [newCall, ...current];
  saveAllCalls(updated);

  // Sync to Firestore for cross-device visibility
  syncCallToFirestore(newCall);

  return newCall;
}

export function updateCall(callId: string, updates: Partial<Omit<Call, "id" | "authorEntryNumber" | "createdAt" | "editedBy" | "editedByRole">>, editorEntryNumber: string): Call | null {
  const calls = loadAllCalls();
  const index = calls.findIndex((c) => c.id === callId);
  if (index === -1) return null;

  const call = calls[index];

  // Permission gate: operators/admins can edit anything; users only their own.
  const actorRole = getCurrentUserRole();
  if (!canEditAnyPost(actorRole, call.authorEntryNumber, editorEntryNumber)) {
    throw new Error("You can only edit your own Calls.");
  }

  const now = new Date().toISOString();

  // Check if this is a moderator edit
  const isModeratorEdit = editorEntryNumber !== call.authorEntryNumber;

  const updateData: Partial<Call> = { ...updates, updatedAt: now };

  // Stamp moderator info only when someone else edits the call
  if (isModeratorEdit) {
    updateData.editedBy = editorEntryNumber;
    updateData.editedByRole = actorRole;
  }

  const updatedCall = { ...call, ...updateData };
  calls[index] = updatedCall;
  saveAllCalls(calls);

  // Sync to Firestore for cross-device visibility
  syncCallToFirestore(updatedCall);

  // Notify the author ONLY on admin edits (operator edits stay silent)
  if (isModeratorEdit && actorRole === "admin") {
    const session = getSession();
    addNotification({
      type: "spark-edited",
      recipientEntryNumber: call.authorEntryNumber,
      actorEntryNumber: editorEntryNumber,
      actorName: session?.name || editorEntryNumber,
      actorAvatarUrl: session?.avatarUrl,
      sparkId: callId,
      callTitle: call.title,
      createdAt: now,
      read: false,
    });
  }

  return updatedCall;
}

export function deleteCall(callId: string): boolean {
  const calls = loadAllCalls();
  const index = calls.findIndex((c) => c.id === callId);
  if (index === -1) return false;

  const call = calls[index];

  // Permission gate: operators can delete anything; admins can delete their own,
  // deleting someone else's needs operator approval.
  const actorRole = getCurrentUserRole();
  const session = getSession();
  const editorEntryNumber = session?.entryNumber || "";
  const deleteDecision = canDeleteAnyPost(actorRole, call.authorEntryNumber, editorEntryNumber);

  if (!deleteDecision.allowed) {
    throw new Error("You can only delete your own Calls.");
  }

  // If admin needs approval, this should be called via requestSparkDeletion instead
  if (deleteDecision.needsApproval) {
    throw new Error("Admin deletion of another user's call requires operator approval. Use requestSparkDeletion.");
  }

  // Mark as deleted instead of removing to preserve request history
  calls[index] = { ...calls[index], status: "deleted", updatedAt: new Date().toISOString() };
  saveAllCalls(calls);

  // Sync to Firestore for cross-device visibility
  syncCallToFirestore(calls[index]);

  // Also clean up pending requests for this call
  const requests = loadAllRequests();
  const updatedRequests = requests.map((r) =>
    r.callId === callId && r.status === "pending" ? { ...r, status: "cancelled" as RequestStatus, updatedAt: new Date().toISOString() } : r
  );
  saveAllRequests(updatedRequests);

  return true;
}

/* ---------------------------------------------------------------------------
 * Join Requests
 * ------------------------------------------------------------------------- */

export function loadRequestsForCall(callId: string): JoinRequest[] {
  return loadAllRequests()
    .filter((r) => r.callId === callId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export function loadRequestsByRequester(entryNumber: string): JoinRequest[] {
  return loadAllRequests()
    .filter((r) => r.requesterEntryNumber === entryNumber)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function loadPendingRequestsForCall(callId: string): JoinRequest[] {
  return loadRequestsForCall(callId).filter((r) => r.status === "pending");
}

export function loadAcceptedRequestsForCall(callId: string): JoinRequest[] {
  return loadRequestsForCall(callId).filter((r) => r.status === "accepted");
}

export function createJoinRequest(
  callId: string,
  requesterEntryNumber: string,
  requesterName: string,
  requesterAvatarUrl?: string
): JoinRequest | { error: string } {
  const call = loadCallById(callId);
  if (!call) return { error: "Call not found" };

  if (call.status !== "active") return { error: "This call is no longer accepting requests" };
  if (call.authorEntryNumber === requesterEntryNumber) return { error: "You cannot join your own call" };
  // For study-notes (capacity === 0), no join request is needed - direct messaging only
  if (call.capacity > 0 && call.acceptedCount >= call.capacity) return { error: "This call is full" };

  // Check for existing request
  const existing = loadAllRequests().find(
    (r) => r.callId === callId && r.requesterEntryNumber === requesterEntryNumber && r.status !== "cancelled"
  );
  if (existing) return { error: "You have already requested to join this call" };

  const now = new Date().toISOString();
  const newRequest: JoinRequest = {
    id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    callId,
    requesterEntryNumber,
    requesterName,
    requesterAvatarUrl,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  const requests = loadAllRequests();
  requests.push(newRequest);
  saveAllRequests(requests);

  // Sync to Firestore for cross-device visibility
  syncRequestToFirestore(newRequest);

  // Notify the creator
  const session = getSessionSafe();
  if (session) {
    addCallNotification({
      type: "join-request",
      recipientEntryNumber: call.authorEntryNumber,
      actorEntryNumber: requesterEntryNumber,
      actorName: requesterName,
      actorAvatarUrl: requesterAvatarUrl,
      callId,
      callTitle: call.title,
      requestId: newRequest.id,
      createdAt: now,
      read: false,
    });
  }

  return newRequest;
}

/**
 * Authorization guard: can the given user participate in messaging for this call?
 * Returns true for the call creator and for any accepted participant.
 * For study-notes (capacity === 0), anyone can message the creator directly.
 */
export function canMessageInCall(call: Call, entryNumber: string): boolean {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return false;
  if (call.authorEntryNumber === normalized) return true;
  // Study-notes category: anyone can message the creator directly (no join requests needed)
  if (call.capacity === 0) return true;
  // Check accepted requests for this call
  return loadAcceptedRequestsForCall(call.id).some((r) => r.requesterEntryNumber === normalized);
}

export async function updateJoinRequest(requestId: string, status: RequestStatus): Promise<JoinRequest | null> {
  const requests = loadAllRequests();
  const index = requests.findIndex((r) => r.id === requestId);
  if (index === -1) return null;

  const request = requests[index];
  // Guard: if request is already accepted or ignored, return null (prevent double handling)
  if (request.status !== "pending") return null;

  const call = loadCallById(request.callId);
  if (!call) return null;

  const now = new Date().toISOString();

  // If accepting, check capacity
  // Note: capacity === 0 means study-notes (unlimited/participants don't need requests)
  if (status === "accepted") {
    if (call.capacity > 0 && call.acceptedCount >= call.capacity) return null;

    // Atomically increment accepted count
    const calls = loadAllCalls();
    const callIndex = calls.findIndex((c) => c.id === request.callId);
    if (callIndex !== -1) {
      const updatedStatus: CallStatus = calls[callIndex].capacity > 0 && calls[callIndex].acceptedCount + 1 >= calls[callIndex].capacity ? "full" : "active";
      const updatedCall: Call = {
        ...calls[callIndex],
        acceptedCount: calls[callIndex].acceptedCount + 1,
        // Full check only applies when capacity > 0
        status: updatedStatus,
        updatedAt: now,
      };
      calls[callIndex] = updatedCall;
      saveAllCalls(calls);
      // Sync call to Firestore
      syncCallToFirestore(updatedCall);
    }
  }

  requests[index] = { ...request, status, updatedAt: now };
  saveAllRequests(requests);

  // Sync request to Firestore
  syncRequestToFirestore(requests[index]);

  // Remove the join request notification now that it has been handled
  deleteNotificationByRequestId(requestId);

  // Notify the requester
  const session = getSessionSafe();
  if (session) {
    if (status === "accepted") {
      addCallNotification({
        type: "request-accepted",
        recipientEntryNumber: request.requesterEntryNumber,
        actorEntryNumber: call.authorEntryNumber,
        actorName: call.authorName,
        actorAvatarUrl: call.authorAvatarUrl,
        callId: call.id,
        callTitle: call.title,
        createdAt: now,
        read: false,
      });

      // Open a chat between creator and accepted participant using the canonical
      // storage.ts function. This uses the deterministic pair chatId so a given
      // Call+participant pair yields exactly ONE conversation — no duplicates.
      // The initial "accepted" message goes through appendChatMessage which:
      //   - writes to the correct per-user key (sparks_messages_v1_<ENTRY>)
      //   - calls syncChatToFirestore for both the chat doc and the message
      //   - emits a realtime event for cross-tab/browser sync
      void openOrCreateDirectChat({
        currentUserEntry: call.authorEntryNumber,
        currentUserName: call.authorName,
        targetEntry: request.requesterEntryNumber,
        targetName: request.requesterName,
        initialMessage: `Hey! You've been accepted to join "${call.title}". Let's coordinate!`,
        // System message - bypass rate limit
        bypassRateLimit: true,
      }).catch((err) => {
        console.error("[Connect] Failed to open accepted chat:", err);
      });
    } else if (status === "ignored") {
      addCallNotification({
        type: "request-ignored",
        recipientEntryNumber: request.requesterEntryNumber,
        actorEntryNumber: call.authorEntryNumber,
        actorName: call.authorName,
        callId: call.id,
        callTitle: call.title,
        createdAt: now,
        read: false,
      });
    }
  }

  return requests[index];
}

export function cancelJoinRequest(requestId: string, requesterEntryNumber: string): boolean {
  const requests = loadAllRequests();
  const index = requests.findIndex((r) => r.id === requestId && r.requesterEntryNumber === requesterEntryNumber);
  if (index === -1) return false;

  requests[index] = { ...requests[index], status: "cancelled", updatedAt: new Date().toISOString() };
  saveAllRequests(requests);

  // Sync to Firestore for cross-device visibility
  syncRequestToFirestore(requests[index]);

  return true;
}

/* ---------------------------------------------------------------------------
 * Notifications for Sparks Connect
 * Uses the main notification system from storage.ts
 * ------------------------------------------------------------------------- */

export function addCallNotification(params: {
  type: "join-request" | "request-accepted" | "request-ignored" | "call-expired";
  recipientEntryNumber: string;
  actorEntryNumber: string;
  actorName: string;
  actorAvatarUrl?: string;
  callId: string;
  callTitle: string;
  requestId?: string; // For join-request: the JoinRequest ID to act on
  createdAt: string;
  read: boolean;
}): void {
  addNotification({
    type: params.type,
    recipientEntryNumber: params.recipientEntryNumber,
    actorEntryNumber: params.actorEntryNumber,
    actorName: params.actorName,
    actorAvatarUrl: params.actorAvatarUrl,
    callId: params.callId,
    callTitle: params.callTitle,
    requestId: params.requestId,
    createdAt: params.createdAt,
    read: params.read,
  });
}

export { loadNotifications as loadConnectNotifications } from "./storage";
export { markNotificationAsRead as markConnectNotificationAsRead } from "./storage";
export { markAllNotificationsAsRead as markAllConnectNotificationsAsRead } from "./storage";
export { openOrCreateDirectChat } from "./storage";

/* ---------------------------------------------------------------------------
 * Expiry Processing
 * ------------------------------------------------------------------------- */

export function processExpiredCalls(): { expired: Call[]; halfwayNotified: Call[] } {
  const calls = loadAllCalls();
  const now = new Date();
  const nowISO = now.toISOString();
  const expired: Call[] = [];
  const halfwayNotified: Call[] = [];

  for (const call of calls) {
    if (call.status !== "active") continue;

    // Check if fully expired
    if (isExpired(call.expiresAt)) {
      const updatedCall = { ...call, status: "expired" as CallStatus, updatedAt: nowISO };
      const callIndex = calls.findIndex((c) => c.id === call.id);
      if (callIndex !== -1) {
        calls[callIndex] = updatedCall;
      }
      expired.push(updatedCall);

      // Cancel all pending requests
      const requests = loadAllRequests();
      const updatedRequests = requests.map((r) =>
        r.callId === call.id && r.status === "pending" ? { ...r, status: "cancelled" as RequestStatus, updatedAt: nowISO } : r
      );
      saveAllRequests(updatedRequests);

      // Sync cancelled requests to Firestore
      for (const r of updatedRequests.filter(r => r.callId === call.id && r.status === "cancelled")) {
        void syncRequestToFirestore(r);
      }

      // Notify creator
      addCallNotification({
        type: "call-expired",
        recipientEntryNumber: call.authorEntryNumber,
        actorEntryNumber: "system",
        actorName: "Sparks Connect",
        callId: call.id,
        callTitle: call.title,
        createdAt: nowISO,
        read: false,
      });
    } else if (!call.halfwayNotified) {
      // Check halfway point
      const createdAt = new Date(call.createdAt);
      const expiresAt = new Date(call.expiresAt);
      const halfwayTime = createdAt.getTime() + (expiresAt.getTime() - createdAt.getTime()) / 2;

      if (now.getTime() >= halfwayTime) {
        // Check if call has any requests
        const hasRequests = loadAllRequests().some((r) => r.callId === call.id && r.status !== "cancelled");

        if (!hasRequests) {
          // Auto-expire due to no requests
          const updatedCall = { ...call, status: "expired" as CallStatus, updatedAt: nowISO, halfwayNotified: true };
          const callIndex = calls.findIndex((c) => c.id === call.id);
          if (callIndex !== -1) {
            calls[callIndex] = updatedCall;
          }
          expired.push(updatedCall);

          // Notify creator
          addCallNotification({
            type: "call-expired",
            recipientEntryNumber: call.authorEntryNumber,
            actorEntryNumber: "system",
            actorName: "Sparks Connect",
            callId: call.id,
            callTitle: call.title,
            createdAt: nowISO,
            read: false,
          });
        } else {
          // Just mark as halfway notified
          const updatedCall = { ...call, halfwayNotified: true, updatedAt: nowISO };
          const callIndex = calls.findIndex((c) => c.id === call.id);
          if (callIndex !== -1) {
            calls[callIndex] = updatedCall;
          }
          halfwayNotified.push(updatedCall);
        }
      }
    }
  }

  if (expired.length > 0 || halfwayNotified.length > 0) {
    saveAllCalls(calls);
    // Sync all modified calls to Firestore
    for (const c of [...expired, ...halfwayNotified]) {
      void syncCallToFirestore(c);
    }
  }

  return { expired, halfwayNotified };
}

/* ---------------------------------------------------------------------------
 * Capacity & Seat Management
 * ------------------------------------------------------------------------- */

export function getSeatsFilled(call: Call): { filled: number; total: number; percentage: number } {
  return {
    filled: call.acceptedCount,
    total: call.capacity,
    percentage: call.capacity > 0 ? (call.acceptedCount / call.capacity) * 100 : 0,
  };
}

export function isCallFull(call: Call): boolean {
  return call.acceptedCount >= call.capacity;
}

export function canAcceptMore(call: Call): boolean {
  return call.acceptedCount < call.capacity && call.status === "active";
}

/* ---------------------------------------------------------------------------
 * Search & Filter
 * ------------------------------------------------------------------------- */

export function searchCalls(query: string, filters?: {
  category?: CallCategory;
  location?: string;
  visibilityScope?: VisibilityScope;
  currentUserEntry?: string;
}): Call[] {
  let calls = loadActiveCalls();

  // Text search
  if (query.trim()) {
    const lower = query.toLowerCase().trim();
    calls = calls.filter(
      (c) =>
        c.title.toLowerCase().includes(lower) ||
        c.description?.toLowerCase().includes(lower) ||
        c.additionalDetails?.toLowerCase().includes(lower) ||
        c.destination?.toLowerCase().includes(lower) ||
        c.purpose?.toLowerCase().includes(lower) ||
        c.eventName?.toLowerCase().includes(lower) ||
        c.taskDescription?.toLowerCase().includes(lower) ||
        c.resourceRequired?.toLowerCase().includes(lower)
    );
  }

  // Category filter
  if (filters?.category) {
    calls = calls.filter((c) => c.category === filters.category);
  }

  // Location filter
  if (filters?.location) {
    const lower = filters.location.toLowerCase();
    calls = calls.filter(
      (c) =>
        c.location?.presetName?.toLowerCase().includes(lower) ||
        c.location?.customName?.toLowerCase().includes(lower)
    );
  }

  // Visibility filter for study notes
  if (filters?.visibilityScope && filters.currentUserEntry) {
    const userProfile = getPublicProfile(filters.currentUserEntry);
    calls = calls.filter((c) => {
      if (c.category !== "study-notes") return true;
      const scope = c.visibilityScope || "any-degree";
      if (scope === "any-degree") return true;
      if (scope === "any-year") return true; // All years can see
      if (scope === "my-year") {
        // Would need user's year - for now allow all
        return true;
      }
      return true;
    });
  }

  return calls;
}

/* ---------------------------------------------------------------------------
 * Validation Helpers
 * ------------------------------------------------------------------------- */

export function validateCallInput(call: Partial<Call>, category: CallCategory): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!call.title?.trim()) errors.push("Title is required");
  if (call.title && call.title.length > 80) errors.push("Title must be 80 characters or less");
  // Capacity is only required for calls that need participants
  // Study-notes category is for resource sharing, no capacity needed
  if (category !== "study-notes") {
    if (!call.capacity || call.capacity < 1) errors.push("Capacity must be at least 1");
    if (call.capacity && call.capacity > 100) errors.push("Capacity cannot exceed 100");
  }
  if (!call.expiresAt) errors.push("Expiry duration is required");

  const durationHours = call.expiresAt ? Math.ceil((new Date(call.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60)) : 0;
  if (durationHours > 72) errors.push("Maximum expiry duration is 3 days (72 hours)");

  // Category-specific validation
  switch (category) {
    case "trips":
      if (!call.destination?.trim()) errors.push("Destination is required");
      if (!call.dateTime) errors.push("Date & Time is required");
      break;
    case "meetups":
      if (!call.purpose?.trim()) errors.push("Purpose of meetup is required");
      if (!call.location) errors.push("Location is required");
      if (!call.dateTime) errors.push("Date & Time is required");
      break;
    case "event-preparation":
      if (!call.eventName?.trim()) errors.push("Event name is required");
      if (!call.helpNeeded?.trim()) errors.push("Help needed description is required");
      if (!call.location) errors.push("Location is required");
      if (!call.dateTime) errors.push("Date & Time is required");
      break;
    case "party-invites":
      if (!call.purpose?.trim()) errors.push("Purpose / type of gathering is required");
      if (!call.location) errors.push("Location is required");
      if (!call.dateTime) errors.push("Date & Time is required");
      break;
    case "temporary-recruitment":
      if (!call.taskDescription?.trim()) errors.push("Task description is required");
      if (!call.dateTime) errors.push("Date & Time is required");
      if (!call.compensation?.trim()) errors.push("Compensation/return is required");
      break;
    case "study-notes":
      if (!call.resourceRequired?.trim()) errors.push("Resource required is required");
      if (!call.visibilityScope) errors.push("Visibility scope is required");
      break;
  }

  // Location validation
  if (call.location?.presetId) {
    const preset = PRESET_LOCATIONS.find((p) => p.id === call.location?.presetId);
    if (preset?.hasRoomNumber && call.location?.roomNumber) {
      if (!validateRoomNumber(call.location.roomNumber, preset.roomMaxLength || 10)) {
        errors.push(`Room number must be ${preset.roomMaxLength || 10} characters max and alphanumeric`);
      }
    }
    if (preset?.id === "sab") {
      if (!call.location?.extraFields?.sabBlock) errors.push("SAB Block is required");
      if (!call.location?.extraFields?.sabFloor) errors.push("SAB Floor number is required");
    }
    if (["beas-hostel", "chenab-hostel", "sutlej-hostel"].includes(preset?.id || "")) {
      if (!call.location?.extraFields?.hostelWing) errors.push("Hostel wing (East/West) is required");
    }
  }

  return { valid: errors.length === 0, errors };
}

// Re-export PRESET_LOCATIONS for validation
import { PRESET_LOCATIONS, validateRoomNumber } from "./connect";
export { PRESET_LOCATIONS, validateRoomNumber };