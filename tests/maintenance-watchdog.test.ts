import { describe, expect, it } from 'vitest';
import {
  decidePort,
  evaluateMaintenance,
  maintenanceAllowsRole,
  sanitizeMaintenanceConfig,
  watchdogBackoffMs,
  watchdogShouldGiveUp,
} from '../src/utils/maintenance.ts';
import { backoffMs, probeHealth, shouldGiveUp } from '../scripts/watchdog.mjs';

describe('underhållsläge', () => {
  const now = new Date('2026-12-20T10:00:00Z');

  it('manuellt underhåll spärrar icke-admin men aldrig admin', () => {
    const status = evaluateMaintenance(
      { active: true, message: 'Uppdatering pågår', expectedBackAt: '2026-12-20T11:00:00Z' },
      now
    );
    expect(status.active).toBe(true);
    expect(status.source).toBe('manual');
    expect(status.message).toBe('Uppdatering pågår');
    expect(maintenanceAllowsRole(status, 'admin')).toBe(true);
    expect(maintenanceAllowsRole(status, 'coordinator')).toBe(false);
    expect(maintenanceAllowsRole(status, undefined)).toBe(false);
  });

  it('schemalagt underhåll visas i förväg och aktiveras automatiskt', () => {
    const config = {
      scheduledStartAt: '2026-12-20T12:00:00Z',
      scheduledEndAt: '2026-12-20T13:00:00Z',
      scheduledMessage: 'Planerat underhåll',
    };
    const before = evaluateMaintenance(config, now);
    expect(before.active).toBe(false);
    expect(before.scheduled).toBe(true);
    const during = evaluateMaintenance(config, new Date('2026-12-20T12:30:00Z'));
    expect(during.active).toBe(true);
    expect(during.source).toBe('scheduled');
    expect(during.expectedBackAt).toBe('2026-12-20T13:00:00.000Z');
    const after = evaluateMaintenance(config, new Date('2026-12-20T13:30:00Z'));
    expect(after.active).toBe(false);
    expect(after.scheduled).toBe(false);
  });

  it('saniterar ogiltiga värden', () => {
    expect(sanitizeMaintenanceConfig(null)).toBeUndefined();
    expect(sanitizeMaintenanceConfig({ active: 'ja', expectedBackAt: 'inte ett datum' })).toEqual({
      active: false,
      message: undefined,
      expectedBackAt: undefined,
      scheduledStartAt: undefined,
      scheduledEndAt: undefined,
      scheduledMessage: undefined,
      updatedAt: undefined,
      updatedBy: undefined,
    });
  });
});

describe('watchdog-logik', () => {
  it('backoff växer och takas', () => {
    expect(watchdogBackoffMs(0)).toBe(2000);
    expect(watchdogBackoffMs(1)).toBe(4000);
    expect(watchdogBackoffMs(10)).toBe(60000);
    expect(backoffMs(2)).toBe(8000);
  });

  it('ger upp efter för många omstarter i fönstret', () => {
    const now = 1_000_000;
    expect(watchdogShouldGiveUp([now - 1000, now - 2000], now)).toBe(false);
    expect(watchdogShouldGiveUp(Array(5).fill(now - 1000), now)).toBe(true);
    expect(shouldGiveUp(Array(5).fill(now - 20 * 60 * 1000), now)).toBe(false);
  });

  it('hälsokontroll klassificerar svar', async () => {
    const okFetch = async () =>
      ({ ok: true, json: async () => ({ ok: true, version: '2026.12.20' }) }) as Response;
    const otherFetch = async () =>
      ({ ok: true, json: async () => ({ hello: 'world' }) }) as Response;
    const deadFetch = async () => { throw new Error('ECONNREFUSED'); };
    expect(await probeHealth(3000, 100, okFetch)).toBe('fastighet');
    expect(await probeHealth(3000, 100, otherFetch)).toBe('other');
    expect(await probeHealth(3000, 100, deadFetch)).toBe('unknown');
  });
});

describe('portval för kollegor', () => {
  it('körs redan: öppna bara webbläsaren, ingen dubblett', () => {
    expect(decidePort({ preferredPort: 3000, probe: () => 'fastighet' })).toEqual({
      action: 'already-running',
      port: 3000,
    });
  });

  it('upptagen port: välj nästa lediga automatiskt', () => {
    const decision = decidePort({
      preferredPort: 3000,
      probe: (port) => (port === 3000 ? 'other' : 'free'),
    });
    expect(decision.action).toBe('use-next-port');
    if (decision.action === 'use-next-port') {
      expect(decision.port).toBe(3001);
      expect(decision.reason).toContain('du behöver inte göra något');
    }
  });

  it('alla upptagna: tydligt svenskt fel, stoppa aldrig andras program', () => {
    const decision = decidePort({ preferredPort: 3000, probe: () => 'other' });
    expect(decision.action).toBe('fail');
    if (decision.action === 'fail') expect(decision.reason).toContain('kontakta admin');
  });
});

import { TOUR_CHAPTERS, loadTourProgress, resumeIndex, saveTourProgress, visibleChapters } from '../src/utils/guidedTour.ts';

describe('genomgång av systemet (valfri)', () => {
  it('kapitel per synlig modul, admin-kapitel bara för admin', () => {
    const views = TOUR_CHAPTERS.map((c) => c.view);
    const coordinator = visibleChapters(views, 'coordinator');
    expect(coordinator.some((c) => c.adminOnly)).toBe(false);
    expect(coordinator.map((c) => c.id)).toContain('hustomten');
    const admin = visibleChapters(views, 'admin');
    expect(admin.some((c) => c.id === 'settings')).toBe(true);
    const limited = visibleChapters(['dashboard', 'properties'], 'coordinator');
    expect(limited.map((c) => c.id)).toEqual(['dashboard', 'properties', 'hustomten']);
  });

  it('fortsätter där man slutade, klar genomgång börjar om', () => {
    const chapters = visibleChapters(TOUR_CHAPTERS.map((c) => c.view), 'admin');
    expect(resumeIndex(chapters, null)).toBe(0);
    expect(resumeIndex(chapters, { chapterId: 'projects', completed: false })).toBe(
      chapters.findIndex((c) => c.id === 'projects')
    );
    expect(resumeIndex(chapters, { chapterId: 'projects', completed: true })).toBe(0);
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    saveTourProgress({ chapterId: 'workorders', completed: false }, storage);
    expect(loadTourProgress(storage)).toEqual({ chapterId: 'workorders', completed: false });
  });

  it('alla kapitel har svensk och engelsk text', () => {
    for (const chapter of TOUR_CHAPTERS) {
      expect(chapter.title.sv.length).toBeGreaterThan(2);
      expect(chapter.title.en.length).toBeGreaterThan(2);
      expect(chapter.body.sv.length).toBeGreaterThan(20);
      expect(chapter.body.en.length).toBeGreaterThan(20);
    }
  });
});
