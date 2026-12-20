import { describe, expect, it } from 'vitest';
import {
  buildChecklistRecord,
  bundlingCandidates,
  checklistSignals,
  checklistSummaryLines,
  firstLineStatus,
  getChecklistTemplate,
  isChecklistComplete,
  resolveChecklistTemplate,
  templatesForCategory,
} from '../src/utils/firstLineChecklists.ts';
import { Fastighetshjälpen } from '../src/utils/aiMotor.ts';

describe('första-linjen-checklistor', () => {
  it('har mallar för dörr/passage och larm med Omids frågor', () => {
    const dorr = getChecklistTemplate('dorr-passage')!;
    const texts = dorr.questions.map((q) => q.text).join(' ');
    expect(texts).toContain('stänga och låsa');
    expect(texts).toContain('RCO');
    expect(texts).toContain('vaktmästare');
    expect(texts).toContain('utrymning');

    const larm = getChecklistTemplate('larm')!;
    const larmTexts = larm.questions.map((q) => q.text).join(' ');
    expect(larmTexts).toContain('rensats i panelen');
    expect(larmTexts).toContain('ringt larmcentralen');
    expect(larmTexts).toContain('larmcentralen hört av sig');
    expect(larmTexts).toContain('larmsensorer');
  });

  it('har korta säkra mallar för hiss, ventilation/värme, vatten och el', () => {
    for (const id of ['hiss', 'ventilation-varme', 'vatten-lackage', 'el']) {
      const t = getChecklistTemplate(id)!;
      expect(t.questions.length).toBeGreaterThanOrEqual(4);
      expect(t.safetyNote.length).toBeGreaterThan(20);
    }
  });

  it('väljer mall utifrån kategori och beskrivning', () => {
    expect(resolveChecklistTemplate('2. Passage / Larm', 'Entrédörren går inte att låsa')?.id).toBe(
      'dorr-passage'
    );
    expect(resolveChecklistTemplate('2. Passage / Larm', 'Larmet piper på avdelningen')?.id).toBe(
      'larm'
    );
    expect(resolveChecklistTemplate('5. VVS / Ventilation / El', 'Vatten läcker under diskbänken')?.id).toBe(
      'vatten-lackage'
    );
    expect(resolveChecklistTemplate('5. VVS / Ventilation / El', 'Hissen har stannat')?.id).toBe('hiss');
    expect(resolveChecklistTemplate('1. Ej vald', '')).toBeNull();
    expect(templatesForCategory('3. Vitvaror').length).toBeGreaterThan(0);
  });

  it('kräver alla svar, men akut fara får skicka direkt', () => {
    const t = getChecklistTemplate('dorr-passage')!;
    expect(isChecklistComplete(t, { 'stanga-lasa': 'nej' })).toBe(false);
    const full = Object.fromEntries(t.questions.map((q) => [q.id, 'nej' as const]));
    expect(isChecklistComplete(t, full)).toBe(true);

    const acute = buildChecklistRecord(t, { 'stanga-lasa': 'nej' }, true);
    expect(acute.status).toBe('akut');
    expect(firstLineStatus(acute)).toBe('akut');

    const done = buildChecklistRecord(t, full, false);
    expect(done.status).toBe('genomford');
    expect(firstLineStatus(undefined)).toBe('saknas');
  });

  it('sammanfattningen visar svaren för triage', () => {
    const t = getChecklistTemplate('larm')!;
    const rec = buildChecklistRecord(
      t,
      {
        'rensat-panel': 'ja',
        'ringt-larmcentral': 'ja',
        'larmcentral-hort-av-sig': 'nej',
        'vaktmastare-tittat': 'ja',
        'sektion-kand': 'ej-aktuellt',
      },
      false
    );
    const lines = checklistSummaryLines(rec).join('\n');
    expect(lines).toContain('Första linjen-checklista: Larm (genomförd)');
    expect(lines).toContain('Ej aktuellt');
  });

  it('dörr som inte låser + indikerad öppen ger säkerhetssignal', () => {
    const t = getChecklistTemplate('dorr-passage')!;
    const rec = buildChecklistRecord(
      t,
      {
        'stanga-lasa': 'nej',
        'indikerar-oppen': 'ja',
        'vaktmastare-tittat': 'ja',
        hinder: 'nej',
        utrymning: 'nej',
      },
      false
    );
    const signals = checklistSignals(rec);
    expect(signals.securityRisk).toBe(true);
    expect(signals.urgency).toBeGreaterThanOrEqual(0.9);
    expect(signals.rules.join(' ')).toContain('går inte att stänga/låsa');
  });

  it('Fastighetshjälpen väger in checklistan i intern prioritet', () => {
    const engine = new Fastighetshjälpen([]);
    const t = getChecklistTemplate('dorr-passage')!;
    const rec = buildChecklistRecord(
      t,
      {
        'stanga-lasa': 'nej',
        'indikerar-oppen': 'ja',
        'vaktmastare-tittat': 'ja',
        hinder: 'nej',
        utrymning: 'ja',
      },
      false
    );
    const withChecklist = engine.suggest({
      text: 'Dörren vid entrén stänger inte ordentligt, det drar kallt',
      firstLineChecklist: rec,
    });
    expect(withChecklist.priority).toBe(1);
    expect(withChecklist.explanation.rules.join(' ')).toContain('Checklista:');
  });

  it('bundling hittar öppna ärenden på samma fastighet och kategori', () => {
    const orders = [
      { id: '1', propertyId: 'p1', faultCategory: 'Lås & Passage', status: 'Ny' },
      { id: '2', propertyId: 'p1', faultCategory: 'Lås & Passage', status: 'Tilldelad' },
      { id: '3', propertyId: 'p1', faultCategory: 'Lås & Passage', status: 'Klart' },
      { id: '4', propertyId: 'p2', faultCategory: 'Lås & Passage', status: 'Ny' },
      { id: '5', propertyId: 'p1', faultCategory: 'VVS', status: 'Ny' },
    ];
    expect(bundlingCandidates(orders, orders[0]).map((o) => o.id)).toEqual(['2']);
  });
});
