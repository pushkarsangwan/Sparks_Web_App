import { Session, User } from '../types/index';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { getStorageInstance } from './firebase';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { propagateUserProfileChange } from './storage';

const SESSION_KEY = 'sparks_session';
const ACCOUNTS_KEY = 'sparks_accounts';
const LAST_ENTRY_KEY = 'sparks_last_entry';

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

// Official department codes (2 characters each)
export const VALID_DEPARTMENT_CODES = [
  'CS', 'AI', 'ME', 'CH', 'CE', 'ES', 'EP', 'DA', 'EE', 'IC', 'MM', 'BM', 'CY', 'HS', 'MA', 'PH', 'MC'
] as const;

export type DepartmentCode = typeof VALID_DEPARTMENT_CODES[number];

// Valid program letters
export const VALID_PROGRAM_LETTERS = ['B', 'M', 'S', 'Z'] as const;
export type ProgramLetter = typeof VALID_PROGRAM_LETTERS[number];

export interface StoredAccount {
  name: string;
  entryNumber: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  password: string; // Local storage only - never sent to Firestore
  passwordHash?: string; // For cloud verification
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

/**
 * Validates an entry number against the strict institutional format:
 * - Digits 1-4: Entry year (e.g., 2025) - 4 digits
 * - Digits 5-6: Department code (CS, AI, ME, CH, CE, ES, EP, DA, EE, IC, MM, BM, CY, HS, MA, PH, MC) - 2 letters
 * - Digit 7: Program letter (B=B.Tech, M=M.Tech, S=M.Sc/B.Sc, Z=Ph.D) - 1 letter
 * - Digits 8-11: Roll number - 4 digits
 * Total: 11 characters
 * Format: ^\d{4}(CS|AI|ME|CH|CE|ES|EP|DA|EE|IC|MM|BM|CY|HS|MA|PH|MC)[BMSZ]\d{4}$
 */
export function validateEntryNumberStrict(entryNumber: string): { isValid: boolean; error: string } {
  const trimmed = entryNumber.trim().toUpperCase();

  if (!trimmed) {
    return { isValid: false, error: 'Entry number is required' };
  }

  if (trimmed.length !== 11) {
    return { isValid: false, error: 'Entry number must be exactly 11 characters' };
  }

  // Check year (first 4 digits)
  const yearPart = trimmed.substring(0, 4);
  if (!/^\d{4}$/.test(yearPart)) {
    return { isValid: false, error: 'First 4 digits must be a valid enrollment year (e.g., 2025)' };
  }
  const year = parseInt(yearPart, 10);
  const currentYear = new Date().getFullYear();
  if (year < 2000 || year > currentYear + 1) {
    return { isValid: false, error: `Enrollment year must be between 2000 and ${currentYear + 1}` };
  }

  // Check department code (chars 5-6)
  const deptPart = trimmed.substring(4, 6);
  if (!VALID_DEPARTMENT_CODES.includes(deptPart as DepartmentCode)) {
    return {
      isValid: false,
      error: 'Characters 5-6 must be a valid department code (CS, AI, ME, CH, CE, ES, EP, DA, EE, IC, MM, BM, CY, HS, MA, PH, MC)'
    };
  }

  // Check program letter (char 7)
  const programPart = trimmed.substring(6, 7);
  if (!VALID_PROGRAM_LETTERS.includes(programPart as ProgramLetter)) {
    return {
      isValid: false,
      error: 'Character 7 must be a valid program code (B=B.Tech, M=M.Tech, S=M.Sc/B.Sc, Z=Ph.D)'
    };
  }

  // Check roll number (chars 8-11)
  const rollPart = trimmed.substring(7, 11);
  if (!/^\d{4}$/.test(rollPart)) {
    return { isValid: false, error: 'Last 4 digits must be your roll number (0000-9999)' };
  }

  return { isValid: true, error: '' };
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
  } else {
    const entryValidation = validateEntryNumberStrict(trimmedEntry);
    if (!entryValidation.isValid) {
      entryNumberError = entryValidation.error;
      errors.push(entryNumberError);
    }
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

/**
 * Hashes a password using Web Crypto API (SHA-256)
 * Used for cloud verification - never stores plain password in Firestore
 */
export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verifies a password against its hash
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const computedHash = await hashPassword(password);
  return computedHash === hash;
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
 * Cloud check with retry logic and 5s timeout using Promise.race + AbortController
 * Returns the remote user data if exists, null otherwise
 */
export async function getRemoteUserData(entryNumber: string): Promise<{
  name: string;
  passwordHash?: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  joinedAt?: string;
  lastLogin?: string;
} | null> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  if (!normalizedEntry || normalizedEntry.length !== 11) {
    return null;
  }

  const maxRetries = 2;
  const baseTimeout = 5000; // 5 seconds

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), baseTimeout);

    try {
      const userRef = doc(db, 'users', normalizedEntry);
      const snap = await Promise.race([
        getDoc(userRef),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(new Error('timeout'));
          });
        }),
      ]);

      clearTimeout(timeoutId);

      if (snap && snap.exists()) {
        const data = snap.data() as Partial<User> & {
          passwordHash?: string;
          lastLogin?: string;
          joinedAt?: string;
          createdAt?: string;
          updatedAt?: string;
        };
        return {
          name: data.name || '',
          passwordHash: data.passwordHash,
          avatarUrl: data.avatarUrl,
          joinedAt: data.createdAt || data.joinedAt || new Date().toISOString(),
          lastLogin: data.updatedAt || data.lastLogin || new Date().toISOString(),
        };
      }
      return null;
    } catch (err) {
      clearTimeout(timeoutId);
      const errorMessage = err instanceof Error ? err.message : String(err);

      // If it's the last attempt or not a timeout, re-throw
      if (attempt === maxRetries || errorMessage !== 'timeout') {
        console.warn(`getRemoteUserData failed for ${normalizedEntry} (attempt ${attempt + 1}/${maxRetries + 1}):`, errorMessage);
        return null;
      }

      // Wait before retry with exponential backoff
      const backoffMs = 500 * Math.pow(2, attempt); // 500ms, 1000ms
      console.log(`Retrying getRemoteUserData for ${normalizedEntry} in ${backoffMs}ms...`);
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }

  return null;
}

