import type { Property } from '../types';

export type VersionedPropertyUpdate = Partial<Property> & { expectedUpdatedAt?: string };
export class PropertyEditConflict extends Error {
  constructor(public readonly latest: Property) {
    super('Fastigheten ändrades efter att du öppnade den.');
  }
}
