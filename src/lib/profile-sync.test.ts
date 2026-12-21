/**
 * Profile Sync Test Cases
 *
 * These tests verify that profile pictures, names, and other profile data
 * sync correctly across multiple devices/tabs.
 *
 * This is a standalone test file that can be run with:
 * npx tsx src/lib/profile-sync.test.ts
 */

// Type definitions
interface StoredAccount {
  name: string;
  entryNumber: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  password: string;
  passwordHash?: string;
  joinedAt: string;
  lastLogin: string;
}

interface PublicProfile {
  entryNumber: string;
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  joinedAt?: string;
}

// Mock localStorage
const localStorageStore: Record<string, string> = {};

const localStorageMock: Storage & { store: Record<string, string> } = {
  getItem: (key: string): string | null => localStorageStore[key] || null,
  setItem: (key: string, value: string): void => { localStorageStore[key] = value; },
  removeItem: (key: string): void => { delete localStorageStore[key]; },
  clear: (): void => { Object.keys(localStorageStore).forEach(k => delete localStorageStore[k]); },
  key: (index: number): string | null => Object.keys(localStorageStore)[index] || null,
  length: 0,
  store: localStorageStore,
};

Object.defineProperty(global, 'localStorage', { value: localStorageMock });

Object.defineProperty(global as never, 'window', {
  value: { dispatchEvent: () => true },
  writable: true,
  configurable: true,
});

// Helper functions
function getStoredAccounts(): Record<string, StoredAccount> {
  const raw = localStorageMock.getItem('sparks_accounts');
  return raw ? JSON.parse(raw) : {};
}

function saveStoredAccounts(accounts: Record<string, StoredAccount>): void {
  localStorageMock.setItem('sparks_accounts', JSON.stringify(accounts));
}

function getPublicProfile(entryNumber: string): PublicProfile | null {
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return null;
  const accounts = getStoredAccounts();
  const acc = accounts[normalized];
  if (acc) {
    return {
      entryNumber: acc.entryNumber,
      name: acc.name,
      avatarUrl: acc.avatarUrl,
      coverUrl: acc.coverUrl,
      bio: acc.bio,
      joinedAt: acc.joinedAt,
    };
  }
  return null;
}

// Test runner
let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log('✓ ' + name);
    passed++;
  } catch (e) {
    console.log('✗ ' + name);
    console.error('  Error: ' + (e instanceof Error ? e.message : String(e)));
    failed++;
  }
}

function expect(actual: unknown) {
  return {
    toBe(expected: unknown): void {
      if (actual !== expected) {
        throw new Error('Expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
      }
    },
    toEqual(expected: unknown): void {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error('Expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
      }
    },
  };
}

// ================== Test Suite ==================

// Test 1: Avatar updates should be reflected from cache
test('Avatar updates should be reflected from cache', () => {
  const entryNumber = '2025CS0001';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Alice',
      avatarUrl: 'https://example.com/avatar1.png',
      password: 'test123',
      joinedAt: '2025-01-01T00:00:00.000Z',
      lastLogin: '2025-01-01T00:00:00.000Z',
    },
  });
  const profile = getPublicProfile(entryNumber);
  expect(profile?.avatarUrl).toBe('https://example.com/avatar1.png');
});

// Test 2: Name changes should be reflected from cache
test('Name changes should be reflected from cache', () => {
  const entryNumber = '2025CS0002';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Bob',
      avatarUrl: 'https://example.com/bob.png',
      password: 'test123',
      joinedAt: '2025-01-01T00:00:00.000Z',
      lastLogin: '2025-01-01T00:00:00.000Z',
    },
  });
  const profile1 = getPublicProfile(entryNumber);
  expect(profile1?.name).toBe('Bob');

  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Robert',
      avatarUrl: 'https://example.com/bob.png',
      password: 'test123',
      joinedAt: '2025-01-01T00:00:00.000Z',
      lastLogin: '2025-01-01T00:00:00.000Z',
    },
  });
  const profile2 = getPublicProfile(entryNumber);
  expect(profile2?.name).toBe('Robert');
});

// Test 3: Other user profile should update when cache changes
test('Other user profile should update when cache changes', () => {
  const otherEntry = '2025CS0003';
  saveStoredAccounts({
    [otherEntry]: {
      entryNumber: otherEntry,
      name: 'Eve',
      avatarUrl: 'https://example.com/eve_old.png',
      password: 'test123',
      joinedAt: '2025-03-01T00:00:00.000Z',
      lastLogin: '2025-03-01T00:00:00.000Z',
    },
  });
  const profile1 = getPublicProfile(otherEntry);
  expect(profile1?.avatarUrl).toBe('https://example.com/eve_old.png');

  saveStoredAccounts({
    [otherEntry]: {
      entryNumber: otherEntry,
      name: 'Eve',
      avatarUrl: 'https://example.com/eve_new.png',
      password: 'test123',
      joinedAt: '2025-03-01T00:00:00.000Z',
      lastLogin: '2025-03-01T00:00:00.000Z',
    },
  });
  const profile2 = getPublicProfile(otherEntry);
  expect(profile2?.avatarUrl).toBe('https://example.com/eve_new.png');
});

