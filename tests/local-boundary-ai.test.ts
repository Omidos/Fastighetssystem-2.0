import { describe, expect, it, vi } from 'vitest';
import type { AppUser, BoundaryRule, Property } from '../src/types/index.ts';
import {
  answerStructuredQuestion,
  type StructuredQueryLoaders,
} from '../src/utils/localStructuredQuery.ts';

const adminUser = {
  id: 'u-admin',
  name: 'Fiktiv Admin',
  role: 'admin',
  active: true,
} as AppUser;

const properties: Property[] = [
  {
    id: 'prop-solrosen',
    name: 'Solrosen',
    propertyCode: 'F-101',
    address: 'Fiktivgatan 1',
    municipality: 'Exempelstaden',
    facilityType: 'Vårdboende',
    landlord: 'Stadsfastigheter (SEF)',
    totalAreaM2: 1200,
    contactPerson: 'Anna Test',
    contactEmail: 'anna@example.invalid',
    contactPhone: '000-000000',
    createdAt: '2024-01-01',
    updatedAt: '2026-01-10',
  },
  {
    id: 'prop-extern',
    name: 'Lindbacken',
    propertyCode: 'F-102',
    address: 'Fiktivvägen 2',
    municipality: 'Exempelstaden',
    facilityType: 'LSS',
    landlord: 'Privat Fastigheter AB',
    totalAreaM2: 650,
    contactPerson: 'Bo Test',
    contactEmail: 'bo@example.invalid',
    contactPhone: '000-000001',
    createdAt: '2024-01-01',
    updatedAt: '2026-01-10',
  },
];

const boundaries: BoundaryRule[] = [
  {
    id: 'sef-vent',
    propertyId: 'global-sef',
    area: 'Ventilation och FTX-aggregat',
    section: '5.2',
    responsible: 'Fastighetsägaren',
    note: 'Fastighetsägaren ansvarar för OVK, filterbyte och drift av central ventilation.',
    sourcePage: 14,
    updatedAt: '2026-01-10',
  },
  {
    id: 'sef-vitvaror',
    propertyId: 'global-sef',
    area: 'Vitvaror i boendekök',
    section: '6.1',
    responsible: 'Verksamheten',
    note: 'Verksamheten ansvarar för inköp och utbyte av kyl, frys och spis.',
    sourcePage: 19,
    updatedAt: '2026-01-10',
  },
  {
    id: 'sef-las',
    propertyId: 'global-sef',
    area: 'Lås, cylindrar och passersystem',
    section: '4.3',
    responsible: 'Gemensamt',
    note: 'Fastighetsägaren skalskydd, Fastighetssystem verksamhetens passersystem och taggar.',
    sourcePage: 11,
    updatedAt: '2026-01-10',
  },
  {
    id: 'local-solrosen-vitvaror',
    propertyId: 'prop-solrosen',
    area: 'Vitvaror i avdelningskök',
    section: 'Avtalsbilaga 2',
    responsible: 'Fastighetsägaren',
    note: 'Enligt särskilt tilläggsavtal ingår byte av kyl/frys i grundhyran på Solrosen.',
    sourcePage: 3,
    updatedAt: '2026-02-01',
  },
];

function makeLoaders(): StructuredQueryLoaders {
  return {
    getProperties: vi.fn(async () => properties),
    getOccupancies: vi.fn(async () => []),
    getProjects: vi.fn(async () => []),
    getWorkOrders: vi.fn(async () => []),
    getSuppliers: vi.fn(async () => []),
    getBoundaries: vi.fn(async () => boundaries),
  };
}

describe('Regelbaserad gränsdragning', () => {
  it('prioriterar lokalspecifik regel och markerar avvikelse från SEF-standard', async () => {
    const res = await answerStructuredQuestion(
      'Vem ansvarar för kylskåp på Solrosen?',
      adminUser,
      makeLoaders()
    );
    expect(res.handled).toBe(true);
    expect(res.answer).toContain('Lokalspecifik gränsdragning för Solrosen');
    expect(res.answer).toContain('Fastighetsägaren');
    expect(res.answer).toContain('Avviker från SEF-standard');
    expect(res.nextContext?.register).toBe('boundaries');
    expect(res.nextContext?.propertyId).toBe('prop-solrosen');
  });

  it('faller tillbaka på SEF-standard när lokal regel saknas och matchar böjningar', async () => {
    const res = await answerStructuredQuestion(
      'Vem ansvarar för ventilationen på Solrosen?',
      adminUser,
      makeLoaders()
    );
    expect(res.handled).toBe(true);
    expect(res.answer).toContain('SEF-standard');
    expect(res.answer).toContain('Fastighetsägaren');
    expect(res.answer).toContain('saknar egen avvikande gränsdragningsregel');
    expect(res.answer).not.toContain('extern hyresvärd');
  });

  it('lägger till förbehåll när extern hyresvärd saknar lokalspecifik gränsdragning', async () => {
    const res = await answerStructuredQuestion(
      'Vem betalar för vitvaror på Lindbacken?',
      adminUser,
      makeLoaders()
    );
    expect(res.handled).toBe(true);
    expect(res.answer).toContain('SEF-standard');
    expect(res.answer).toContain('Privat Fastigheter AB');
  });

  it('svarar med SEF-standard och listar lokala avvikelser vid generell fråga', async () => {
    const res = await answerStructuredQuestion(
      'Vem ansvarar för vitvaror enligt gränsdragningen?',
      adminUser,
      makeLoaders()
    );
    expect(res.handled).toBe(true);
    expect(res.answer).toContain('SEF-standard');
    expect(res.answer).toContain('Verksamheten');
    expect(res.answer).toContain('Lokalspecifika avvikelser');
    expect(res.answer).toContain('Solrosen');
  });

  it('behåller aktiv lokal vid följdfråga om annat gränsdragningsområde', async () => {
    const loaders = makeLoaders();
    const first = await answerStructuredQuestion(
      'Vem ansvarar för ventilationen på Solrosen?',
      adminUser,
      loaders
    );
    expect(first.handled).toBe(true);
    expect(first.nextContext?.propertyId).toBe('prop-solrosen');

    const followUp = await answerStructuredQuestion(
      'Och låscylinder?',
      adminUser,
      loaders,
      first.nextContext
    );
    expect(followUp.handled).toBe(true);
    expect(followUp.answer).toContain('Solrosen');
    expect(followUp.answer).toContain('Gemensamt');
    expect(followUp.answer).toContain('SEF-standard');
  });

  it('kan lista vilka lokaler som har egen gränsdragning', async () => {
    const res = await answerStructuredQuestion(
      'Vilka lokaler har egen gränsdragning?',
      adminUser,
      makeLoaders()
    );
    expect(res.handled).toBe(true);
    expect(res.answer).toContain('Solrosen');
    expect(res.answer).not.toContain('Lindbacken');
  });
});
