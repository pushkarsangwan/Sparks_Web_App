import { UserRole } from '../types/index';
import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Role resolution and permission gates.
 *
 * This module is deliberately dependency-light: it reads the session and
 * account records straight out of localStorage instead of importing
 * `auth.ts`, because `auth.ts` imports `storage.ts` and `storage.ts` needs
 * these helpers. Going auth.ts -> storage.ts -> auth.ts would be a cycle.
 * (storage.ts already reads the session key the same way for this reason.)
 *
 * Three tiers: 'operator' > 'admin' > 'user'.
 *
 * Operator access is bootstrapped from a hard-coded allow-list so the first
 * operator can exist before anyone has the power to grant it. After that,
 * roles live in Firestore at users/<entry>.role and are authoritative across
 * devices.
 */

const SESSION_KEY = 'sparks_session';
const ACCOUNTS_KEY = 'sparks_accounts';
const BLOCKED_ENTRIES_KEY = 'sparks_blocked_entries_v1';

export const BOOTSTRAP_OPERATOR_ENTRIES = ['2026MEB1637', '2026ABC0001'] as const;

/** Entry numbers that always resolve to operator, whatever Firestore says. */
export function isBootstrapOperator(entryNumber: string): boolean {
  const normalized = normalizeEntry(entryNumber);
  if (!normalized) return false;
  return (BOOTSTRAP_OPERATOR_ENTRIES as readonly string[]).includes(normalized);
}

/**
 * Resolve a role from a raw stored value, applying the bootstrap allow-list.
 * Never lets an unrecognised stored value grant powers.
 */
export function resolveRole(entryNumber: string, storedRole?: string | null): UserRole {
  if (isBootstrapOperator(entryNumber)) return 'operator';
  if (storedRole === 'operator') return 'operator';
  if (storedRole === 'admin') return 'admin';
  return 'user';
}

export function normalizeRole(role?: string | null): UserRole {
  if (role === 'operator') return 'operator';
  if (role === 'admin') return 'admin';
  return 'user';
}

export function normalizeEntry(entry: string): string {
  return (entry || '').trim().toUpperCase();
}

/* ---------------------------------------------------------------------------
 * localStorage reads
 * ------------------------------------------------------------------------- */

function readAccounts(): Record<string, { role?: UserRole; banned?: boolean }> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAccounts(accounts: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore quota errors
  }
}

