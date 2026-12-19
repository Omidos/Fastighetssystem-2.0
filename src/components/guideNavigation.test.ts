import { describe, expect, it } from 'vitest';
import { canAccessView, getSidebarItems } from './Navbar.tsx';
import type { AppUser, ModuleConfig } from '../types/index.ts';
const admin = { id: 'test-admin', role: 'admin', active: true } as AppUser;
const roles = (guides: boolean, presentation: boolean): ModuleConfig => ({ modules: { guides, presentation }, labels: {}, guides: [] });
const relevant = (config: ModuleConfig) => getSidebarItems(admin, config, 'main').map((item) => item.id).filter((id) => id === 'guides' || id === 'presentation');
describe('lathundar i sidomenyn', () => {
  it('uses one entry when both sections are enabled, keeping the presentation route', () => {
    expect(relevant(roles(true, true))).toEqual(['guides']);
    expect(canAccessView(admin, 'presentation', roles(true, true))).toBe(true);
  });
  it('preserves the enabled section when the other is disabled', () => {
    expect(relevant(roles(false, true))).toEqual(['presentation']);
    expect(relevant(roles(true, false))).toEqual(['guides']);
    expect(canAccessView(admin, 'presentation', roles(true, false))).toBe(false);
  });
  it('shows neither section when both are disabled', () => {
    expect(relevant(roles(false, false))).toEqual([]);
  });
});
