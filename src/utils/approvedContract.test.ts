import { describe, expect, it, vi } from 'vitest';
import { approvedContractOccupancy, registerApprovedContract } from './approvedContract.ts';
const occupants = [
  { id: 'one', propertyId: 'target', archived: false },
  { id: 'elsewhere', propertyId: 'other', archived: false },
  { id: 'closed', propertyId: 'target', archived: true },
];
describe('approved property contracts', () => {
  it('only links an available business on the chosen property, and permits no business', () => {
    expect(approvedContractOccupancy('target', '', occupants)).toBeUndefined();
    expect(approvedContractOccupancy('target', 'one', occupants)).toBe('one');
    expect(() => approvedContractOccupancy('target', 'elsewhere', occupants)).toThrow('höra till');
    expect(() => approvedContractOccupancy('target', 'closed', occupants)).toThrow('aktiv');
  });
  it('registers only the final PDF and its reviewed property metadata', async () => {
    const pdf = new File(['%PDF-fiktiv kopia'], 'kallfil.pdf', { type: 'application/pdf' });
    const archive = {
      saveFile: vi.fn(async (_file: File) => 'syntetisk-bilaga'),
      createDoc: vi.fn(async () => {}),
    };
    await registerApprovedContract('target', ' Hyresavtal 2027 ', 'one', pdf, archive);
    expect(archive.saveFile.mock.calls[0][0].name).toBe('maskerat-avtal.pdf');
    expect(archive.createDoc).toHaveBeenCalledWith('target', expect.objectContaining({
      kind: 'Hyresavtal', title: 'Hyresavtal 2027', occupancyId: 'one', fileId: 'syntetisk-bilaga',
    }));
    expect(JSON.stringify(archive.createDoc.mock.calls)).not.toContain('kallfil');
  });
  it('does not register anything when file writing fails or the result is not a PDF', async () => {
    const saveFile = vi.fn(async () => { throw new Error('Lagringsfel'); });
    const createDoc = vi.fn(async () => {});
    await expect(registerApprovedContract('target', 'Avtal', undefined, new File(['txt'], 'fel.pdf', { type: 'application/pdf' }), { saveFile, createDoc })).rejects.toThrow('giltig PDF');
    expect(saveFile).not.toHaveBeenCalled();
    await expect(registerApprovedContract('target', 'Avtal', undefined, new File(['%PDF-fiktiv'], 'maskerad.pdf', { type: 'application/pdf' }), { saveFile, createDoc })).rejects.toThrow('Lagringsfel');
    expect(createDoc).not.toHaveBeenCalled();
  });
});
