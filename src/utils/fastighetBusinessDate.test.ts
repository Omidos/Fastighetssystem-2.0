import { describe, expect, it } from 'vitest';
import { fastighetBusinessDate } from './formatters.ts';

describe('Fastighetssystemets aktuella datum', () => {
  it('byter dag vid midnatt i Stockholm, även om UTC fortfarande är på förra året', () => {
    expect(fastighetBusinessDate(new Date('2026-12-31T22:59:59Z'))).toBe('2026-12-31');
    expect(fastighetBusinessDate(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
  });
  it('tar hänsyn till sommartid', () => {
    expect(fastighetBusinessDate(new Date('2027-06-30T22:00:00Z'))).toBe('2027-07-01');
  });
});
