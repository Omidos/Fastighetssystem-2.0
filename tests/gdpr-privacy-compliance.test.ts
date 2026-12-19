import { describe, expect, it } from 'vitest';
import {
  ABSENCE_TYPES,
  pruneReturnedAbsences,
  sanitizePlannedAbsenceType,
} from '../src/utils/fastighetDomain.ts';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import { analyzeRcoLogFileInRam, scrubLinePii } from '../src/utils/rcoLogAnalyzer.ts';

describe('GDPR & integritetsskydd — Planerad frånvaro (ej sjukdom, ej efterkontroll)', () => {
  it('tillåter enbart Semester, Tjänstledig och Längre frånvaro — inga sjukdoms- eller VAB-val', () => {
    const allowed = ABSENCE_TYPES.map((a) => a.type);
    expect(allowed).toEqual(['Semester', 'Tjänstledig', 'Längre frånvaro']);
    expect(sanitizePlannedAbsenceType('Sjuk')).toBeNull();
    expect(sanitizePlannedAbsenceType('Sjukfrånvaro')).toBeNull();
    expect(sanitizePlannedAbsenceType('VAB')).toBeNull();
    expect(sanitizePlannedAbsenceType('Semester')).toBe('Semester');
    expect(sanitizePlannedAbsenceType('Tjänstledig')).toBe('Tjänstledig');
    expect(sanitizePlannedAbsenceType('Längre frånvaro')).toBe('Längre frånvaro');
  });

  it('raderar automatiskt avslutad frånvaro efter återkomst (to < idag) så ingen efterkontroll är möjlig', () => {
    const kept = pruneReturnedAbsences(
      [
        { id: 'old-1', user: 'Anna', type: 'Semester', from: '2026-01-01', to: '2026-01-10' },
        { id: 'cur-1', user: 'Bo', type: 'Semester', from: '2026-12-01', to: '2026-12-08' },
        { id: 'fut-1', user: 'Fiktiv Samordnare', type: 'Tjänstledig', from: '2026-12-20', to: '2027-01-10' },
        { id: 'sick-1', user: 'Test', type: 'Sjuk', from: '2026-12-20', to: '2026-12-25' },
      ],
      '2026-12-08'
    );
    expect(kept.map((a) => a.id)).toEqual(['cur-1', 'fut-1']);
  });

  it('nekar sjukdomsorsaker och raderar posten direkt vid återkomst (backToday) i fastighetStorage', () => {
    expect(() =>
      fastighetStorage.createAbsence({ user: 'Anna', type: 'Sjuk' as never, from: '2027-02-01', to: '2027-02-05' })
    ).toThrow(/GDPR Art\. 9/i);

    expect(() =>
      fastighetStorage.createAbsence({
        user: 'Anna',
        type: 'Längre frånvaro',
        from: '2027-02-01',
        to: '2027-02-05',
        note: 'Sjukskriven efter läkarbesök',
      })
    ).toThrow(/GDPR Art\. 9/i);

    const created = fastighetStorage.createAbsence({
      user: 'PlaneringsTest',
      type: 'Semester',
      from: '2027-06-01',
      to: '2027-06-15',
      note: 'Sommarplanering',
    });
    expect(created.history).toEqual([]);
    expect(fastighetStorage.getAbsences().some((a) => a.id === created.id)).toBe(true);

    // Vid återkomst raderas posten omedelbart
    fastighetStorage.updateAbsence(created.id, { backToday: true });
    expect(fastighetStorage.getAbsences().some((a) => a.id === created.id)).toBe(false);
  });
});

describe('GDPR & integritetsskydd — RCO- & larmloggar (endast teknisk felsökning, noll spårning)', () => {
  it('anonymiserar hela personnamn (både förnamn och efternamn), ID/taggnr, personnummer, e-post och telefon', () => {
    const stats = { surnamesMasked: 0, idsMasked: 0, emailsMasked: 0, phonesMasked: 0, linesProcessed: 1 };
    const line =
      '2026-12-08 08:15:10;Exempelstaden;Exempelgården;Entré 1;Pinkodfel Användare: Anna Lindqvist Kortnr: 448291 Pnr 850412-1234 anna.lindqvist@example.invalid 070-1740605';
    const scrubbed = scrubLinePii(line, stats);

    expect(scrubbed).not.toContain('Anna');
    expect(scrubbed).not.toContain('Lindqvist');
    expect(scrubbed).not.toContain('448291');
    expect(scrubbed).not.toContain('850412-1234');
    expect(scrubbed).not.toContain('anna.lindqvist@example.invalid');
    expect(scrubbed).not.toContain('070-1740605');
    expect(scrubbed).toContain('[PERSON ANONYMISERAD]');
    expect(scrubbed).toContain('[ID MASKERAT]');
    expect(scrubbed).toContain('[PERSONNR MASKERAT]');
    expect(scrubbed).toContain('[E-POST MASKERAD]');
    expect(scrubbed).toContain('[TELEFON MASKERAD]');
  });

  it('bevarar teknisk felsökningsdata (batteri, larm, felkod, handhavandefel) utan att peka ut någon individ', async () => {
    const sample = [
      'Tidpunkt;Domän;Verksamhet;Enhet;Person;Händelse',
      '2026-12-08 09:00:00;Fastighetssystem;Exempellokalen;Dörrcentral 2;Svensson, Erik;Låg batterinivå ackumulator',
      '2026-12-08 09:12:00;Fastighetssystem;Exempellokalen;Entré Norr;Maria Holm;Pinkodfel kortläsare',
    ].join('\n');
    const fakeFile = new File([sample], 'rco-test.txt', { type: 'text/plain' });
    const res = await analyzeRcoLogFileInRam(fakeFile);

    expect(res.entries).toHaveLength(2);
    const fullDump = JSON.stringify(res);
    expect(fullDump).not.toContain('Erik');
    expect(fullDump).not.toContain('Svensson');
    expect(fullDump).not.toContain('Maria');
    expect(fullDump).not.toContain('Holm');
    expect(res.entries[0].categories).toContain('batteri');
    expect(res.entries[1].categories).toContain('handhavandefel');
  });
});
