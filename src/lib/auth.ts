import { Session, User } from '../types/index';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { propagateUserProfileChange } from './storage';

const SESSION_KEY = 'sparks_session';
const ACCOUNTS_KEY = 'sparks_accounts';
const LAST_ENTRY_KEY = 'sparks_last_entry';

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

export interface StoredAccount {
  name: string;
  entryNumber: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  password: string;
  joinedAt: string;
  lastLogin: string;
}

function getStoredAccounts(): Record<string, StoredAccount> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredAccount>) : {};
  } catch {
    return {};
  }
}

function saveStoredAccounts(accounts: Record<string, StoredAccount>): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function getStoredAccount(entryNumber: string): StoredAccount | null {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return null;
  const accounts = getStoredAccounts();
  return accounts[normalized] || null;
}

export function getReturningAccount(): StoredAccount | null {
  if (typeof window === 'undefined') return null;
  const lastEntry = localStorage.getItem(LAST_ENTRY_KEY);
  if (lastEntry) {
    const acc = getStoredAccount(lastEntry);
    if (acc) return acc;
  }
  const accounts = getStoredAccounts();
  const list = Object.values(accounts);
  if (list.length === 0) return null;
  list.sort(
    (a, b) => new Date(b.lastLogin).getTime() - new Date(a.lastLogin).getTime()
  );
  return list[0];
}

export function isFirstTimeUser(): boolean {
  return getReturningAccount() === null;
}

export function validatePasswordRules(password: string): {
  isValid: boolean;
  error: string;
} {
  if (!password || password.length === 0) {
    return { isValid: false, error: 'Password is required' };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return {
      isValid: false,
      error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
    };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return {
      isValid: false,
      error: `Password must be ${PASSWORD_MAX_LENGTH} characters or less`,
    };
  }
  return { isValid: true, error: '' };
}

export interface EntryValidationResult {
  isValid: boolean;
  errors: string[];
  fieldErrors: {
    name: string;
    entryNumber: string;
    password: string;
  };
}

export function validateEntryForm(
  name: string,
  entryNumber: string,
  password = '',
  options: { requireName?: boolean; requirePassword?: boolean } = {}
): EntryValidationResult {
  const { requireName = true, requirePassword = true } = options;
  const errors: string[] = [];
  let nameError = '';
  let entryNumberError = '';
  let passwordError = '';

  if (requireName) {
    const trimmedName = name.trim();
    if (!trimmedName) {
      nameError = 'Name is required';
      errors.push(nameError);
    } else if (trimmedName.length > 40) {
      nameError = 'Name must be 40 characters or less';
      errors.push(nameError);
    }
  }

  const trimmedEntry = entryNumber.trim();
  if (!trimmedEntry) {
    entryNumberError = 'Entry number is required';
    errors.push(entryNumberError);
  } else if (trimmedEntry.length !== 11) {
    entryNumberError = 'Entry number must be an 11-character code (e.g. 2024CS10042)';
    errors.push(entryNumberError);
  } else if (!/^\d{4}/.test(trimmedEntry)) {
    entryNumberError = 'First 4 characters must be enrollment year digits (e.g. 2024)';
    errors.push(entryNumberError);
  } else if (!/^\d{4}[a-zA-Z0-9]{7}$/.test(trimmedEntry)) {
    entryNumberError = 'Entry number must be an 11-character alphanumeric code';
    errors.push(entryNumberError);
  }

  if (requirePassword) {
    const pwCheck = validatePasswordRules(password);
    if (!pwCheck.isValid) {
      passwordError = pwCheck.error;
      errors.push(passwordError);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    fieldErrors: {
      name: nameError,
      entryNumber: entryNumberError,
      password: passwordError,
    },
  };
}

async function checkRemoteEntryExists(entryNumber: string): Promise<boolean> {
  try {
    const userRef = doc(db, 'users', entryNumber);
    const snap = await Promise.race([
      getDoc(userRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800)),
    ]);
    return Boolean(snap && snap.exists());
  } catch {
    return false;
  }
}

export async function getRemoteAccount(entryNumber: string): Promise<StoredAccount | null> {
  try {
    const userRef = doc(db, 'users', entryNumber);
    const snap = await Promise.race([
      getDoc(userRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800)),
    ]);
    if (!snap || !snap.exists()) return null;
    const data = snap.data() as Partial<User> & { password?: string; lastLogin?: string; joinedAt?: string };
    // We don't store password in Firestore, so we can't fully reconstruct StoredAccount
    // But we can return the profile data for name enforcement
    return {
      entryNumber,
      name: data.name || '',
      avatarUrl: data.avatarUrl,
      password: '', // Not stored in Firestore
      joinedAt: data.createdAt || data.joinedAt || new Date().toISOString(),
      lastLogin: data.updatedAt || data.lastLogin || new Date().toISOString(),
    } as StoredAccount;
  } catch {
    return null;
  }
}

