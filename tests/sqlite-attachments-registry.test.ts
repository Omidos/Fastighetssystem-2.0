import { existsSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import { createBundleDb } from '../server/sqlite/bundleStore.ts';
import {
  createAttachmentFolder,
  DEFAULT_ATTACHMENT_FOLDERS,
  deleteAttachmentFolder,
  deleteAttachmentOrphan,
  detectAttachmentOrphans,
  listAttachmentFolders,
  listAttachmentRecords,
  moveAttachmentFile,
  readAttachmentBinary,
  registerUnindexedDiskFile,
  renameAttachmentFolder,
  storeAttachmentFile,
} from '../server/sqlite/attachmentRegistry.ts';

function makeSyntheticBundle(): BackupBundle {
  return {
    app: 'Fastighetssystem',
    version: 2,
    exportedAt: '2026-12-14T00:00:00.000Z',
    data: {
      properties: [{ id: 'prop-1', objectNo: '9001', name: 'Exempelhuset', address: 'Exempelgatan 1' }],
      workorders: [],
      projects: [],
      propDocs: [],
      occupancies: [],
      users: [],
    },
  } as unknown as BackupBundle;
}

describe('SQLite attachment storage, folder management & orphan tracking', () => {
  const dirs: string[] = [];
  const makeRoot = () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-att-test-'));
    dirs.push(dir);
    createBundleDb(join(dir, 'fastighet.db'), makeSyntheticBundle());
    return dir;
  };

  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('creates default lowercase folders, stores attachments in fastighet.db, and serves binaries', () => {
    const root = makeRoot();
    const folders = listAttachmentFolders(root);
    for (const def of DEFAULT_ATTACHMENT_FOLDERS) {
      expect(folders.some((f) => f.name === def && f.relativePath === `data/attachments/${def}`)).toBe(true);
    }

    const stored = storeAttachmentFile(
      {
        fileId: 'fil-abc123',
        folder: 'ritningar',
        fileName: 'Planritning Plan 1.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 synthetic'),
        entityType: 'property',
        entityId: 'prop-1',
        actor: 'Admin',
      },
      root
    );

    expect(stored.relativePath).toBe('data/attachments/ritningar/fil-abc123-planritning-plan-1.pdf');
    expect(existsSync(join(root, ...stored.relativePath.split('/')))).toBe(true);

    const readBack = readAttachmentBinary('fil-abc123', root);
    expect(readBack?.buffer.toString('utf8')).toBe('%PDF-1.4 synthetic');
    expect(readBack?.record.entityId).toBe('prop-1');
  });

  it('supports adding, renaming (updating relative paths in fastighet.db), and safe folder deletion', () => {
    const root = makeRoot();
    const created = createAttachmentFolder('Besiktning 2026!', root);
    expect(created.name).toBe('besiktning-2026');

    const stored = storeAttachmentFile(
      {
        fileId: 'fil-mov1',
        folder: 'besiktning-2026',
        fileName: 'protokoll.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('synthetic-data'),
        entityType: 'property',
        entityId: 'prop-1',
        actor: 'Admin',
      },
      root
    );

    const renamed = renameAttachmentFolder('besiktning-2026', 'besiktningar', 'Admin', root);
    expect(renamed.updatedRecords).toBe(1);
    const afterRename = listAttachmentRecords(root).find((r) => r.fileId === stored.fileId);
    expect(afterRename?.folder).toBe('besiktningar');
    expect(afterRename?.relativePath).toBe('data/attachments/besiktningar/fil-mov1-protokoll.pdf');

    // Deleting non-empty folder without moveToFolder is blocked
    expect(() => deleteAttachmentFolder('besiktningar', undefined, 'Admin', root)).toThrow(/innehåller/i);

    // Deleting with moveToFolder moves file and updates fastighet.db
    const deleted = deleteAttachmentFolder('besiktningar', 'dokumentation', 'Admin', root);
    expect(deleted.movedFiles).toBe(1);
    const afterDelete = listAttachmentRecords(root).find((r) => r.fileId === stored.fileId);
    expect(afterDelete?.folder).toBe('dokumentation');
    expect(afterDelete?.relativePath).toBe('data/attachments/dokumentation/fil-mov1-protokoll.pdf');

    // Move individual file
    const moved = moveAttachmentFile(stored.fileId, 'avtal', 'Admin', root);
    expect(moved.folder).toBe('avtal');
  });

  it('flags unlinked, missing-on-disk, and unindexed-on-disk orphans without silent deletion', () => {
    const root = makeRoot();
    const bundle = makeSyntheticBundle();

    // 1. Unlinked record
    const unlinked = storeAttachmentFile(
      {
        fileId: 'fil-unlinked',
        folder: 'ovrigt',
        fileName: 'okopplad.pdf',
        buffer: Buffer.from('unlinked'),
        entityType: '',
        entityId: '',
        actor: 'Admin',
      },
      root
    );

    // 2. Missing on disk
    const missing = storeAttachmentFile(
      {
        fileId: 'fil-missing',
        folder: 'avtal',
        fileName: 'saknad.pdf',
        buffer: Buffer.from('gone'),
        entityType: 'property',
        entityId: 'prop-1',
        actor: 'Admin',
      },
      root
    );
    unlinkSync(join(root, ...missing.relativePath.split('/')));

    // 3. Unindexed file on disk
    const unindexedRel = 'data/attachments/bilder/los-bild.png';
    writeFileSync(join(root, ...unindexedRel.split('/')), Buffer.from('png-bytes'));

    const orphans = detectAttachmentOrphans(bundle, root);
    expect(orphans.some((o) => o.kind === 'unlinked' && o.fileId === unlinked.fileId)).toBe(true);
    expect(orphans.some((o) => o.kind === 'missing_on_disk' && o.fileId === missing.fileId)).toBe(true);
    expect(orphans.some((o) => o.kind === 'unindexed_on_disk' && o.relativePath === unindexedRel)).toBe(true);

    // Register unindexed file cleanly
    const registered = registerUnindexedDiskFile(unindexedRel, 'property', 'prop-1', 'Admin', root);
    expect(registered.relativePath).toBe(unindexedRel);

    // Explicitly delete missing record
    const delRes = deleteAttachmentOrphan({ fileId: missing.fileId, deleteFileOnDisk: false }, root);
    expect(delRes.removedRecord).toBe(true);

    const remaining = detectAttachmentOrphans(bundle, root);
    expect(remaining.some((o) => o.fileId === missing.fileId)).toBe(false);
    expect(remaining.some((o) => o.relativePath === unindexedRel)).toBe(false);
  });
});