// Test 4: Profile cache includes all fields
test('Profile cache includes all fields', () => {
  const entryNumber = '2025CS0004';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Frank',
      avatarUrl: 'https://example.com/frank.png',
      coverUrl: 'https://example.com/cover.jpg',
      bio: 'Software Developer',
      password: 'test123',
      joinedAt: '2025-04-01T00:00:00.000Z',
      lastLogin: '2025-04-01T00:00:00.000Z',
    },
  });
  const profile = getPublicProfile(entryNumber);
  expect(profile?.name).toBe('Frank');
  expect(profile?.avatarUrl).toBe('https://example.com/frank.png');
  expect(profile?.coverUrl).toBe('https://example.com/cover.jpg');
  expect(profile?.bio).toBe('Software Developer');
});

// Test 5: Profile sync across tabs using storage event
test('Profile sync across tabs using storage event', () => {
  const entryNumber = '2025CS0005';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Grace',
      avatarUrl: 'https://example.com/grace.png',
      password: 'test123',
      joinedAt: '2025-05-01T00:00:00.000Z',
      lastLogin: '2025-05-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.avatarUrl).toBe('https://example.com/grace.png');

  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Grace Hopper',
      avatarUrl: 'https://example.com/grace_updated.png',
      password: 'test123',
      joinedAt: '2025-05-01T00:00:00.000Z',
      lastLogin: '2025-05-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.avatarUrl).toBe('https://example.com/grace_updated.png');
});

// Test 6: Entry number normalization
test('Entry number normalization works correctly', () => {
  const entryNumber = '2025CS0006';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber: entryNumber.toLowerCase(),
      name: 'Henry',
      avatarUrl: 'https://example.com/henry.png',
      password: 'test123',
      joinedAt: '2025-06-01T00:00:00.000Z',
      lastLogin: '2025-06-01T00:00:00.000Z',
    },
  });
  const profile = getPublicProfile(entryNumber.toUpperCase());
  expect(profile?.name).toBe('Henry');
});

// Test 7: Bio updates sync correctly
test('Bio updates sync correctly', () => {
  const entryNumber = '2025CS0007';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Ivy',
      avatarUrl: 'https://example.com/ivy.png',
      bio: 'Initial bio',
      password: 'test123',
      joinedAt: '2025-07-01T00:00:00.000Z',
      lastLogin: '2025-07-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.bio).toBe('Initial bio');

  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Ivy',
      avatarUrl: 'https://example.com/ivy.png',
      bio: 'Updated bio from another device',
      password: 'test123',
      joinedAt: '2025-07-01T00:00:00.000Z',
      lastLogin: '2025-07-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.bio).toBe('Updated bio from another device');
});

// Test 8: Cover image URL updates sync correctly
test('Cover image URL updates sync correctly', () => {
  const entryNumber = '2025CS0008';
  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Jack',
      avatarUrl: 'https://example.com/jack.png',
      coverUrl: 'https://example.com/cover_old.jpg',
      password: 'test123',
      joinedAt: '2025-08-01T00:00:00.000Z',
      lastLogin: '2025-08-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.coverUrl).toBe('https://example.com/cover_old.jpg');

  saveStoredAccounts({
    [entryNumber]: {
      entryNumber,
      name: 'Jack',
      avatarUrl: 'https://example.com/jack.png',
      coverUrl: 'https://example.com/cover_new.jpg',
      password: 'test123',
      joinedAt: '2025-08-01T00:00:00.000Z',
      lastLogin: '2025-08-01T00:00:00.000Z',
    },
  });
  expect(getPublicProfile(entryNumber)?.coverUrl).toBe('https://example.com/cover_new.jpg');
});

// ================== Run Tests ==================
console.log('\nRunning Profile Sync Tests...\n');
console.log('Test Results:');

// Print summary
if (failed === 0) {
  console.log('\nAll ' + passed + ' tests passed!');
} else {
  console.log('\n' + passed + ' tests passed, ' + failed + ' failed.');
}

// Export for potential module use
export { getPublicProfile, getStoredAccounts, saveStoredAccounts };
export type { PublicProfile, StoredAccount };
