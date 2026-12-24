import { Session, User } from '../types/index';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where, getDocs, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { getStorageInstance } from './firebase';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { propagateUserProfileChange, stripUndefined } from './storage';

const SESSION_KEY = 'sparks_session';
const ACCOUNTS_KEY = 'sparks_accounts';
const LAST_ENTRY_KEY = 'sparks_last_entry';

/* ---------------------------------------------------------------------------
 * Roles — re-exported from ./roles so every module has one source of truth.
 * See roles.ts for the bootstrap allow-list and why it lives separately.
 * ------------------------------------------------------------------------- */

export {
  BOOTSTRAP_OPERATOR_ENTRIES,
  isBootstrapOperator,
  resolveRole,
  normalizeRole,
  getBlockedEntries,
  isEntryBlocked,
  setEntryBlocked,
  getCurrentUserRole,
  getUserRoleFor,
  isOperator,
  isModerator,
  currentUserIsOperator,
  isOperatorAuthor,
  canEditAnyPost,
  canDeleteAnyPost,
  isModeratorEdit,
} from './roles';

import type { UserRole } from '../types/index';
import {
  resolveRole,
  isBootstrapOperator,
  getBlockedEntries,
  setEntryBlocked,
  isEntryBlocked,
  getUserRoleFor,
  isModerator,
} from './roles';

/* ---------------------------------------------------------------------------
 * Operator management actions (role *mutations* stay here because they need
 * the session/account helpers; pure role *queries* live in ./roles)
 * ------------------------------------------------------------------------- */

/**
 * Promote or demote someone. Only operators should call this (UI gates it and
 * the Firestore rules are permissive, so keep the guard here as the app-layer
 * check). Bootstrap operators can never be demoted.
 */
