import type { AppUser, Occupancy, Property, RoleKey } from '../src/types/index.ts';

export function mkProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'prop-1',
    name: 'Ängsgården',
    propertyCode: 'ANG-01',
    objectNo: 'OBJ-100',
    address: 'Ängsvägen 1',
    municipality: 'Exempelstaden',
    facilityType: 'Särskilt boende (SÄBO)',
    totalAreaM2: 500,
    areaSqm: 500,
    contactPerson: 'Anna Samordnare',
    contactEmail: 'anna@example.invalid',
    contactPhone: '040-123456',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

export function mkOccupancy(overrides: Partial<Occupancy> = {}): Occupancy {
  return {
    id: 'occ-1',
    propertyId: 'prop-1',
    name: 'Ängsgården avd A',
    facilityType: 'Särskilt boende (SÄBO)',
    kstl: '4101',
    endDate: null,
    ...overrides,
  };
}

export function mkUser(role: RoleKey, overrides: Partial<AppUser> = {}): AppUser {
  return {
    id: `usr-${role}`,
    name: `User ${role}`,
    initials: 'UU',
    title: role,
    email: `${role}@example.invalid`,
    role,
    active: true,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}
