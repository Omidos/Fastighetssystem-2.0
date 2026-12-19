import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import type { BackupBundle } from '../src/types/index.ts';

function makePbkdf2Cred(password: string) {
  const saltBytes = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(password, saltBytes, 310000, 32, 'sha256');
  return {
    salt: saltBytes.toString('base64'),
    hash: derived.toString('base64'),
  };
}

function emptyTestBundle(users: BackupBundle['data']['users']): BackupBundle {
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    app: 'Fastighetssystem',
    counts: {},
    data: {
      properties: [],
      projects: [],
      tasks: [],
      documents: [],
      meetings: [],
      templates: [],
      workorders: [],
      installations: [],
      passageInventory: [],
      equipment: [],
      boundaries: [],
      keys: [],
      occupancies: [],
      suppliers: [],
      propertyOwners: [],
      propertyManagers: [],
      checklistTemplates: [],
      purchases: [],
      budgets: [],
      plannedActions: [],
      propDocs: [],
      attachments: [],
      users,
      todos: [],
      news: [],
      absences: [],
      notifications: [],
      propertyLogs: [],
      outcome: {},
      moduleConfig: { modules: {}, labels: {}, guides: [] },
    },
  };
}

describe('Login database connection & first-run auth', () => {
  const prevAdminPw = process.env.ADMIN_PASSWORD;
  let originalSnapshot: BackupBundle;

  beforeEach(() => {
    delete process.env.ADMIN_PASSWORD;
    originalSnapshot = fastighetStorage.exportBackup(true);
  });

  afterEach(() => {
    if (prevAdminPw === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = prevAdminPw;
    }
    fastighetStorage.restoreBackup(originalSnapshot, ['all'], false);
  });

  it('connects a database bundle with an existing PBKDF2 admin password and authenticates it', () => {
    const cred = makePbkdf2Cred('OldAdminPass2026!');
    const bundle = emptyTestBundle([
      {
        id: 'usr-admin',
        name: 'Admin',
        username: 'admin',
        initials: 'AD',
        title: 'Systemadministratör',
        email: 'admin@example.invalid',
        role: 'admin',
        dashboard: 'coordinator',
        active: true,
        passwordSalt: cred.salt,
        passwordHash: cred.hash,
        hasCredential: true,
        mustChangePassword: false,
        createdAt: '2025-01-10T08:00:00Z',
      },
    ]);

    const res = fastighetStorage.connectDatabaseBundle(bundle);
    expect('connected' in res && res.connected).toBe(true);
    expect(fastighetStorage.getAuthStatus().expressInitialized).toBe(true);

    const authOk = fastighetStorage.authenticateUser('admin', 'OldAdminPass2026!');
    expect('user' in authOk).toBe(true);

    const authBad = fastighetStorage.authenticateUser('admin', 'WrongPassword123!');
    expect('error' in authBad).toBe(true);
  });

  it('flags bundles without admin credentials as needing a new admin password', () => {
    const bundle = emptyTestBundle([
      {
        id: 'usr-admin',
        name: 'Admin',
        username: 'admin',
        initials: 'AD',
        title: 'Systemadministratör',
        email: 'admin@example.invalid',
        role: 'admin',
        dashboard: 'coordinator',
        active: true,
        createdAt: '2025-01-10T08:00:00Z',
      },
    ]);

    const res = fastighetStorage.connectDatabaseBundle(bundle);
    expect('error' in res).toBe(true);
    expect('needsAdminPassword' in res && res.needsAdminPassword).toBe(true);
  });

  it('honors ADMIN_PASSWORD env override strictly over stored hashes', () => {
    const cred = makePbkdf2Cred('StoredAdminPass!');
    fastighetStorage.connectDatabaseBundle(
      emptyTestBundle([
        {
          id: 'usr-admin',
          name: 'Admin',
          username: 'admin',
          initials: 'AD',
          title: 'Systemadministratör',
          email: 'admin@example.invalid',
          role: 'admin',
          dashboard: 'coordinator',
          active: true,
          passwordSalt: cred.salt,
          passwordHash: cred.hash,
          hasCredential: true,
          mustChangePassword: false,
          createdAt: '2025-01-10T08:00:00Z',
        },
      ])
    );

    process.env.ADMIN_PASSWORD = 'EnvOverridePass2026!';
    expect(fastighetStorage.getAuthStatus().envAdminConfigured).toBe(true);

    const envAuth = fastighetStorage.authenticateUser('admin', 'EnvOverridePass2026!');
    expect('user' in envAuth).toBe(true);

    const storedAuth = fastighetStorage.authenticateUser('admin', 'StoredAdminPass!');
    expect('error' in storedAuth).toBe(true);
  });

  it('rejects malformed 200 login responses without a valid user instead of returning undefined user', async () => {
    const { api } = await import('../src/services/api.ts');
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response('<html><body>Unexpected HTML</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch;

      await expect(api.loginExpress('admin', 'SomePassword123!')).rejects.toThrow(
        /Ogiltigt inloggningssvar/i
      );

      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      const session = await api.getCurrentSession();
      expect(session.authenticated).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