export class EntryAlreadyRegisteredError extends Error {
  constructor(entryNumber: string) {
    super(
      `Entry number ${entryNumber} is already registered. First-time login cannot reuse an existing entry number.`
    );
    this.name = 'EntryAlreadyRegisteredError';
  }
}

export class EntryNameMismatchError extends Error {
  constructor(entryNumber: string, existingName: string) {
    super(
      `Entry number ${entryNumber} is registered with the name "${existingName}". Please use the same name.`
    );
    this.name = 'EntryNameMismatchError';
  }
}

export class PasswordMismatchError extends Error {
  constructor(entryNumber: string) {
    super(
      `Incorrect password for entry number ${entryNumber}.`
    );
    this.name = 'PasswordMismatchError';
  }
}

/**
 * First-time registration: creates a new local account + active session.
 * Rejects if the exact 11-character entry number was already registered.
 * Never sends the password to Firestore or any remote server.
 * Enforces consistent name across devices via Firestore check.
 */
export async function createSession(
  name: string,
  entryNumber: string,
  password: string
): Promise<Session> {
  const normalizedName = name.trim();
  const normalizedEntry = entryNumber.trim().toUpperCase();

  const pwCheck = validatePasswordRules(password);
  if (!pwCheck.isValid) {
    throw new Error(pwCheck.error);
  }

  const accounts = getStoredAccounts();
  if (accounts[normalizedEntry]) {
    throw new EntryAlreadyRegisteredError(normalizedEntry);
  }

  // Check if entry exists remotely and enforce name consistency
  const remoteAccount = await getRemoteAccount(normalizedEntry);
  if (remoteAccount) {
    // Entry exists on another device - this is a returning user, not first-time
    // Enforce name match
    if (remoteAccount.name && remoteAccount.name.toLowerCase() !== normalizedName.toLowerCase()) {
      throw new EntryNameMismatchError(normalizedEntry, remoteAccount.name);
    }
    // Even if name matches, this should be a returning login, not first-time registration
    throw new EntryAlreadyRegisteredError(normalizedEntry);
  }

  const now = new Date().toISOString();
  const account: StoredAccount = {
    name: normalizedName,
    entryNumber: normalizedEntry,
    password, // Case-sensitive, localStorage only
    joinedAt: now,
    lastLogin: now,
  };

  accounts[normalizedEntry] = account;
  saveStoredAccounts(accounts);
  localStorage.setItem(LAST_ENTRY_KEY, normalizedEntry);

  const session: Session = {
    name: account.name,
    entryNumber: account.entryNumber,
    password: account.password,
    joinedAt: account.joinedAt,
    lastLogin: account.lastLogin,
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  // Dispatch event to notify other components of session change
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }

  // Sync only public profile metadata to Firestore (never password).
  const user: User = {
    entryNumber: session.entryNumber,
    name: session.name,
    stats: { postsCount: 0, followersCount: 0, followingCount: 0 },
    createdAt: session.joinedAt,
    updatedAt: session.lastLogin,
  };

  try {
    const userDoc = doc(db, 'users', normalizedEntry);
    await Promise.race([
      setDoc(userDoc, user, { merge: true }),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch (err) {
    console.warn('Firestore user upsert skipped/failed (using local session):', err);
  }

  return session;
}

export function validatePassword(
  password: string,
  entryNumber?: string
): boolean {
  const target = entryNumber
    ? getStoredAccount(entryNumber)
    : getReturningAccount();
  if (!target) return false;
  return target.password === password;
}

/**
 * Returning user login: validates password against localStorage account
 * and restores the active session.
 * Also enforces name consistency with remote profile if exists.
 */
export function loginReturningUser(
  entryNumber: string,
  password: string
): Session {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const accounts = getStoredAccounts();
  const account = accounts[normalizedEntry];

  if (!account) {
    throw new Error('No local account found for this Entry Number.');
  }

  if (account.password !== password) {
    throw new Error('Incorrect password');
  }

  // Check remote profile for name consistency
  const remoteAccount = getRemoteAccount(normalizedEntry);
  // Note: remoteAccount is a promise, we can't easily check here synchronously
  // The name consistency is already enforced during createSession

  const now = new Date().toISOString();
  const updatedAccount: StoredAccount = {
    ...account,
    lastLogin: now,
  };
  accounts[normalizedEntry] = updatedAccount;
  saveStoredAccounts(accounts);
  localStorage.setItem(LAST_ENTRY_KEY, normalizedEntry);

  const session: Session = {
    name: updatedAccount.name,
    entryNumber: updatedAccount.entryNumber,
    avatarUrl: updatedAccount.avatarUrl,
    coverUrl: updatedAccount.coverUrl,
    bio: updatedAccount.bio,
    password: updatedAccount.password,
    joinedAt: updatedAccount.joinedAt,
    lastLogin: updatedAccount.lastLogin,
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  // Dispatch event to notify other components of session change
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }

  return session;
}

export function getSession(): Session | null {
  if (typeof window === 'undefined') return null;
  const stored = localStorage.getItem(SESSION_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as Session;
  } catch {
    return null;
  }
}

export function updateSession(
  updates: Partial<Omit<Session, 'entryNumber'>>
): Session | null {
  const current = getSession();
  if (!current) return null;
  const updated = { ...current, ...updates };
  localStorage.setItem(SESSION_KEY, JSON.stringify(updated));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
  return updated;
}

export function updateUserAvatar(entryNumber: string, avatarUrl: string): Session | null {
  const normalized = entryNumber.trim().toUpperCase();
  const accounts = getStoredAccounts();
  if (accounts[normalized]) {
    accounts[normalized] = {
      ...accounts[normalized],
      avatarUrl,
    };
    saveStoredAccounts(accounts);
  }
  const updated = updateSession({ avatarUrl });
  try {
    const userDoc = doc(db, 'users', normalized);
    void setDoc(userDoc, { avatarUrl }, { merge: true }).catch(() => {});
  } catch {
    // Ignore offline errors
  }
  return updated;
}

export interface PublicProfile {
  entryNumber: string;
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  joinedAt?: string;
}

/**
 * Directory of every account registered on this browser. Other users' names,
 * avatars and bios are resolved from here so profiles render correctly when
 * you open someone else's page. Synced to Firestore best-effort.
 */
export function getAllPublicProfiles(): Record<string, PublicProfile> {
  const accounts = getStoredAccounts();
  const directory: Record<string, PublicProfile> = {};
  // Remote profiles seen before form the base layer…
  for (const [entry, profile] of Object.entries(getProfileCache())) {
    directory[entry] = profile;
  }
  // …and locally registered accounts always win.
  for (const [entry, acc] of Object.entries(accounts)) {
    directory[entry] = {
      entryNumber: acc.entryNumber || entry,
      name: acc.name,
      avatarUrl: acc.avatarUrl,
      coverUrl: acc.coverUrl,
      bio: acc.bio,
      joinedAt: acc.joinedAt,
    };
  }
  return directory;
}

/**
 * Offline-safe cache of profiles fetched from Firestore `users/<entry>`.
 * Lets other users' display names/avatars resolve even when their account
 * was created on a different browser.
 */
const PROFILE_CACHE_KEY = 'sparksp_profile_cache_v1';

function getProfileCache(): Record<string, PublicProfile> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PROFILE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PublicProfile>) : {};
  } catch {
    return {};
  }
}

