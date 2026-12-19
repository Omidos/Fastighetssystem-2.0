import { existsSync, linkSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Publish only an integrity-checked file. Exclusive linking cannot replace an existing backup.
export function createLocalSnapshot(db: DatabaseSync, destination: string) {
  if (existsSync(destination)) throw Object.assign(new Error('EEXIST: säkerhetskopian finns redan.'), {code:'EEXIST'});
  const temp = destination + '.' + randomUUID() + '.tmp';
  try {
    db.prepare('VACUUM INTO ?').run(temp);
    const copy = new DatabaseSync(temp, { readOnly: true });
    try {
      if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
          copy.prepare('PRAGMA application_id').get()?.application_id !== 0x46415354 ||
          !copy.prepare('SELECT generation FROM fastighet_meta WHERE singleton=1').get()) {
        throw Error('Säkerhetskopian kunde inte verifieras. Tidigare kopior behålls.');
      }
    } finally { copy.close(); }
    linkSync(temp, destination);
  } finally { if (existsSync(temp)) unlinkSync(temp); }
}
