import { existsSync } from 'node:fs';
import { sqliteDbFile, sqliteRoot, snapshotLocalSqlite } from './localRuntime';

const root = sqliteRoot();
if (!root) throw new Error('Fastighetssystem SQLite behöver en lokal startmapp.');
if (existsSync(sqliteDbFile(root))) {
  snapshotLocalSqlite(root, 'fore-uppdatering');
  console.log('En lokal SQLite-säkerhetskopia skapades.');
} else console.log('Det finns ännu ingen databas att säkerhetskopiera.');
