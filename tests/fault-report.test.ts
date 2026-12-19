import { describe, expect, it } from 'vitest';
import {
  validateExempelFaultForm,
  type ExempelFaultFormValues,
} from '../src/components/FaultReportForm.tsx';
import {
  buildFaultReportTodoPayload,
  isFaultReportTodoSource,
  resolveFaultReportCollaboratorIds,
} from '../src/utils/faultReportTodo.ts';
import type { AppUser, WorkOrder } from '../src/types/index.ts';

function validValues(overrides: Partial<ExempelFaultFormValues> = {}): ExempelFaultFormValues {
  return {
    adress: 'Exempelgatan 1',
    verksamhet: 'Exempelgården',
    vaningsplan: '1',
    portkod: '0000',
    handelsedatum: '2026-12-10',
    kostnadsstalle: '10420 - Fastighetsdrift',
    customKostnadsstalle: '',
    lokalRumsnr: 'Rum 102',
    beskrivning: 'Kortläsare vid entré blinkar rött.',
    felkategori: '2. Passage / Larm',
    aNummer: '',
    namn: 'Anna Andersson',
    epost: 'anna@example.invalid',
    telefonnr: '070-1740605',
    altKontaktperson: '',
    altEpost: '',
    altTelefonnr: '',
    ...overrides,
  };
}

describe('FaultReportForm validation', () => {
  it('accepts a complete valid report with zero errors', () => {
    expect(validateExempelFaultForm(validValues())).toEqual({});
  });

  it('flags all required fields when empty or default placeholder', () => {
    const errors = validateExempelFaultForm({
      adress: '',
      verksamhet: '-',
      vaningsplan: '',
      portkod: '',
      handelsedatum: '',
      kostnadsstalle: '-',
      customKostnadsstalle: '',
      lokalRumsnr: '',
      beskrivning: '',
      felkategori: '1. Ej vald',
      aNummer: '',
      namn: '',
      epost: '',
      telefonnr: '',
      altKontaktperson: '',
      altEpost: '',
      altTelefonnr: '',
    });

    expect(Object.keys(errors).sort()).toEqual([
      'adress',
      'beskrivning',
      'epost',
      'felkategori',
      'handelsedatum',
      'kostnadsstalle',
      'lokalRumsnr',
      'namn',
      'portkod',
      'telefonnr',
      'vaningsplan',
      'verksamhet',
    ]);
  });

  it('validates custom kostnadsställe, email format, and 6-digit A-nummer for Vitvaror', () => {
    const errors = validateExempelFaultForm(
      validValues({
        kostnadsstalle: '__CUSTOM__',
        customKostnadsstalle: '',
        felkategori: '3. Vitvaror',
        aNummer: '1234',
        epost: 'ogiltig-epost',
      })
    );

    expect(errors.customKostnadsstalle).toBeTruthy();
    expect(errors.aNummer).toContain('6 siffror');
    expect(errors.epost).toContain('giltig e-postadress');

    const ok = validateExempelFaultForm(
      validValues({
        kostnadsstalle: '__CUSTOM__',
        customKostnadsstalle: '6164 - Eget KSTL',
        felkategori: '3. Vitvaror',
        aNummer: '123456',
      })
    );
    expect(ok).toEqual({});
  });
});

describe('Auto-Todo for Admin on Beställa, felanmäla', () => {
  it('resolves active Admin users without duplicating or including others', () => {
    const users: AppUser[] = [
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
        createdAt: '2026-01-01',
      },
      {
        id: 'usr-samordnare',
        name: 'Passagesamordnare',
        username: 'samordnare',
        initials: 'PS',
        title: 'Passagesamordnare',
        email: 'samordnare@example.invalid',
        role: 'coordinator',
        dashboard: 'coordinator',
        active: true,
        createdAt: '2026-01-01',
      },
      {
        id: 'usr-other',
        name: 'Karin Lindqvist',
        username: 'karin',
        initials: 'KL',
        title: 'Lokalsamordnare',
        email: 'karin@example.invalid',
        role: 'coordinator',
        dashboard: 'coordinator',
        active: true,
        createdAt: '2026-01-01',
      },
      {
        id: 'usr-samordnare-inactive',
        name: 'Inaktiv samordnare',
        username: 'inaktiv',
        initials: 'IS',
        title: 'Test',
        email: 'old@example.invalid',
        role: 'coordinator',
        dashboard: 'coordinator',
        active: false,
        createdAt: '2025-01-01',
      },
    ];

    expect(resolveFaultReportCollaboratorIds(users)).toEqual(['usr-admin']);
  });

  it('recognizes fault report sources and builds a structured Todo payload', () => {
    expect(isFaultReportTodoSource('kundportal')).toBe(true);
    expect(isFaultReportTodoSource('Beställa, felanmäla')).toBe(true);
    expect(isFaultReportTodoSource('lokal')).toBe(false);

    const wo = {
      id: 'wo-1',
      caseNo: 'ÄR-2026-101',
      propertyId: 'prop-1',
      title: 'Passage / Larm: Kortläsare ur funktion',
      description: 'Blinkar rött vid huvudentrén.',
      faultCategory: 'Lås & Passage',
      floor: '1',
      room: 'Entré',
      occupancyName: 'Exempelgården',
      reporterName: 'Anna Andersson',
      reporterContact: 'anna@example.invalid · 070-1740605',
      eventDate: '2026-12-10',
    } as WorkOrder;

    const todo = buildFaultReportTodoPayload(wo);
    expect(todo.title).toBe('[ÄR-2026-101] Passage / Larm: Kortläsare ur funktion');
    expect(todo.important).toBe(true);
    expect(todo.category).toBe('drift');
    expect(todo.notes).toContain('Exempelgården');
    expect(todo.notes).toContain('Anna Andersson');
  });
});