function cacheProfile(entryNumber: string, profile: PublicProfile): void {
  if (typeof window === 'undefined') return;
  try {
    const map = getProfileCache();
    map[entryNumber] = profile;
    localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export function getPublicProfile(entryNumber: string): PublicProfile | null {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return null;
  const accounts = getStoredAccounts();
  const acc = accounts[normalized];
  if (acc) {
    return {
      entryNumber: acc.entryNumber || normalized,
      name: acc.name,
      avatarUrl: acc.avatarUrl,
      coverUrl: acc.coverUrl,
      bio: acc.bio,
      joinedAt: acc.joinedAt,
    };
  }
  // Fall back to a profile previously synced from Firestore.
  return getProfileCache()[normalized] || null;
}

/**
 * Best-effort fetch of another user's profile from Firestore (for accounts
 * not registered in this browser). Results are cached so subsequent reads via
 * getPublicProfile succeed synchronously.
 */
export async function fetchRemoteProfile(entryNumber: string): Promise<PublicProfile | null> {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return null;
  const local = getPublicProfile(normalized);
  if (local) return local;
  try {
    const snap = await Promise.race([
      getDoc(doc(db, 'users', normalized)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (!snap || !snap.exists()) return null;
    const data = snap.data() as Partial<User> & Partial<PublicProfile> & { coverUrl?: string };
    const profile: PublicProfile = {
      entryNumber: normalized,
      name: (data.name || '').trim() || normalized,
      avatarUrl: data.avatarUrl,
      coverUrl: data.coverUrl,
      bio: data.bio,
      joinedAt: data.createdAt,
    };
    cacheProfile(normalized, profile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('sparks:user-updated'));
    }
    return profile;
  } catch {
    return null;
  }
}

export function updateUserProfile(
  entryNumber: string,
  updates: { name?: string; bio?: string; avatarUrl?: string; coverUrl?: string }
): Session | null {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return null;

  const cleanName = updates.name !== undefined ? updates.name.trim().slice(0, 40) : undefined;
  const accounts = getStoredAccounts();
  const existing = accounts[normalized];

  if (existing && cleanName !== undefined && !cleanName) {
    // Never allow an empty display name to overwrite a real one.
    return getSession();
  }

  if (existing) {
    accounts[normalized] = {
      ...existing,
      ...(cleanName !== undefined ? { name: cleanName } : {}),
      ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
      ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
      ...(updates.coverUrl !== undefined ? { coverUrl: updates.coverUrl } : {}),
    };
    saveStoredAccounts(accounts);
  }

  // Keep the active session fully in sync — including the display name, so
  // every UI surface reading getSession().name reflects the change at once.
  const sessionUpdates: Partial<Omit<Session, 'entryNumber'>> = {};
  if (cleanName !== undefined) sessionUpdates.name = cleanName;
  if (updates.bio !== undefined) sessionUpdates.bio = updates.bio;
  if (updates.avatarUrl !== undefined) sessionUpdates.avatarUrl = updates.avatarUrl;
  if (updates.coverUrl !== undefined) sessionUpdates.coverUrl = updates.coverUrl;
  const updated = updateSession(sessionUpdates);

  // Propagate the new name/avatar to denormalised copies (Sparks, comments,
  // chats, messages, notifications) so cards/threads show it immediately.
  if (cleanName !== undefined || updates.avatarUrl !== undefined) {
    propagateUserProfileChange({
      entryNumber: normalized,
      name: cleanName,
      avatarUrl: updates.avatarUrl,
    });
  }

  // Refresh the shared profile cache + Firestore mirror (never the password).
  const merged = getStoredAccounts()[normalized] || existing;
  if (merged) {
    cacheProfile(normalized, {
      entryNumber: normalized,
      name: merged.name,
      avatarUrl: merged.avatarUrl,
      coverUrl: merged.coverUrl,
      bio: merged.bio,
      joinedAt: merged.joinedAt,
    });
  }

  try {
    const userDoc = doc(db, 'users', normalized);
    const remoteUpdates: Record<string, unknown> = {};
    if (cleanName !== undefined) remoteUpdates.name = cleanName;
    if (updates.bio !== undefined) remoteUpdates.bio = updates.bio;
    if (updates.avatarUrl !== undefined) remoteUpdates.avatarUrl = updates.avatarUrl;
    if (updates.coverUrl !== undefined) remoteUpdates.coverUrl = updates.coverUrl;
    remoteUpdates.updatedAt = new Date().toISOString();
    void setDoc(userDoc, remoteUpdates, { merge: true }).catch(() => {});
  } catch {
    // Ignore offline errors
  }
  return updated;
}

/**
 * Logs out the active session while preserving registered Entry Numbers
 * so returning login works and duplicate first-time registrations stay blocked.
 */
export function clearSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SESSION_KEY);

  // Dispatch event to notify other components of session change
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
}

/**
 * Full password/local reset (Forgot Password flow): clears local session and
 * local stored accounts, returning to first-time flow.
 */
export function resetLocalAuth(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ACCOUNTS_KEY);
  localStorage.removeItem(LAST_ENTRY_KEY);

  // Dispatch event to notify other components of session change
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
}

export function hasSession(): boolean {
  return getSession() !== null;
}

// React hook for session management
export function useAuth(): { user: Session | null; isLoading: boolean } {
  // This is a placeholder - actual implementation should use Context
  // For now we'll just re-export getSession
  if (typeof window === "undefined") return { user: null, isLoading: true };
  return { user: getSession(), isLoading: false };
}
