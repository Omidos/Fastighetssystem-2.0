import { describe, expect, it } from 'vitest';
import { readPropertyDesignation } from './propertyDesignation.ts';

describe('readPropertyDesignation', () => {
  it('does not present object numbers or internal codes as designations', () => {
    expect(readPropertyDesignation({ objectNo: '1081', propertyCode: '1081' })).toBe('');
    expect(readPropertyDesignation({ objectNo: '1081', propertyCode: 'LOK-1081' })).toBe('');
  });

  it('preserves the official value and supports recognizable legacy values', () => {
    expect(readPropertyDesignation({ objectNo: '1081', propertyCode: '1081', propertyDesignation: '  Eken 1  ' })).toBe('Eken 1');
    expect(readPropertyDesignation({ objectNo: '1081', propertyCode: 'SÖDER-EKEN-1:14' })).toBe('SÖDER-EKEN-1:14');
  });

  it('respects an explicitly cleared designation instead of restoring the legacy value', () => {
    expect(readPropertyDesignation({ objectNo: '1081', propertyCode: 'SÖDER-EKEN-1:14', propertyDesignation: '' })).toBe('');
  });
});