export async function setUserRole(
  targetEntryNumber: string,
  role: UserRole,
  actorEntryNumber: string
): Promise<{ ok: boolean; error?: string }> {
  const target = targetEntryNumber.trim().toUpperCase();
  const actor = actorEntryNumber.trim().toUpperCase();
  if (!target) return { ok: false, error: 'No account selected.' };
  if (resolveRole(actor, getSession()?.role) !== 'operator') {
    return { ok: false, error: 'Only operators can change roles.' };
  }
  if (isBootstrapOperator(target) && role !== 'operator') {
    return { ok: false, error: 'Bootstrap operator accounts cannot be demoted.' };
  }

  try {
    await setDoc(doc(db, 'users', target), { role, updatedAt: new Date().toISOString() }, { merge: true });
  } catch (err) {
    console.warn('[Roles] Firestore role update failed:', err);
  }

  const accounts = getStoredAccounts();
  if (accounts[target]) {
    accounts[target] = { ...accounts[target], role };
    saveStoredAccounts(accounts);
  }
  const session = getSession();
  if (session && session.entryNumber.toUpperCase() === target) {
    updateSession({ role });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
  return { ok: true };
}

/* True when the current user is an admin or an operator (alias for convenience). */
export const currentUserIsModerator = isModerator;

/** Ban or unban an account. Operator-only. */
export async function setUserBanned(
  targetEntryNumber: string,
  banned: boolean,
  actorEntryNumber: string
): Promise<{ ok: boolean; error?: string }> {
  const target = targetEntryNumber.trim().toUpperCase();
  const actor = actorEntryNumber.trim().toUpperCase();
  if (resolveRole(actor, getSession()?.role) !== 'operator') {
    return { ok: false, error: 'Only operators can ban accounts.' };
  }
  if (isBootstrapOperator(target)) {
    return { ok: false, error: 'Operator accounts cannot be banned.' };
  }
  setEntryBlocked(target, banned);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
  return { ok: true };
}

/**
 * Permanently delete an account. Operator-only. Bootstrap operators are
 * protected so the app can never lose both operators at once.
 */
export async function deleteUserAccount(
  targetEntryNumber: string,
  actorEntryNumber: string
): Promise<{ ok: boolean; error?: string }> {
  const target = targetEntryNumber.trim().toUpperCase();
  const actor = actorEntryNumber.trim().toUpperCase();
  if (resolveRole(actor, getSession()?.role) !== 'operator') {
    return { ok: false, error: 'Only operators can delete accounts.' };
  }
  if (isBootstrapOperator(target)) {
    return { ok: false, error: 'Operator accounts cannot be deleted.' };
  }
  if (target === actor) {
    return { ok: false, error: 'You cannot delete your own account from the console.' };
  }

  try {
    const { deleteDoc: fsDeleteDoc, collection: fsCollection, getDocs: fsGetDocs, query: fsQuery, where: fsWhere, writeBatch } = await import('firebase/firestore');
    // Remove the user doc.
    await fsDeleteDoc(doc(db, 'users', target));
    // Remove their sparks, comments and notifications.
    const collections: Array<[string, string]> = [
      ['posts', 'authorEntryNumber'],
      ['comments', 'authorEntryNumber'],
      ['notifications', 'recipientEntryNumber'],
    ];
    for (const [name, field] of collections) {
      const snap = await fsGetDocs(fsQuery(fsCollection(db, name), fsWhere(field, '==', target)));
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.error('[Roles] Account deletion failed:', err);
    return { ok: false, error: 'Could not delete the account. Please try again.' };
  }

  const accounts = getStoredAccounts();
  if (accounts[target]) {
    delete accounts[target];
    saveStoredAccounts(accounts);
  }
  setEntryBlocked(target, false);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sparks:user-updated'));
  }
  return { ok: true };
}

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
  role?: UserRole; // Cached role (bootstrap + Firestore)
  /** Account suspended by an operator — login is blocked. */
  banned?: boolean;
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
  role?: UserRole;
  banned?: boolean;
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
          banned?: boolean;
        };
        return {
          name: data.name || '',
          passwordHash: data.passwordHash,
          avatarUrl: data.avatarUrl,
          coverUrl: data.coverUrl,
          bio: data.bio,
          // Bootstrap allow-list wins even for accounts created before it landed.
          role: resolveRole(normalizedEntry, data.role),
          banned: Boolean(data.banned),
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

  // Bootstrap allow-list grants operator rights the moment those entry numbers
  // register for the first time. Everyone else starts as a plain user.
  const role = resolveRole(normalizedEntry, null);

  const account: StoredAccount = {
    name: normalizedName,
    entryNumber: normalizedEntry,
    password, // Case-sensitive, localStorage only
    passwordHash, // For cloud verification
    role,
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
    role,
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
    role,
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
  let remoteData: Awaited<ReturnType<typeof getRemoteUserData>> = null;

  // If no local account, check Firestore for cloud verification
  if (!account) {
    remoteData = await getRemoteUserData(normalizedEntry);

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
      role: remoteData.role,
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

  // Always consult the cloud copy so roles, bans and profile edits granted on
  // another device are picked up here. Falls back to local cache when offline.
  if (!isCloudLogin && account) {
    remoteData = await getRemoteUserData(normalizedEntry);
    if (remoteData) {
      if (remoteData.name && remoteData.name.toLowerCase() !== account.name.toLowerCase()) {
        account = { ...account, name: remoteData.name };
      }
      if (remoteData.role && remoteData.role !== account.role) {
        account = { ...account, role: remoteData.role };
      }
      if (remoteData.avatarUrl !== undefined) account = { ...account, avatarUrl: remoteData.avatarUrl };
      if (remoteData.coverUrl !== undefined) account = { ...account, coverUrl: remoteData.coverUrl };
      if (remoteData.bio !== undefined) account = { ...account, bio: remoteData.bio };
    }
  }

  // An operator can suspend access — blocked before any session is written.
  const banned = Boolean(remoteData?.banned ?? account!.banned) || isEntryBlocked(normalizedEntry);
  if (banned) {
    throw new Error(
      'This account has been suspended by an operator. You no longer have access to Sparks.'
    );
  }

  const now = new Date().toISOString();
  const role = resolveRole(normalizedEntry, account!.role);
  const updatedAccount: StoredAccount = {
    ...account!,
    role,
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
    role,
    joinedAt: updatedAccount.joinedAt,
    lastLogin: updatedAccount.lastLogin,
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  // Make sure the cloud mirror carries the resolved role (e.g. the hard-coded
  // operator entries whose docs predate this feature).
  if (role !== 'user') {
    void setDoc(doc(db, 'users', normalizedEntry), { role }, { merge: true }).catch(() => {});
  }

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
  role?: UserRole;
  banned?: boolean;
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
      role: resolveRole(entry, acc.role),
      joinedAt: acc.joinedAt,
    };
  }
  return directory;
}

/**
 * Fetch all users from Firestore for operator management.
 * Returns a Record keyed by entry number with user data including role and banned status.
 * This ensures operators see ALL registered users, not just local ones.
 */
export async function getAllUsersFromFirestore(): Promise<Record<string, PublicProfile & { banned?: boolean }>> {
  if (typeof window === 'undefined') return {};

  const directory: Record<string, PublicProfile & { banned?: boolean }> = {};

  try {
    const usersQuery = query(collection(db, 'users'));
    const snap = await getDocs(usersQuery);

    snap.forEach((docSnap) => {
      const data = docSnap.data() as User & { banned?: boolean };
      const entry = docSnap.id;
      directory[entry] = {
        entryNumber: entry,
        name: (data.name || '').trim() || entry,
        avatarUrl: data.avatarUrl,
        coverUrl: data.coverUrl,
        bio: data.bio,
        role: resolveRole(entry, data.role),
        joinedAt: data.createdAt,
        banned: data.banned || false,
      };
    });
  } catch (err) {
    console.warn('getAllUsersFromFirestore failed:', err);
  }

  // Merge with local accounts (local wins for display name, but keep Firestore role/banned)
  const accounts = getStoredAccounts();
  for (const [entry, acc] of Object.entries(accounts)) {
    if (directory[entry]) {
      directory[entry] = {
        ...directory[entry],
        name: acc.name,
        avatarUrl: acc.avatarUrl || directory[entry].avatarUrl,
        coverUrl: acc.coverUrl || directory[entry].coverUrl,
        bio: acc.bio || directory[entry].bio,
        joinedAt: acc.joinedAt || directory[entry].joinedAt,
      };
    } else {
      directory[entry] = {
        entryNumber: acc.entryNumber || entry,
        name: acc.name,
        avatarUrl: acc.avatarUrl,
        coverUrl: acc.coverUrl,
        bio: acc.bio,
        role: resolveRole(entry, acc.role),
        joinedAt: acc.joinedAt,
        banned: false,
      };
    }
  }

  // Also merge with profile cache for any additional data
  const cache = getProfileCache();
  for (const [entry, prof] of Object.entries(cache)) {
    if (!directory[entry]) {
      directory[entry] = {
        ...prof,
        banned: false,
      };
    }
  }

  // Always ensure bootstrap operators are present in the list
  const bootstrapOps = ['2026MEB1637', '2026ABC0001'];
  for (const opEntry of bootstrapOps) {
    if (!directory[opEntry]) {
      directory[opEntry] = {
        entryNumber: opEntry,
        name: `Operator (${opEntry})`,
        role: 'operator',
        banned: false,
      };
    } else {
      directory[opEntry].role = 'operator';
    }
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
      role: resolveRole(normalized, acc.role),
      joinedAt: acc.joinedAt,
    };
  }
  // Fall back to a profile previously synced from Firestore.
  const cached = getProfileCache()[normalized];
  if (cached) return { ...cached, role: resolveRole(normalized, cached.role) };
  // Accounts registered on another device may still be bootstrap operators.
  if (isBootstrapOperator(normalized)) {
    return { entryNumber: normalized, name: normalized, role: 'operator' };
  }
  return null;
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
      role: resolveRole(normalized, data.role),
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
      role: resolveRole(normalized, merged.role),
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

  // Sync name/avatar to all user's posts in Firestore
  if (cleanName !== undefined || updates.avatarUrl !== undefined) {
    void syncPostsAuthorProfileToFirestore(normalized, {
      name: cleanName,
      avatarUrl: updates.avatarUrl,
    });
  }

  return updated;
}

