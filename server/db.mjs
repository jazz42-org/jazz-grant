// Un solo file SQLite per tutto JazzGrant. Ogni modulo crea le sue tabelle con schema().
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATI = process.env.JG_DATI || path.join(ROOT, 'dati');
fs.mkdirSync(DATI, { recursive: true });

export const db = new DatabaseSync(process.env.JG_DB || path.join(DATI, 'jazzgrant.db'), { timeout: 5000 }); // se un altro processo lo sta usando si aspetta, fino a 5 secondi
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

export const schema = sql => db.exec(sql);
export const tutti = (sql, ...p) => db.prepare(sql).all(...p);
export const uno = (sql, ...p) => db.prepare(sql).get(...p);
export const esegui = (sql, ...p) => db.prepare(sql).run(...p);

// Le colonne JSON si leggono e scrivono come oggetti.
export const json = v => (v == null ? null : JSON.stringify(v));
export const daJson = (v, vuoto = null) => { try { return v ? JSON.parse(v) : vuoto; } catch { return vuoto; } };

export const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
export const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'senza-nome';
