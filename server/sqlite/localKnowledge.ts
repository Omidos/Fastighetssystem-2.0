import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, chmodSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';

export interface KnowledgeDocument {
  fileId: string;
  hash: string;
  name: string;
  propertyId: string;
  category: string;
  text: string;
  versionKey?: string;
}
export interface KnowledgeHit {
  fileId: string; hash: string; name: string; propertyId: string; category: string; excerpt: string;
}
export const hashContent = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** Derived, disposable index: never under the shared Fastighetssystem workspace or in a backup bundle. */
export function knowledgeDirectory(workspace: string, userId: string) {
  const base = process.platform === 'win32' ? join(homedir(), 'AppData', 'Local') : join(homedir(), '.local', 'share');
  const folder = resolve(base, 'Fastighetssystem', 'Knowledge', hashContent(resolve(workspace)), hashContent(userId));
  const rel = relative(resolve(workspace), folder);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel)) || /onedrive/i.test(folder)) {
    throw new Error('Kunskapsindex får inte ligga i Fastighetssystemets delade arbetsmapp eller OneDrive.');
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const actual = realpathSync(folder);
  const actualRelative = relative(resolve(workspace), actual);
  if (!actualRelative || (!actualRelative.startsWith('..') && !isAbsolute(actualRelative)) || /onedrive/i.test(actual)) throw new Error('Indexmappen är inte lokal.');
  if (process.platform !== 'win32') chmodSync(actual, 0o700);
  return actual;
}

