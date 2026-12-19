import { describe, expect, it } from 'vitest';
import {
  buildNormalizedRelationalJson,
  generateSqlMigration,
  generateSqlSchema,
  SQL_DIALECTS,
} from '../src/utils/sqlMigration.ts';
import type { BackupBundle } from '../src/types/index.ts';

const SAMPLE_BUNDLE: BackupBundle = {
  version: 3,
  exportedAt: '2026-12-08T22:00:00Z',
  app: 'Lokalsamordning Vård & Omsorg',
  counts: {},
  data: {
    propertyOwners: [{ id: 'own-1', name: "O'Malley Fastigheter AB" }],
    properties: [
      {
        id: 'prop-1',
        name: 'Exempelgården',
        propertyCode: '1081',
        objectNo: '1081',
        address: 'Exempelgatan 1',
        municipality: 'Exempelstaden',
        facilityType: 'Särskilt boende',
        totalAreaM2: 1348,
        ownerId: 'own-1',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T00:00:00Z',
      },
    ],
    occupancies: [
      {
        id: 'occ-1',
        propertyId: 'prop-1',
        name: 'Exempelgården SÄBO',
        kstl: '1081',
      },
    ],
    projects: [
      {
        id: 'prj-1',
        propertyId: 'prop-1',
        projectNumber: 'PRJ-2026-01',
        diaryNumber: 'HVO-2026-7895',
        name: 'Skalskydd',
        description: 'RCO',
        projectLeader: 'Fiktiv Samordnare',
        projectLeaderEmail: 'samordnare@example.invalid',
        projectType: 'Lokalanpassning',
        status: 'Genomförande',
        budgetTotalSek: 100000,
        spentTotalSek: 25000,
        startDate: '2026-09-01',
        endDate: '2026-12-31',
        progressPercent: 50,
        contacts: [{ id: 'pc-1', name: 'Projektsamordnare', role: 'Projektledare' }],
        relocations: [{ id: 'pr-1', fromAddress: 'Gamla 1', toAddress: 'Nya 2', dismantle: true }],
        milestones: [],
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T00:00:00Z',
      },
    ],
    workorders: [],
    boundaries: [],
    propDocs: [],
    attachments: [],
    moduleConfig: {
      modules: {},
      labels: {},
      guides: [
        {
          id: 'g-1',
          title: 'Jourrutin',
          category: 'Beredskap & Jour',
          summary: 'Ring 010-100 10 00',
          updatedAt: '2026-12-08T00:00:00Z',
        },
      ],
    },
  },
};

describe('sqlMigration', () => {
  it('generates valid DDL + INSERT migration for PostgreSQL, MySQL, MS SQL Server, and SQLite', () => {
    for (const d of SQL_DIALECTS) {
      const schema = generateSqlSchema(d.id);
      expect(schema).toContain('property_owners');
      expect(schema).toContain('FOREIGN KEY');
      expect(schema).toContain('PRIMARY KEY');

      const full = generateSqlMigration(SAMPLE_BUNDLE, d.id);
      expect(full).toContain('INSERT INTO');
      // Escaped single quote in O'Malley
      expect(full).toContain("O''Malley Fastigheter AB");
      expect(full).toContain('HVO-2026-7895');
      expect(full).toContain('project_contacts');
      expect(full).toContain('project_relocations');
      expect(full).toContain('guides');
    }
  });

  it('normalizes nested project contacts, relocations, and guides cleanly', () => {
    const norm = buildNormalizedRelationalJson(SAMPLE_BUNDLE);
    expect(norm.properties).toHaveLength(1);
    expect(norm.project_contacts).toHaveLength(1);
    expect(norm.project_relocations).toHaveLength(1);
    expect(norm.guides).toHaveLength(1);
    expect(norm.properties[0].owner_id).toBe('own-1');
  });
});