/**
 * Sync all user's posts (sparks) in Firestore when name/avatar changes.
 * This ensures their posted content displays the updated name/avatar immediately.
 */
async function syncPostsAuthorProfileToFirestore(entryNumber: string, profileUpdates: { name?: string; avatarUrl?: string }): Promise<void> {
  if (!profileUpdates.name && !profileUpdates.avatarUrl) return;

  try {
    const normalized = entryNumber.trim().toUpperCase();
    if (!normalized) return;

    // Query all posts by this author
    const postsQuery = query(collection(db, "posts"), where("authorEntryNumber", "==", normalized));
    const snapshot = await getDocs(postsQuery);

    if (snapshot.empty) return;

    const batch = writeBatch(db);
    const now = new Date().toISOString();

    snapshot.forEach((docSnap) => {
      const docUpdates: Record<string, unknown> = {};

      if (profileUpdates.name) docUpdates.authorName = profileUpdates.name;
      if (profileUpdates.avatarUrl) docUpdates.authorAvatarUrl = profileUpdates.avatarUrl;
      docUpdates.updatedAt = now;

      batch.update(docSnap.ref, docUpdates);
    });

    await batch.commit();
  } catch (err) {
    console.warn("[Auth] Failed to sync posts author profile to Firestore:", err);
  }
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
      role: resolveRole(normalizedEntry, account.role),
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

        const data = snapshot.data() as User & { banned?: boolean };
        const profile: PublicProfile = {
          entryNumber: normalized,
          name: (data.name || "").trim() || normalized,
          avatarUrl: data.avatarUrl,
          coverUrl: data.coverUrl,
          bio: data.bio,
          role: resolveRole(normalized, data.role),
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
            role: profile.role,
          };
          saveStoredAccounts(accounts);
        }

        // Keep the active session's role in sync so a promote/demote made on
        // another device takes effect here without re-logging in.
        const session = getSession();
        if (session && session.entryNumber.toUpperCase() === normalized) {
          const nextRole = profile.role || "user";
          if (session.role !== nextRole) {
            updateSession({ role: nextRole });
          }
          if (data.banned) {
            clearSession();
          }
        }

        // Sync profile changes to all user's posts in Firestore
        // (name/avatar updates need to propagate to posts they authored)
        if ((profile.name !== normalized && profile.name) || profile.avatarUrl) {
          void syncPostsAuthorProfileToFirestore(normalized, {
            name: profile.name,
            avatarUrl: profile.avatarUrl,
          });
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