/**
 * First-time registration: creates a new local account + active session.
 * Single authoritative cloud check - if doc exists in Firestore, throws EntryAlreadyRegisteredError
 * Creates local session immediately (doesn't wait for Firestore write)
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

  // Check local storage first (fast path)
  const accounts = getStoredAccounts();
  if (accounts[normalizedEntry]) {
    throw new EntryAlreadyRegisteredError(normalizedEntry);
  }

  // SINGLE authoritative cloud check - 3 second timeout
  const remoteData = await getRemoteUserData(normalizedEntry);

  if (remoteData) {
    // Entry exists in Firestore - this is a returning user, not first-time
    // Enforce name match
    if (remoteData.name && remoteData.name.toLowerCase() !== normalizedName.toLowerCase()) {
      throw new EntryNameMismatchError(normalizedEntry, remoteData.name);
    }
    // Even if name matches, this should be a returning login, not first-time registration
    throw new EntryAlreadyRegisteredError(normalizedEntry);
  }

  const now = new Date().toISOString();
  // Hash password for cloud verification (never store plain password in Firestore)
  const passwordHash = await hashPassword(password);

  const account: StoredAccount = {
    name: normalizedName,
    entryNumber: normalizedEntry,
    password, // Case-sensitive, localStorage only
    passwordHash, // For cloud verification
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

  // Sync profile metadata AND password hash to Firestore (never plain password).
  // Fire-and-forget - don't block UI on this.
  const user: User & { passwordHash?: string } = {
    entryNumber: session.entryNumber,
    name: session.name,
    stats: { postsCount: 0, followersCount: 0, followingCount: 0 },
    createdAt: session.joinedAt,
    updatedAt: session.lastLogin,
    passwordHash,
  };

  try {
    const userDoc = doc(db, 'users', normalizedEntry);
    void setDoc(userDoc, user, { merge: true }).catch((err) => {
      console.warn('Firestore user upsert failed (will retry on next login):', err);
    });
  } catch (err) {
    console.warn('Firestore user upsert skipped/failed (using local session):', err);
  }

  return session;
}

export async function validatePassword(
  password: string,
  entryNumber?: string
): Promise<boolean> {
  const target = entryNumber
    ? getStoredAccount(entryNumber)
    : getReturningAccount();
  if (!target) return false;

  // First try local password
  if (target.password === password) return true;

  // If no local password match but has hash, verify against cloud hash
  if (target.passwordHash) {
    return await verifyPassword(password, target.passwordHash);
  }

  return false;
}

/**
 * Returning user login: validates password against localStorage account
 * and restores the active session.
 * If no local account, checks Firestore for password hash (cross-device login).
 * Uses single 3s cloud check.
 */
