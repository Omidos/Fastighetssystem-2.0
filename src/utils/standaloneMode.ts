import { AppUser, BackupBundle } from '../types/index.ts';
import {
  hashPasswordPbkdf2,
  parseAnyDatabaseJson,
  verifyPasswordPbkdf2,
} from './vault.ts';

declare global {
  interface Window {
    __OMNI_STANDALONE__?: boolean;
    __FASTIGHET_DEMO__?: boolean;
    __EMBEDDED_DB__?: unknown;
  }
}

export const STANDALONE_OPEN_USER_ID = 'usr-standalone-open';

/**
 * Returns true when running as a standalone single-HTML file (file://)
 * or when built with the standalone flag (__OMNI_STANDALONE__).
 */
/** True i den publika demo-sidan: påhittade data, inget sparas, ingen server. */
export function isDemoRuntime(): boolean {
  return typeof window !== 'undefined' && window.__FASTIGHET_DEMO__ === true;
}

export function isStandaloneHtmlRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.__OMNI_STANDALONE__ === true) return true;
  try {
    return window.location.protocol === 'file:' || window.location.protocol === 'content:';
  } catch {
    return false;
  }
}

/**
 * Reads optional start data injected at build time into window.__EMBEDDED_DB__.
 */
export function readEmbeddedDb(): BackupBundle | null {
  if (typeof window === 'undefined') return null;
  const raw = window.__EMBEDDED_DB__;
  if (!raw) return null;
  try {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (!text || !text.trim()) return null;
    const parsed = parseAnyDatabaseJson(text);
    return parsed.bundle;
  } catch {
    return null;
  }
}

/**
 * Open standalone user: restricted strictly to Fastigheter & Verksamheter.
 * All other modules (Översikt, Ärenden, Projekt, Ekonomi, Rapporter, Inställningar)
 * remain hidden until the user logs in as Admin.
 */
export function createStandaloneOpenUser(): AppUser {
  return {
    id: STANDALONE_OPEN_USER_ID,
    name: 'Fastigheter & Verksamheter',
    username: 'fastigheter',
    initials: 'FV',
    title: 'Öppet läge · Fastigheter & Verksamheter',
    email: 'fastigheter@example.invalid',
    role: 'viewer',
    dashboard: 'manager',
    active: true,
    createdAt: new Date(0).toISOString(),
    perms: {
      dashboard: 'none',
      news: 'none',
      properties: 'edit',
      passage: 'none',
      map: 'read',
      workorders: 'none',
      orders: 'none',
      projects: 'none',
      annual: 'none',
      economy: 'none',
      m365: 'none',
      importExport: 'none',
      users: 'none',
    },
  };
}

// Pure-JS fallback hash (FNV-1a iterated) ONLY if WebCrypto subtle is unavailable
// in a restricted file:// browser context. Chrome/Edge provide crypto.subtle on file://.
function fallbackDigest(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let round = 0; round < 2048; round++) {
    const s = `${round}:${input}:${h1}:${h2}`;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + round) & 0xff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
  }
  return `fb2:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function randomSaltHex(): string {
  const arr = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashStandalonePassword(
  password: string
): Promise<{ salt: string; hash: string }> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      return await hashPasswordPbkdf2(password);
    } catch {
      // fall through to JS fallback
    }
  }
  const salt = randomSaltHex();
  return { salt, hash: fallbackDigest(`${salt}:${password}`) };
}

export async function verifyStandalonePassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  if (expectedHash.startsWith('fb2:')) {
    return fallbackDigest(`${salt}:${password}`) === expectedHash;
  }
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return verifyPasswordPbkdf2(password, salt, expectedHash);
  }
  return false;
}

// Förkrypterade (salt + PBKDF2-SHA256, 310 000 iterationer) standardkonton för fristående/offline-läge.
// Inga lösenord i klartext i källkoden.
export const STANDALONE_DEFAULT_USERS: ReadonlyArray<{
  user: AppUser;
  salt: string;
  hash: string;
}> = [];

export async function authenticateStandaloneDefaultUser(
  username: string,
  password: string
): Promise<AppUser | null> {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean || !password) return null;
  const entry = STANDALONE_DEFAULT_USERS.find((e) => e.user.username === clean);
  if (!entry) return null;
  const ok = await verifyStandalonePassword(password, entry.salt, entry.hash);
  return ok ? { ...entry.user } : null;
}

