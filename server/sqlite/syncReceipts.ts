import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

// Local only. No document text, field values, or author names belong in this index.
export class SyncReceipts {
  private readonly file: string;
  readonly ids = new Set<string>();
  readonly fields = new Map<string, string>();
  private readonly pending = new Set<string>();
  private readonly updated = new Map<string, string>();

  constructor(file: string, legacy: string[]) {
    this.file = file;
    if (existsSync(file)) {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        for (const row of db.prepare('SELECT id FROM receipts').iterate()) this.ids.add(String(row.id));
        for (const row of db.prepare('SELECT field,stamp FROM clocks').iterate()) {
          this.fields.set(String(row.field), String(row.stamp));
        }
      } finally { db.close(); }
    }
    for (const id of legacy) this.add(id);
  }

  add(id: string) {
    if (this.ids.has(id)) return;
    this.ids.add(id);
    this.pending.add(id);
  }

  track(field: string, stamp: string) {
    if (stamp <= (this.fields.get(field) || '')) return;
    this.fields.set(field, stamp);
    this.updated.set(field, stamp);
  }

  flush() {
    if (!this.pending.size && !this.updated.size) return;
    const db = new DatabaseSync(this.file);
    try {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS clocks(field TEXT PRIMARY KEY,stamp TEXT NOT NULL) WITHOUT ROWID;`);
      const add = db.prepare('INSERT OR IGNORE INTO receipts VALUES (?)');
      const set = db.prepare('INSERT OR REPLACE INTO clocks VALUES (?,?)');
      for (const id of this.pending) add.run(id);
      for (const [field, stamp] of this.updated) set.run(field, stamp);
      db.exec('COMMIT');
      this.pending.clear();
      this.updated.clear();
    } finally { db.close(); }
  }
}