export async function loginReturningUser(
  entryNumber: string,
  password: string
): Promise<Session> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const accounts = getStoredAccounts();
  let account = accounts[normalizedEntry];
  let isCloudLogin = false;

  // If no local account, check Firestore for cloud verification
  if (!account) {
    const remoteData = await getRemoteUserData(normalizedEntry);

    if (!remoteData || !remoteData.passwordHash) {
      throw new Error('No account found for this Entry Number. Please register as a new user.');
    }

    // Verify password against cloud hash
    const isValid = await verifyPassword(password, remoteData.passwordHash);
    if (!isValid) {
      throw new Error('Incorrect password');
    }

    // Create local account from cloud data
    account = {
      name: remoteData.name || '',
      entryNumber: normalizedEntry,
      password, // Store locally for future fast login
      passwordHash: remoteData.passwordHash,
      avatarUrl: remoteData.avatarUrl,
      coverUrl: remoteData.coverUrl,
      bio: remoteData.bio,
      joinedAt: remoteData.joinedAt || new Date().toISOString(),
      lastLogin: new Date().toISOString(),
    };
    isCloudLogin = true;
  } else {
    // Local account exists - verify password locally
    if (account.password !== password) {
      // Fallback: verify against cloud hash if available
      if (account.passwordHash) {
        const isValid = await verifyPassword(password, account.passwordHash);
        if (!isValid) {
          throw new Error('Incorrect password');
        }
      } else {
        throw new Error('Incorrect password');
      }
    }
  }

  // If local login (not from cloud), check remote profile for name consistency
  if (!isCloudLogin && account) {
    const remoteData = await getRemoteUserData(normalizedEntry);
    if (remoteData && remoteData.name && remoteData.name.toLowerCase() !== account.name.toLowerCase()) {
      // Update local name to match cloud
      account = { ...account, name: remoteData.name };
    }
  }

  const now = new Date().toISOString();
  const updatedAccount: StoredAccount = {
    ...account!,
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
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const snap = await Promise.race([
      getDoc(doc(db, 'users', normalized)),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(new Error('timeout'));
        });
      }),
    ]);

    clearTimeout(timeoutId);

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

  // Propagate the new name/avatar/bio/cover to denormalised copies (Sparks, comments,
  // chats, messages, notifications) so cards/threads show it immediately.
  if (cleanName !== undefined || updates.avatarUrl !== undefined || updates.bio !== undefined || updates.coverUrl !== undefined) {
    propagateUserProfileChange({
      entryNumber: normalized,
      name: cleanName,
      avatarUrl: updates.avatarUrl,
      bio: updates.bio,
      coverUrl: updates.coverUrl,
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

/**
 * Upload an image (avatar or cover) to Firebase Storage and return the download URL.
 * Handles base64 data URLs by converting to Blob first.
 */
export async function uploadProfileImage(
  imageBase64: string,
  entryNumber: string,
  type: 'avatar' | 'cover'
): Promise<string> {
  if (typeof window === 'undefined') return imageBase64;

  try {
    const normalizedEntry = entryNumber.trim().toUpperCase();
    const storage = getStorageInstance();

    // Parse the data URL to get the file type
    const matches = imageBase64.match(/^data:(image\/[a-zA-Z0-9+]+);base64,(.+)$/);
    if (!matches) {
      console.warn('Invalid image data URL format');
      return imageBase64;
    }

    const mimeType = matches[1];
    const base64Data = matches[2];

    // Convert base64 to Blob
    const byteCharacters = atob(base64Data);
    const byteArrays = [];
    const chunkSize = 8192;

    for (let i = 0; i < byteCharacters.length; i += chunkSize) {
      const chunk = byteCharacters.slice(i, i + chunkSize);
      const byteArray = new Uint8Array(chunk.length);
      for (let j = 0; j < chunk.length; j++) {
        byteArray[j] = chunk.charCodeAt(j);
      }
      byteArrays.push(byteArray);
    }

    const blob = new Blob(byteArrays, { type: mimeType });

    // Create storage reference
    const imageRef = ref(storage, `profiles/${normalizedEntry}/${type}/${Date.now()}`);

    // Upload the file with metadata
    const metadata = {
      contentType: mimeType,
    };

    await uploadBytes(imageRef, blob, metadata);

    // Get the download URL
    const downloadURL = await getDownloadURL(imageRef);
    return downloadURL;
  } catch (err) {
    console.warn('Failed to upload profile image:', err);
    return imageBase64; // Return original if upload fails
  }
}

/**
 * Delete an old profile image from Firebase Storage.
 */
export async function deleteProfileImage(url: string): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    const storage = getStorageInstance();
    const imageRef = ref(storage, url);
    await deleteObject(imageRef);
  } catch {
    // Ignore errors (file may not exist)
  }
}

/**
 * Syncs local account to Firestore (cloud backup).
 * Updates the users/<entryNumber> document with profile data and password hash.
 * Uses Promise.race with timeout for offline safety.
 */
export async function syncAccountToCloud(
  entryNumber: string,
  account: StoredAccount
): Promise<boolean> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  if (!normalizedEntry) return false;

  try {
    const userDoc = doc(db, 'users', normalizedEntry);
    const userData = {
      entryNumber: normalizedEntry,
      name: account.name,
      avatarUrl: account.avatarUrl,
      coverUrl: account.coverUrl,
      bio: account.bio,
      passwordHash: account.passwordHash,
      stats: { postsCount: 0, followersCount: 0, followingCount: 0 },
      createdAt: account.joinedAt,
      updatedAt: new Date().toISOString(),
    };

    await Promise.race([
      setDoc(userDoc, userData, { merge: true }),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
    return true;
  } catch (err) {
    console.warn('syncAccountToCloud failed:', err);
    return false;
  }
}

/**
 * Subscribe to real-time user document changes for cross-device sync.
 * When a user updates their profile (name, avatar, cover, bio),
 * this listener updates the local cache and notifies other tabs.
 * Returns an unsubscribe function.
 */
export function subscribeUserRealtime(
  entryNumber: string,
  onUpdate: (profile: PublicProfile) => void
): () => void {
  if (typeof window === "undefined") return () => {};

  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return () => {};

  try {
    const userRef = doc(db, "users", normalized);

    const unsub = onSnapshot(
      userRef,
      (snapshot) => {
        if (!snapshot.exists()) return;

        const data = snapshot.data() as User;
        const profile: PublicProfile = {
          entryNumber: normalized,
          name: (data.name || "").trim() || normalized,
          avatarUrl: data.avatarUrl,
          coverUrl: data.coverUrl,
          bio: data.bio,
          joinedAt: data.createdAt,
        };

        // Update local cache
        cacheProfile(normalized, profile);

        // Update stored accounts for current user
        const accounts = getStoredAccounts();
        if (accounts[normalized]) {
          accounts[normalized] = {
            ...accounts[normalized],
            name: profile.name,
            avatarUrl: profile.avatarUrl,
            coverUrl: profile.coverUrl,
            bio: profile.bio,
          };
          saveStoredAccounts(accounts);
        }

        // Dispatch event for other tabs
        window.dispatchEvent(new Event("sparks:user-updated"));

        // Notify subscriber
        onUpdate(profile);
      },
      (error) => {
        console.warn("[Auth] User profile listener error:", error);
      }
    );

    return unsub;
  } catch (error) {
    console.error("[Auth] Failed to subscribe to user realtime:", error);
    return () => {};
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