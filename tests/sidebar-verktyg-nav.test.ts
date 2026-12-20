import { describe, expect, it } from 'vitest';
import { Nfc, ShieldCheck } from 'lucide-react';
import {
  ADMIN_TOOL_ITEMS,
  canAccessView,
  getSidebarItems,
  getVerktygItems,
} from '../src/components/Navbar.tsx';
import type { AppUser, ModuleConfig } from '../src/types/index.ts';

const defaultConfig: ModuleConfig = {
  modules: {},
  labels: {},
};

const adminUser: AppUser = {
  id: 'usr-admin-test',
  name: 'Test Admin',
  initials: 'TA',
  title: 'Administratör',
  email: 'admin@example.invalid',
  role: 'admin',
  active: true,
  createdAt: '2026-12-15T00:00:00.000Z',
};

const coordinatorUser: AppUser = {
  id: 'usr-coord-test',
  name: 'Test Lokalsamordnare',
  initials: 'TL',
  title: 'Lokalsamordnare',
  email: 'lokalsamordnare@example.invalid',
  role: 'coordinator',
  active: true,
  createdAt: '2026-12-15T00:00:00.000Z',
};

describe('Left Sidebar Verktyg navigation', () => {
  it('exposes Fastighetshjälpen + the 4 operational Verktyg sub-items including Texttvätt (GDPR) and keeps database maintenance under Admin', () => {
    const ids = ADMIN_TOOL_ITEMS.map((item) => item.id);
    const labels = ADMIN_TOOL_ITEMS.map((item) => item.label);
    const gdprItem = ADMIN_TOOL_ITEMS.find((item) => item.id === 'privacyScrub');

    expect(ids).toEqual(['fastighetshjalpen', 'import', 'attachments', 'rco', 'privacyScrub']);
    expect(ids).not.toContain('archive');
    expect(ids).not.toContain('tables');
    expect(ids).not.toContain('database');
    expect(labels).toContain('Fil- & dokumentimport');
    expect(labels).toContain('Bilagor & mappar');
    expect(labels).toContain('RCO-analys');
    expect(labels).toContain('Texttvätt (GDPR)');
    expect(gdprItem?.icon).toBe(ShieldCheck);
  });

  it('removes Texttvätt (GDPR) as a standalone top-level item and nests it under Verktyg', () => {
    const adminMain = getSidebarItems(adminUser, defaultConfig, 'main');
    const coordMain = getSidebarItems(coordinatorUser, defaultConfig, 'main');

    expect(adminMain.some((i) => i.id === 'privacyScrub')).toBe(false);
    expect(coordMain.some((i) => i.id === 'privacyScrub')).toBe(false);
    expect(adminMain.some((i) => i.id === 'jsonGraph' && i.label === 'Verktyg')).toBe(true);
    expect(coordMain.some((i) => i.id === 'jsonGraph' && i.label === 'Verktyg')).toBe(true);
  });

  it('uses concise Passageinventering label in sidebar while keeping route, key icon, and page title intact', () => {
    const adminMain = getSidebarItems(adminUser, defaultConfig, 'main');
    const passageItem = adminMain.find((i) => i.id === 'passageInventory');

    expect(passageItem).toBeDefined();
    expect(passageItem?.label).toBe('Passageinventering');
    expect(passageItem?.pageTitle).toBe('Inventering passage & Larm');
    expect(passageItem?.icon).toBe(Nfc); // tagg, inte nyckel
  });

  it('filters Verktyg sub-items by role and module config while preserving jsonGraph RBAC', () => {
    const adminTools = getVerktygItems(adminUser, defaultConfig).map((i) => i.id);
    const coordTools = getVerktygItems(coordinatorUser, defaultConfig).map((i) => i.id);

    expect(adminTools).toEqual(['fastighetshjalpen', 'import', 'attachments', 'rco', 'privacyScrub']);
    expect(coordTools).toEqual(['privacyScrub']);
    expect(canAccessView(adminUser, 'jsonGraph', defaultConfig)).toBe(true);
    expect(canAccessView(coordinatorUser, 'jsonGraph', defaultConfig)).toBe(false);

    const noGdprConfig: ModuleConfig = { modules: { privacyScrub: false }, labels: {} };
    expect(getSidebarItems(coordinatorUser, noGdprConfig, 'main').some((i) => i.id === 'jsonGraph')).toBe(false);
    expect(getVerktygItems(adminUser, noGdprConfig).map((i) => i.id)).toEqual([
      'fastighetshjalpen',
      'import',
      'attachments',
      'rco',
    ]);
  });
});
