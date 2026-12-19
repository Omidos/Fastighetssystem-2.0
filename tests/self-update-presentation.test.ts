import { describe, expect, it } from 'vitest';
import { confirmsUpdatedVersion, isActiveUpdate, isCurrentAttempt } from '../src/utils/selfUpdatePresentation.ts';

describe('uppdateringsvyn', () => {
  const started = Date.parse('2099-12-29T10:00:00Z');
  const current = '2099.12.29-1000';
  const target = 'v2099.12.29-1015';
  const old = { state: 'completed', targetVersion: 'v' + current, updatedAt: new Date(started - 60000).toISOString() };
  it('visar inte den tidigare uppdateringens förlopp', () => {
    expect(isActiveUpdate(old, started)).toBe(false);
    expect(isCurrentAttempt(old, started)).toBe(false);
    expect(isActiveUpdate({ ...old, state: 'downloading' }, started + 20 * 60000)).toBe(false);
  });
  it('kan fortsätta visa en pågående, aktuell uppdatering', () => {
    const active = { state: 'downloading', targetVersion: target, updatedAt: new Date(started).toISOString() };
    expect(isActiveUpdate(active, started)).toBe(true);
    expect(isCurrentAttempt(active, started)).toBe(true);
  });
  it('bekräftar inte en omstart av gammal version som lyckad uppdatering', () => {
    expect(confirmsUpdatedVersion(current, target, current)).toBe(false);
    expect(confirmsUpdatedVersion(undefined, target, current)).toBe(false);
    expect(confirmsUpdatedVersion('2099.12.29-1015', target, current)).toBe(true);
    expect(confirmsUpdatedVersion('2099.12.29-1020', target, current)).toBe(true);
  });
});
