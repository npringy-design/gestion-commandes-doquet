// Fermeture/masquage de page pendant une saisie : l'envoi réussit, aucune alerte « sauvegarde non confirmée »
// ne doit s'afficher. L'alerte n'apparaît que si l'envoi échoue vraiment (écriture locale d'abord, conservée).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const store = new Map();
globalThis.window = { localStorage: {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
} };

const tempDir = mkdtempSync(join(tmpdir(), 'gestion-flush-'));
const sourcePath = join(process.cwd(), 'src', 'utils', 'reliableSaveQueue.ts');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let source = readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n')
    .replace("import { CURRENT_SITE_ID } from '../constants';\n", '')
    .replace(/import \{[\s\S]*?\} from '\.\/supabase';\n/, '')
    .replace(/const APP_ENV = [^\n]*\n/, "const APP_ENV = 'test';\nconst CURRENT_SITE_ID = 'site';\n");
  source = `
const loadMetaFromSupabase = async () => [];
const loadOrderLineStates = async () => [];
const saveToSupabase = async (...args) => globalThis.__h.saveToSupabase(...args);
const deleteOrderLineState = async () => true;
const upsertOrderLineState = async (...args) => globalThis.__h.upsertOrderLineState(...args);
${source}`;
  const { outputText } = ts.transpileModule(source, {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  });
  const file = join(tempDir, 'queue.mjs');
  writeFileSync(file, outputText, 'utf8');
  const queue = await import(pathToFileURL(file).href);

  const record = () => ({ saved: [], pending: [], errors: [] });
  const callbacks = (log) => ({
    onSaved: (id) => log.saved.push(id),
    onPending: (id, ts, count, persisted) => log.pending.push({ id, persisted }),
    onError: (id, ts, reason) => log.errors.push({ id, reason }),
  });

  // 1. Envoi qui réussit, page masquée avant la fin du délai : confirmé, aucune alerte, file vide.
  globalThis.__h = { upsertOrderLineState: async (_id, _fields, ts) => { await wait(20); return ts; } };
  let log = record();
  queue.scheduleReliableOrderLineSave('p1', { stock: 58 }, '2026-12-15T10:00:00.000Z', callbacks(log), 5000);
  queue.flushReliablePendingSaves();
  assert.equal(queue.getReliablePendingSaveCount(), 1, 'écrit en local avant l’envoi (filet si la page se ferme)');
  await wait(80);
  assert.deepEqual(log.saved, ['order:p1'], 'envoi confirmé');
  assert.deepEqual(log.pending, [], 'aucune alerte « non confirmée » alors que l’envoi a réussi');
  assert.deepEqual(log.errors, []);
  assert.equal(queue.getReliablePendingSaveCount(), 0, 'file vidée après confirmation');

  // 2. Même chose pour app_state.
  globalThis.__h.saveToSupabase = async (_key, _value, ts) => { await wait(20); return ts; };
  log = record();
  queue.scheduleReliableAppStateSave('k', { a: 1 }, '2026-12-15T10:00:01.000Z', () => undefined, callbacks(log), 5000);
  queue.flushReliablePendingSaves();
  await wait(80);
  assert.deepEqual(log.saved, ['app:k']);
  assert.deepEqual(log.pending, []);
  assert.equal(queue.getReliablePendingSaveCount(), 0);

  // 3. Envoi qui échoue vraiment : alerte une seule fois, valeur gardée en local pour un nouvel essai.
  globalThis.__h.upsertOrderLineState = async () => null;
  log = record();
  queue.scheduleReliableOrderLineSave('p2', { stock: 8 }, '2026-12-15T10:00:02.000Z', callbacks(log), 5000);
  queue.flushReliablePendingSaves();
  await wait(40);
  assert.equal(log.pending.length, 1, 'une seule alerte quand l’envoi échoue');
  assert.equal(log.pending[0].persisted, true);
  assert.equal(queue.getReliablePendingSaveCount(), 1, 'valeur conservée pour le nouvel essai');
  console.log('Fermeture ou masquage de page : aucune fausse alerte quand l’envoi réussit.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
