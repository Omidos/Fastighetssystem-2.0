import { describe, expect, it } from 'vitest';
import { validatePropertyDesignation as validate } from '../src/utils/propertyDesignation';

describe('fastighetsbeteckning inför SQLite', () => {
  it.each([
    ['Exempel 1:15', 'Exempel 1:15'],
    ['  Exempel  1 : 15 ', 'Exempel 1:15'],
    ['SÖDER-EKEN-1:14', 'SÖDER-EKEN 1:14'],
    ['Exempel kvarter 15', 'Exempel kvarter 15'],
    ['Säbogården 1:8', 'Säbogården 1:8'],
    ['', ''],
  ])('bevarar tillåten syntax: %s', (value, designation) => {
    expect(validate(value)).toEqual({ designation });
  });

  it.each([
    ['Exempelgatan 12 B', 'address'],
    ['Exempelgatan 12', 'address'],
    ['Exempelhus SÄBO', 'activity'],
    ['Exempel 1:15 HSL', 'activity'],
    ['Tillfälligt namn', 'unrecognized'],
  ])('avskiljer %s för granskning', (value, issue) => {
    expect(validate(value)).toEqual({ designation: '', issue });
  });

  it('jämför mot fastighetens adress, objekt.nr och länkade verksamheter', () => {
    const context = { address: 'Exempelhus 4', objectNo: '1970', occupancyNames: ['Aktivitet Blå', 'Exempel'] };
    expect(validate('Exempelhus 4', context).issue).toBe('address');
    expect(validate('1970', context).issue).toBe('object-number');
    expect(validate('Aktivitet Blå', context).issue).toBe('activity');
    expect(validate('Exempel 1:15', context).designation).toBe('Exempel 1:15');
  });
});
