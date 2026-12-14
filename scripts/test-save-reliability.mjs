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
  assert.match(pageSource, /!canEditByRole && \(/, 'Le message de lecture seule reste lié au rôle, pas au chargement');
  assert.equal((pageSource.match(/canEdit=\{canEdit\}/g) ?? []).length >= 3, true, 'La liste, la conversion et la fiche reçoivent le même canEdit');
  const reviewSource = read('src', 'components', 'RatiosReviewPanel.tsx');
  assert.match(reviewSource, /!keyboardEnabled \|\| !canEdit/, 'Entrée ne valide rien pendant le chargement');
  assert.match(reviewSource, /disabled=\{!canEdit/, 'Les boutons de la liste sont désactivés');
  const panelSource = read('src', 'components', 'RatioProductPanel.tsx');
  assert.match(panelSource, /const editable = canEdit && rowState !== 'legacyFrozen';/, 'La fiche produit suit canEdit');
  assert.match(panelSource, /offTemplate && canEdit/, 'La suppression suit canEdit');

  // Toutes les pages qui écrivent : même blocage, posé une seule fois dans AppRouter.
  const gateModel = await compile(read('src', 'components', 'cloudLoadingGateModel.ts'), 'cloudLoadingGateModel');
  ['order_template', 'prep_sheet', 'prep_ratios', 'take_rate', 'take_rate_sheet', 'supplier_settings', 'ratios',
    'cost_analysis', 'stats', 'daily_forecast', 'domafrais_bof', 'doquet'].forEach(view => {
    assert.equal(gateModel.isCloudLoadingGateActive(view, false), true, `${view} : saisie bloquée pendant le chargement`);
    assert.equal(gateModel.isCloudLoadingGateActive(view, true), false, `${view} : saisie libre une fois chargé`);
  });
  ['home', 'admin_dashboard', 'tutorials', 'suppliers', 'user_management'].forEach(view => {
    assert.equal(gateModel.isCloudLoadingGateActive(view, false), false, `${view} : aucune saisie à bloquer`);
  });
  assert.match(gateModel.CLOUD_LOADING_MESSAGE, /^Chargement…/, 'Message « Chargement… »');
  const routerSource = read('src', 'components', 'AppRouter.tsx');
  assert.match(routerSource, /isCloudLoadingGateActive\(String\(view\), state\.supabaseLoaded\)/, 'Le blocage lit le chargement cloud partagé');
  assert.match(routerSource, /<div inert=\{cloudLoadingGate \|\| undefined\}/, 'La page entière (champs et boutons) est inerte pendant le chargement');
  assert.match(routerSource, /\{CLOUD_LOADING_MESSAGE\}/, 'Le message « Chargement… » est affiché');
  assert.match(routerSource, /Même élément avant et après le chargement/, 'La page n’est pas remontée à la fin du chargement');

  // ---- 3. Suppression fiable ------------------------------------------------------------------
  const persistenceModel = await compile(read('src', 'hooks', 'ratioProductPersistenceModel.ts'), 'ratioProductPersistenceModel');
  let queueSource = read('src', 'utils', 'reliableSaveQueue.ts')
    .replace("import { CURRENT_SITE_ID } from '../constants';\n", '')
    .replace(/import \{[\s\S]*?\} from '\.\/supabase';\n/, '')
    .replace(
      /const APP_ENV = [^\n]*\nconst STORAGE_KEY = [^\n]*/,
      "const APP_ENV = 'staging';\nconst CURRENT_SITE_ID = 'site-test';\nconst STORAGE_KEY = `gestion-commandes:pending-saves:v1:${APP_ENV}:${CURRENT_SITE_ID}`;",
    );
  const harness = { saveResult: null, saved: [], deleteResult: false, deleted: [] };
  globalThis.__harness = harness;
  queueSource = `
const loadMetaFromSupabase = async () => [];
const loadOrderLineStates = async () => [];
const saveToSupabase = async (...args) => { globalThis.__harness.saved.push(args); return globalThis.__harness.saveResult; };
const upsertOrderLineState = async () => null;
const deleteOrderLineState = async (...args) => { globalThis.__harness.deleted.push(args); return globalThis.__harness.deleteResult; };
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

  // Suppression d'une ligne de commande : échec puis réussite au nouvel essai, sans orpheline.
  const lineEvents = [];
  const lineCallbacks = {
    onSaved: (id) => lineEvents.push(['saved', id]),
    onPending: (id) => lineEvents.push(['pending', id]),
    onError: (id, _ts, reason) => lineEvents.push(['error', id, reason]),
  };
  // Une quantité encore planifiée pour ce produit ne doit pas recréer la ligne après suppression.
  queue.scheduleReliableOrderLineSave('p9', { stock: 3 }, '2026-12-15T11:00:00.000Z', {}, 50);
  harness.deleteResult = false;
  await queue.scheduleReliableOrderLineDelete('p9', '2026-12-15T11:00:01.000Z', lineCallbacks);
  assert.deepEqual(lineEvents, [['pending', 'order-delete:p9']], 'Suppression échouée : en attente, pas de perte');
  assert.equal(queue.getReliablePendingSaveCount(), 1, 'La suppression reste dans la file');
  assert.equal(queue.hasUnsavedReliableChanges(), true, 'Alerte de fermeture tant que la ligne n’est pas supprimée en base');
  await delay(120);
  assert.equal(queue.getReliablePendingSaveCount(), 1, 'La quantité planifiée a été annulée (elle recréerait la ligne)');
  assert.equal(harness.deleted.length, 1);

  harness.deleteResult = true;
  const retryResult = await queue.retryReliablePendingSaves();
  assert.equal(retryResult.saved, 1, 'Le nouvel essai supprime la ligne en base');
  assert.equal(retryResult.pending, 0, 'File vide : plus de ligne orpheline possible');
  assert.equal(harness.deleted.length, 2);
  assert.deepEqual(harness.deleted[1], ['p9']);
  assert.equal(queue.hasUnsavedReliableChanges(), false);

  // Suppression réussie du premier coup : rien ne reste dans la file.
  lineEvents.length = 0;
  await queue.scheduleReliableOrderLineDelete('p10', '2026-12-15T11:05:00.000Z', lineCallbacks);
  assert.deepEqual(lineEvents, [['saved', 'order-delete:p10']]);
  assert.equal(queue.getReliablePendingSaveCount(), 0);

  const orderSyncSource = read('src', 'hooks', 'useOrderLineSync.ts');
  assert.doesNotMatch(orderSyncSource, /void deleteOrderLineState\(/, 'Plus d’envoi direct sans file');
  assert.match(orderSyncSource, /scheduleReliableOrderLineDelete\(productId, ts,/, 'La suppression de ligne passe par la file');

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