export class LocalKnowledge {
  private db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    if (file !== ':memory:' && process.platform !== 'win32') chmodSync(file, 0o600);
    this.db.exec(`PRAGMA secure_delete = ON;
      CREATE VIRTUAL TABLE IF NOT EXISTS knowledge USING fts5(
        fileId UNINDEXED, hash UNINDEXED, name, propertyId UNINDEXED, category, text,
        tokenize = 'unicode61 remove_diacritics 2'
      );
      CREATE TABLE IF NOT EXISTS knowledge_versions(fileId TEXT PRIMARY KEY, versionKey TEXT NOT NULL, hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS watched_folders(path TEXT PRIMARY KEY, recursive INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS import_cache(path TEXT PRIMARY KEY, version TEXT NOT NULL, hash TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cache_expiry(path TEXT PRIMARY KEY, saved INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ignored_import(path TEXT NOT NULL, folder INTEGER NOT NULL, PRIMARY KEY(path,folder));`);
    // Apply a grace period to existing entries once. Never expire indexed documents.
    if (Number(this.db.prepare('PRAGMA user_version').get()?.user_version) === 0) {
      this.db.exec('INSERT OR IGNORE INTO cache_expiry SELECT path,unixepoch() FROM import_cache; PRAGMA user_version=1');
    }
    this.pruneCache();
  }
  private pruneCache() {
    const cutoff = Math.floor(Date.now()/1000) - 30*86400;
    if (!this.db.prepare('SELECT 1 FROM cache_expiry WHERE saved < ? LIMIT 1').get(cutoff)) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM import_cache WHERE path IN (SELECT path FROM cache_expiry WHERE saved < ?)').run(cutoff);
      this.db.prepare('DELETE FROM cache_expiry WHERE saved < ?').run(cutoff);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
  watchFolder(path: string, recursive: boolean) {
    this.db.prepare('INSERT OR REPLACE INTO watched_folders VALUES (?,?)').run(path, recursive ? 1 : 0);
  }
  watchedFolders(): Array<{path: string; recursive: number}> {
    return this.db.prepare('SELECT path, recursive FROM watched_folders ORDER BY path').all() as Array<{path: string; recursive: number}>;
  }
  importCache(path: string, version: string): {hash:string;text:string;source:'pdf_text'|'ocr'} | undefined {
    return this.db.prepare('SELECT hash,text,source FROM import_cache WHERE path=? AND version=?').get(path,version) as {hash:string;text:string;source:'pdf_text'|'ocr'}|undefined;
  }
  saveImportCache(path:string, version:string, hash:string, text:string, source:'pdf_text'|'ocr') {
    if (!/^[a-f0-9]{64}$/.test(hash) || text.length>2000000) throw new Error('Ogiltigt analysunderlag.');
    this.db.prepare('INSERT OR REPLACE INTO cache_expiry VALUES(?,unixepoch())').run(path);
    this.db.prepare('INSERT OR REPLACE INTO import_cache VALUES(?,?,?,?,?)').run(path,version,hash,text,source);
  }
  ignoredImports(): Array<{path:string;folder:number}> { return this.db.prepare('SELECT path,folder FROM ignored_import').all() as Array<{path:string;folder:number}>; }
  setImportIgnored(path:string, folder:boolean, ignored:boolean) {
    if(ignored) {
      this.db.prepare('INSERT OR IGNORE INTO ignored_import VALUES(?,?)').run(path,folder?1:0);
      if(!folder) this.db.prepare('DELETE FROM import_cache WHERE path=?').run(path);
    } else this.db.prepare('DELETE FROM ignored_import WHERE path=? AND folder=?').run(path,folder?1:0);
  }
  forgetFolder(path: string) { this.db.prepare('DELETE FROM watched_folders WHERE path=?').run(path); }
  versions(): Map<string, { versionKey: string; hash: string }> {
    const rows = this.db.prepare('SELECT * FROM knowledge_versions').all() as unknown as Array<{fileId: string; versionKey: string; hash: string}>;
    return new Map(rows.map(row => [row.fileId, row]));
  }
  remove(fileId: string) {
    this.db.prepare('DELETE FROM knowledge WHERE fileId = ?').run(fileId);
    this.db.prepare('DELETE FROM knowledge_versions WHERE fileId = ?').run(fileId);
  }
  prune(valid: ReadonlySet<string>) {
    const ids = this.db.prepare('SELECT DISTINCT fileId FROM knowledge').all() as Array<{fileId: string}>;
    for (const {fileId} of ids) if (!valid.has(fileId)) this.remove(fileId);
  }
  put(doc: KnowledgeDocument) {
    if (!/^[a-f0-9]{64}$/.test(doc.hash) || doc.text.length > 2000000) throw new Error('Ogiltig dokumentversion eller för lång text.');
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM knowledge WHERE fileId = ?').run(doc.fileId);
      this.db.prepare('INSERT INTO knowledge VALUES (?, ?, ?, ?, ?, ?)').run(doc.fileId, doc.hash, doc.name, doc.propertyId, doc.category, doc.text);
      this.db.prepare('INSERT OR REPLACE INTO knowledge_versions VALUES (?, ?, ?)').run(doc.fileId, doc.versionKey || '', doc.hash);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  search(question: string): KnowledgeHit[] {
    const words = [...new Set(question.toLocaleLowerCase('sv-SE').match(/[\p{L}\p{N}]+/gu) || [])];
    const stopWords = new Set(['vad','vilka','vilken','vilket','är','har','och','i','på','av','för','om','en','ett','den','det','de','som','finns','med','till','kan','jag','du']);
    const relevant = words.filter(word => !stopWords.has(word));
    const terms = (relevant.length ? relevant : words).slice(0, 20);
    if (!terms.length) return [];
    const query = terms.map(term => '"' + term + '"').join(' OR ');
    return this.db.prepare(`SELECT fileId, hash, name, propertyId, category,
      snippet(knowledge, 5, '', '', ' … ', 32) AS excerpt
      FROM knowledge WHERE knowledge MATCH ? ORDER BY rank LIMIT 30`).all(query) as unknown as KnowledgeHit[];
  }
}

export function importFileVersion(file:{sizeBytes:number;modifiedAt:string}) {return file.sizeBytes+':'+file.modifiedAt;}
export function ignoredImportRule(path:string,rules:Array<{path:string;folder:number}>) {
  const clean=(p:string)=>process.platform==='win32'?p.replace(/\\/g,'/').toLowerCase():p.replace(/\\/g,'/');
  return rules.find(r=>r.folder ? clean(path).startsWith(clean(r.path)+'/') : clean(path)===clean(r.path));
}
