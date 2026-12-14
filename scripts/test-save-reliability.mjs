// Lot « fiabilité de la sauvegarde » :
//  1. la file retente seule toutes les 30 s tant qu'elle n'est pas vide (sans événement de connexion),
//     le message « en attente » reste affiché pendant les essais, avertissement à la fermeture ;
//  2. aucun geste de Calcul vente ratio pendant le chargement depuis le cloud ;
//  3. un produit supprimé ne réapparaît pas si le marqueur de suppression a échoué puis réussi au nouvel essai.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-save-reliability-'));

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}
globalThis.window = { localStorage: new MemoryStorage() };

const compile = async (source, name) => {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  const path = join(tempDir, `${name}.mjs`);
  writeFileSync(path, outputText, 'utf8');
  return import(pathToFileURL(path).href);
};

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  // ---- 1. Nouvel essai automatique ------------------------------------------------------------
  const retryModel = await compile(read('src', 'hooks', 'pendingSaveRetryModel.ts'), 'pendingSaveRetryModel');
  assert.equal(retryModel.PENDING_SAVE_RETRY_INTERVAL_MS, 30000, 'Nouvel essai toutes les 30 secondes');

  let pendingCount = 2;
  let retries = 0;
  let tick = null;
  let cleared = false;
  const stop = retryModel.startPendingSaveRetryLoop({
    getPendingCount: () => pendingCount,
    retry: () => { retries += 1; },
    setTimer: (callback, ms) => { assert.equal(ms, 30000); tick = callback; return 'timer'; },
    clearTimer: (timer) => { assert.equal(timer, 'timer'); cleared = true; },
  });
  tick(); tick();
  assert.equal(retries, 2, 'File non vide : un essai à chaque intervalle, sans aucun événement de connexion');
  pendingCount = 0;
  tick();
  assert.equal(retries, 2, 'File vide : plus aucun essai');
  stop();
  assert.equal(cleared, true, 'La boucle est arrêtée au démontage');

  const coordinatorSource = read('src', 'hooks', 'useCloudHydrationCoordinator.ts');
  assert.match(coordinatorSource, /startPendingSaveRetryLoop\(\{\s*getPendingCount: getReliablePendingSaveCount,\s*retry: retryQueuedSaves,/, 'La reprise automatique est branchée sur la file réelle');
  assert.match(coordinatorSource, /addEventListener\('online'/, 'Le retour de connexion reste un déclencheur');

  const lifecycleSource = read('src', 'hooks', 'useReliableSaveLifecycle.ts');
  assert.match(lifecycleSource, /setSyncStatus\('pending'\);\s*\n\s*\n?\s*try \{/, 'Pendant un nouvel essai, le message « en attente » reste affiché');
  assert.doesNotMatch(lifecycleSource, /clearSyncTimer\(\);\s*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*setSyncStatus\('saving'\)/, 'Pas de passage à « en cours » pendant un nouvel essai');
  assert.match(lifecycleSource, /addEventListener\('beforeunload'/, 'Avertissement à la fermeture de l’onglet');

  let prevented = 0;
  const event = { preventDefault: () => { prevented += 1; }, returnValue: undefined };
  let unsaved = true;
  const handler = retryModel.createBeforeUnloadHandler(() => unsaved);
  assert.equal(handler(event), 'Des modifications ne sont pas encore enregistrées');
  assert.equal(prevented, 1, 'File non vide : la fermeture demande confirmation');
  assert.equal(event.returnValue, 'Des modifications ne sont pas encore enregistrées');
  unsaved = false;
  assert.equal(handler(event), undefined);
  assert.equal(prevented, 1, 'File vide : aucune alerte');

  // ---- 2. Aucun geste pendant le chargement ---------------------------------------------------
  const pageSource = read('src', 'pages', 'RatiosPage.tsx');
  assert.match(pageSource, /const cloudLoading = !state\.supabaseLoaded;/, 'Le chargement cloud est lu depuis l’état partagé');
  assert.match(pageSource, /const canEdit = canEditByRole && !cloudLoading;/, 'Les actions sont désactivées pendant le chargement');
  assert.match(pageSource, /Chargement…/, 'Indicateur « Chargement… »');
  assert.match(pageSource, /!canEditByRole && \(/, 'Le message de lecture seule reste lié au rôle, pas au chargement');
  assert.equal((pageSource.match(/canEdit=\{canEdit\}/g) ?? []).length >= 3, true, 'La liste, la conversion et la fiche reçoivent le même canEdit');
  const reviewSource = read('src', 'components', 'RatiosReviewPanel.tsx');
  assert.match(reviewSource, /!keyboardEnabled \|\| !canEdit/, 'Entrée ne valide rien pendant le chargement');
  assert.match(reviewSource, /disabled=\{!canEdit/, 'Les boutons de la liste sont désactivés');
  const panelSource = read('src', 'components', 'RatioProductPanel.tsx');
  assert.match(panelSource, /const editable = canEdit && rowState !== 'legacyFrozen';/, 'La fiche produit suit canEdit');
  assert.match(panelSource, /offTemplate && canEdit/, 'La suppression suit canEdit');

  // ---- 3. Suppression fiable ------------------------------------------------------------------
  const persistenceModel = await compile(read('src', 'hooks', 'ratioProductPersistenceModel.ts'), 'ratioProductPersistenceModel');
  let queueSource = read('src', 'utils', 'reliableSaveQueue.ts')
    .replace("import { CURRENT_SITE_ID } from '../constants';\n", '')
    .replace(/import \{[\s\S]*?\} from '\.\/supabase';\n/, '')
    .replace(
      /const APP_ENV = [^\n]*\nconst STORAGE_KEY = [^\n]*/,
      "const APP_ENV = 'staging';\nconst CURRENT_SITE_ID = 'site-test';\nconst STORAGE_KEY = `gestion-commandes:pending-saves:v1:${APP_ENV}:${CURRENT_SITE_ID}`;",
    );
  const harness = { saveResult: null, saved: [] };
  globalThis.__harness = harness;
  queueSource = `
const loadMetaFromSupabase = async () => [];
const loadOrderLineStates = async () => [];
const saveToSupabase = async (...args) => { globalThis.__harness.saved.push(args); return globalThis.__harness.saveResult; };
const upsertOrderLineState = async () => null;
${queueSource}`;
  const queue = await compile(queueSource, 'reliableSaveQueue');

  const key = persistenceModel.getRatioProductStateKey('p1');
  const tombstone = persistenceModel.createRatioProductTombstone('p1');
  const idsFromQueue = () => persistenceModel.getDeletedRatioProductIdsFromPending(queue.getPendingAppStateEntries());

  assert.deepEqual(idsFromQueue(), [], 'Rien en attente au départ');
  assert.equal(queue.hasUnsavedReliableChanges(), false);

  // Le marqueur de suppression échoue (Supabase injoignable) : il reste dans la file.
  harness.saveResult = null;
  queue.scheduleReliableAppStateSave(key, tombstone, '2026-12-15T10:00:00.000Z', () => undefined, {}, 0);
  assert.equal(queue.hasUnsavedReliableChanges(), true, 'Écriture planifiée : alerte de fermeture');
  await delay(20);
  assert.equal(queue.getReliablePendingSaveCount(), 1, 'Le marqueur échoué reste dans la file');
  assert.equal(queue.hasUnsavedReliableChanges(), true, 'File non vide : alerte de fermeture');
  assert.deepEqual(idsFromQueue(), ['p1'], 'Après un rechargement, le produit supprimé est reconstruit comme supprimé (il ne réapparaît pas)');

  // Un autre état en attente n'est jamais pris pour une suppression.
  queue.scheduleReliableAppStateSave('covers', { monday: 1 }, '2026-12-15T10:00:01.000Z', () => undefined, {}, 0);
  await delay(20);
  assert.deepEqual(idsFromQueue(), ['p1'], 'Seuls les marqueurs de suppression comptent');

  // Nouvel essai réussi : la file se vide, la liste reconstruite aussi.
  harness.saveResult = '2026-12-15T10:05:00.000Z';
  const result = await queue.retryReliablePendingSaves();
  assert.equal(result.pending, 0, 'Le nouvel essai vide la file');
  assert.deepEqual(idsFromQueue(), [], 'Marqueur confirmé : plus rien en attente');
  assert.equal(queue.hasUnsavedReliableChanges(), false, 'Plus d’alerte de fermeture');

  const appStateSource = read('src', 'hooks', 'useAppState.ts');
  assert.match(
    appStateSource,
    /useState<string\[\]>\(\(\) => getDeletedRatioProductIdsFromPending\(getPendingAppStateEntries\(\)\)\)/,
    'La liste des produits supprimés est reconstruite depuis la file au démarrage',
  );

  console.log('Fiabilité de la sauvegarde : nouvel essai automatique, chargement et suppression OK.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