function readSessionEntry(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { entryNumber?: string; role?: UserRole };
    return parsed.entryNumber || null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------------------
 * Access control ("remove access") — device-level blocklist.
 *
 * Bans are stored on the user document (users/<entry>.banned) so they follow
 * the account across devices. This blocklist is the local, instant layer that
 * also covers accounts registered on this browser.
 * ------------------------------------------------------------------------- */

export function getBlockedEntries(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BLOCKED_ENTRIES_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function isEntryBlocked(entryNumber: string): boolean {
  const normalized = normalizeEntry(entryNumber);
  if (!normalized) return false;
  // Operators can never be locked out by the local list.
  if (isBootstrapOperator(normalized)) return false;
  return getBlockedEntries().includes(normalized);
}

/**
 * Block or unblock an account on this device, and mirror the ban flag to
 * Firestore so it follows the account to other devices. If the affected
 * account is the one signed in here, its session is dropped immediately.
 */
export function setEntryBlocked(entryNumber: string, blocked: boolean): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizeEntry(entryNumber);
  if (!normalized || isBootstrapOperator(normalized)) return;

  const list = getBlockedEntries().filter((e) => normalizeEntry(e) !== normalized);
  if (blocked) list.push(normalized);
  try {
    localStorage.setItem(BLOCKED_ENTRIES_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }

  const accounts = readAccounts();
  if (accounts[normalized]) {
    accounts[normalized] = { ...accounts[normalized], banned: blocked };
    writeAccounts(accounts);
  }

  void setDoc(doc(db, 'users', normalized), { banned: blocked }, { merge: true }).catch(() => {});

  if (blocked && normalizeEntry(readSessionEntry() || '') === normalized) {
    localStorage.removeItem(SESSION_KEY);
  }

  window.dispatchEvent(new Event('sparks:user-updated'));
}

/* ---------------------------------------------------------------------------
 * Role queries — used by every permission gate in the app.
 * ------------------------------------------------------------------------- */

/** Role of the signed-in user, cross-checked against the account store. */
export function getCurrentUserRole(): UserRole {
  const entry = readSessionEntry();
  if (!entry) return 'user';
  const stored = readAccounts()[normalizeEntry(entry)]?.role;
  return resolveRole(entry, stored);
}

/**
 * Role of an arbitrary entry number.
 *
 * Resolution order: bootstrap allow-list (instant, works even for accounts
 * never seen on this device) → locally cached account → profile cache written
 * by `subscribeUserRealtime`. So a promote/demote made on another device
 * reaches this browser as soon as that user's document listener has fired.
 */
export function getUserRoleFor(entryNumber: string): UserRole {
  const normalized = normalizeEntry(entryNumber);
  if (!normalized) return 'user';
  if (isBootstrapOperator(normalized)) return 'operator';

  const account = readAccounts()[normalized];
  const resolvedAccount = resolveRole(normalized, account?.role);
  if (resolvedAccount !== 'user') return resolvedAccount;

  try {
    const raw = localStorage.getItem('sparksp_profile_cache_v1');
    if (raw) {
      const cached = JSON.parse(raw) as Record<string, { role?: UserRole }>;
      const resolvedCache = resolveRole(normalized, cached[normalized]?.role);
      if (resolvedCache !== 'user') return resolvedCache;
    }
  } catch {
    // Ignore malformed cache
  }

  return resolvedAccount;
}

/** True when the given account holds operator rights. */
export function isOperator(entryNumber: string): boolean {
  return getUserRoleFor(entryNumber) === 'operator';
}

/** True when the given account holds admin-or-operator rights. */
export function isModerator(entryNumber: string): boolean {
  const role = getUserRoleFor(entryNumber);
  return role === 'operator' || role === 'admin';
}

/** True when the current user is the operator. */
export function currentUserIsOperator(): boolean {
  return getCurrentUserRole() === 'operator';
}

/** True when the current user is an admin or the operator. */
export function currentUserIsModerator(): boolean {
  const role = getCurrentUserRole();
  return role === 'operator' || role === 'admin';
}

/**
 * True when the given account holds operator rights — drives the light-yellow
 * "Developer" styling on their posts.
 */
export function isOperatorAuthor(entryNumber: string): boolean {
  return isOperator(entryNumber);
}

/* ---------------------------------------------------------------------------
 * Permission decisions
 * ------------------------------------------------------------------------- */

/**
 * Can `actorRole` edit a post owned by `ownerEntry`?
 * Operators and admins can edit anything; users only their own.
 */
export function canEditAnyPost(
  actorRole: UserRole,
  ownerEntry: string,
  actorEntry: string
): boolean {
  if (actorRole === 'operator' || actorRole === 'admin') return true;
  return normalizeEntry(ownerEntry) === normalizeEntry(actorEntry);
}

/**
 * Can `actorRole` delete a post owned by `ownerEntry`?
 * Operators delete anything freely. Admins may delete only their own posts —
 * deleting someone else's needs operator approval, signalled by
 * `needsApproval: true` so the caller raises a deletion request instead.
 */
export function canDeleteAnyPost(
  actorRole: UserRole,
  ownerEntry: string,
  actorEntry: string
): { allowed: boolean; needsApproval: boolean } {
  if (actorRole === 'operator') return { allowed: true, needsApproval: false };
  const isOwner = normalizeEntry(ownerEntry) === normalizeEntry(actorEntry);
  if (isOwner) return { allowed: true, needsApproval: false };
  if (actorRole === 'admin') return { allowed: false, needsApproval: true };
  return { allowed: false, needsApproval: false };
}

/** Was this post edited by a moderator rather than written by its author? */
export function isModeratorEdit(
  editedBy: string | undefined,
  ownerEntry: string
): boolean {
  if (!editedBy) return false;
  return normalizeEntry(editedBy) !== normalizeEntry(ownerEntry);
}
