// Vérification avant enregistrement d'une trame : plan unique, produits reliés intacts, premier import,
// journal écrit avant toute modification. Exemples fictifs uniquement.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';

const { modules, tempDir } = await loadOrderTemplateModules([
  'ratioImportNames',
  'templateHistoryTransfer',
  'orderTemplateCatalog',
  'orderTemplateProductMatching',
  'orderTemplateImportDiff',
  'orderTemplateImportReview',
  'orderTemplateImportPlan',
  'orderTemplateImportJournal',
]);
try {
  const { matchImportLines } = modules.orderTemplateProductMatching;
  const { resolveLineLinks, acceptPreselectedProposals } = modules.orderTemplateImportDiff;
  const { computeImportReview, orderFirstImportRows, getUnlinkedProductIds } = modules.orderTemplateImportReview;
  const { buildImportPlan } = modules.orderTemplateImportPlan;
  const { buildImportJournal, commitImportPlan, getImportJournalKey } = modules.orderTemplateImportJournal;
  const { mergeTemplateProductChanges } = modules.orderTemplateCatalog;

  const product = (id, name, extra = {}) => ({
    id, supplierId: 'frais', name, searchName: name, storageUnit: 'Kg', packagingUnit: 'carton x 5', packaging: 5,
    defaultMargin: 0.3, salesHistory: { '2026-11': 12 }, ratioSnapshots: { '2026-10': { ratio: 1.5 } }, ...extra,
  });
  const lineOf = (article, code, storageUnit = 'Kg', packagingUnit = 'carton x 5') => ({ article, code, storageUnit, packagingUnit });
  let counter = 0;
  const makeProductId = () => `new-${++counter}`;
  const makeRowId = (index) => `row-${index}`;

  // 1. Premier import d'un fournisseur saisi à la main : aucun produit existant retiré sans action.
  {
    const products = [product('p1', 'farine t55'), product('p2', 'sucre glace'), product('p3', 'levure sèche')];
    const lines = [lineOf('Farine T55 sac 25 kg', 'F1'), lineOf('Sucre glace boîte 1 kg', 'S1'), lineOf('Chocolat noir 70 %', 'C1')];
    const matches = matchImportLines(lines, { products: products.map(({ id, name, searchName }) => ({ id, name, searchName })), rows: [] }, { mode: 'first' }).matches;
    const input = { lines, matches, decisions: acceptPreselectedProposals(matches, {}), keepDecisions: {}, mode: 'first', supplierProducts: products };
    const view = computeImportReview(input);
    // Une ligne sans correspondance ne devient pas un nouveau produit en silence tant qu'il reste des produits non reliés.
    assert.ok(matches.every((match) => match.level !== 'none'), 'Premier import : pas de « nouveau produit » silencieux');
    assert.ok(view.missingAnswers >= 0);
    // Tout répondre : « Chocolat » est un nouveau produit, le reste est relié ou gardé.
    const decisions = { ...input.decisions };
    matches.forEach((match) => { if (decisions[match.lineIndex] === undefined) decisions[match.lineIndex] = { kind: 'new' }; });
    const answered = computeImportReview({ ...input, decisions });
    assert.equal(answered.missingAnswers, 0);
    assert.ok(answered.diff.removed.every((item) => item.kept), 'Premier import : un produit existant sans correspondance est gardé par défaut');
    const built = buildImportPlan({
      supplierId: 'frais', lines, links: answered.links, products, keptProductIds: answered.keptProductIds, makeProductId, makeRowId,
    });
    assert.equal(built.ok, true);
    assert.deepEqual(built.plan.removedProductIds, [], 'Aucun produit existant n’est retiré sans action de l’utilisateur');
    assert.ok(built.plan.result.linkedRows.some((row) => row.productId === 'p3'), 'Le produit gardé reste dans la trame');
  }

  // 2. Produit relié : mêmes identifiant, historique, ratio, stock et searchName ; unités identiques = aucune écriture.
  {
    const p1 = product('p1', 'beurre doux', { searchName: 'Beurre doux plaquette 250 g' });
    const products = [p1, product('p2', 'creme')];
    const lines = [lineOf('Beurre doux plaquette 250 g', 'B1', 'au Kg', 'Carton x 5'), lineOf('Crème 35 %', 'C1', 'Kg', 'carton x 5')];
    const links = [{ kind: 'product', productId: 'p1' }, { kind: 'product', productId: 'p2' }];
    const built = buildImportPlan({ supplierId: 'frais', lines, links, products, keptProductIds: [], makeProductId, makeRowId });
    assert.equal(built.ok, true);
    assert.deepEqual(built.plan.result.updates, [], '« Kg » et « au Kg » ne sont pas une modification : produit non réécrit');
    assert.deepEqual(built.plan.createdProductIds, []);
    const merged = mergeTemplateProductChanges({ products, updates: built.plan.result.updates, creations: [], removals: [], supplierId: 'frais' });
    assert.deepEqual(merged, products, 'Produits reliés strictement inchangés');
    // Une vraie modification d'unité ne touche que les unités.
    const changed = buildImportPlan({
      supplierId: 'frais', lines: [lineOf('Beurre doux plaquette 250 g', 'B1', 'plaquette', 'carton x 5')],
      links: [{ kind: 'product', productId: 'p1' }], products: [p1], keptProductIds: [], makeProductId, makeRowId,
    });
    const after = mergeTemplateProductChanges({ products: [p1], updates: changed.plan.result.updates, creations: [], removals: [], supplierId: 'frais' })[0];
    assert.equal(after.id, 'p1');
    assert.equal(after.storageUnit, 'plaquette');
    assert.deepEqual(after.salesHistory, p1.salesHistory);
    assert.deepEqual(after.ratioSnapshots, p1.ratioSnapshots);
    assert.equal(after.searchName, p1.searchName, 'searchName inchangé');
    assert.equal(after.name, p1.name);
    // Une unité absente du PDF ne vide jamais celle du produit.
    const blank = buildImportPlan({
      supplierId: 'frais', lines: [{ article: 'Beurre doux plaquette 250 g', code: 'B1', storageUnit: '', packagingUnit: '' }],
      links: [{ kind: 'product', productId: 'p1' }], products: [p1], keptProductIds: [], makeProductId, makeRowId,
    });
    assert.deepEqual(blank.plan.result.updates, []);
  }

  // 3. Import identique deux fois : au second, 0 nouveau, 0 modifié, 0 retiré.
  {
    const lines = [lineOf('Farine T55 sac 25 kg', 'F1'), lineOf('Sucre glace 1 kg', 'S1', 'sac', 'carton x 10'), lineOf('Levure fraîche 500 g', 'L1', 'pièce', 'colis')];
    let products = [];
    let savedRows = undefined;
    const runImport = () => {
      const mode = savedRows && savedRows.length > 0 ? 'reimport' : 'first';
      const supplierProducts = products.filter((item) => item.supplierId === 'frais');
      const matches = matchImportLines(lines, {
        products: supplierProducts.map(({ id, name, searchName }) => ({ id, name, searchName })),
        rows: savedRows ?? [],
      }, { mode }).matches;
      const view = computeImportReview({ lines, matches, decisions: acceptPreselectedProposals(matches, {}), keepDecisions: {}, mode, supplierProducts });
      return { matches, view };
    };
    // Premier import : tout est nouveau (aucun produit existant).
    const first = runImport();
    assert.equal(first.view.missingAnswers, 0);
    assert.equal(first.view.diff.added.length, 3);
    const plan1 = buildImportPlan({ supplierId: 'frais', lines, links: first.view.links, products, keptProductIds: [], makeProductId, makeRowId });
    assert.equal(plan1.ok, true);
    products = mergeTemplateProductChanges({ products, updates: plan1.plan.result.updates, creations: plan1.plan.result.creations, removals: plan1.plan.result.removals, supplierId: 'frais' });
    savedRows = plan1.plan.result.linkedRows;
    // Second import du même PDF.
    const second = runImport();
    assert.equal(second.view.missingAnswers, 0);
    assert.equal(second.view.diff.added.length, 0, '0 nouveau');
    assert.equal(second.view.diff.modified.length, 0, '0 modifié');
    assert.equal(second.view.diff.removed.length, 0, '0 retiré');
    assert.equal(second.view.diff.unchangedCount, 3);
    const plan2 = buildImportPlan({ supplierId: 'frais', lines, links: second.view.links, products, keptProductIds: [], makeProductId, makeRowId });
    assert.deepEqual([plan2.plan.createdProductIds, plan2.plan.modifiedProductIds, plan2.plan.removedProductIds], [[], [], []]);
  }

  // 4. Deux lignes reliées au même produit : bloqué, jamais écarté en silence.
  {
    const products = [product('p1', 'farine')];
    const links = [{ kind: 'product', productId: 'p1' }, { kind: 'product', productId: 'p1' }];
    const lines = [lineOf('Farine A', 'A'), lineOf('Farine B', 'B')];
    const blocked = buildImportPlan({ supplierId: 'frais', lines, links, products, keptProductIds: [], makeProductId, makeRowId });
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.blocked.duplicateProductIds, ['p1']);
    const matches = [
      { lineIndex: 0, level: 'toConfirm', candidates: [], reasons: [] },
      { lineIndex: 1, level: 'toConfirm', candidates: [], reasons: [] },
    ];
    const view = computeImportReview({ lines, matches, decisions: { 0: links[0], 1: links[1] }, keepDecisions: {}, mode: 'reimport', supplierProducts: products });
    assert.equal(view.missingAnswers, 1, 'Le produit en double compte comme une réponse manquante');
    // Question ouverte : bloqué aussi.
    const open = buildImportPlan({ supplierId: 'frais', lines, links: [undefined, { kind: 'new' }], products, keptProductIds: [], makeProductId, makeRowId });
    assert.equal(open.ok, false);
    assert.deepEqual(open.blocked.unresolvedLineIndexes, [0]);
  }

  // 5. Journal : écrit avant toute modification ; s'il échoue, rien n'est modifié.
  {
    const products = [product('p1', 'farine'), product('p2', 'sucre')];
    const lines = [lineOf('Farine', 'F', 'sac', 'carton x 5')];
    const built = buildImportPlan({ supplierId: 'frais', lines, links: [{ kind: 'product', productId: 'p1' }], products, keptProductIds: [], makeProductId, makeRowId });
    assert.deepEqual(built.plan.removedProductIds, ['p2']);
    const journal = buildImportJournal({
      plan: built.plan, products, previousRows: [{ id: 'r', article: 'Farine', storageUnit: 'Kg', packagingUnit: 'carton x 5', productId: 'p1' }],
      orderLineStates: { p1: { stock: 4, packaging: 5 }, p2: { stock: 9 } }, importedAt: '2026-12-16T10:00:00.000Z',
    });
    assert.equal(journal.touchedProducts.length, 2, 'Produit modifié et produit retiré copiés en entier');
    assert.deepEqual(journal.touchedProducts[0].salesHistory, products[0].salesHistory);
    assert.deepEqual(journal.orderStates.p2, { stock: 9 });
    assert.deepEqual(journal.supplierProductOrder, ['p1', 'p2']);
    assert.equal(getImportJournalKey('frais'), 'orderTemplateImportBackup:frais');

    const calls = [];
    const effects = {
      applyProducts: () => calls.push('produits'),
      applyOrderLines: () => calls.push('états'),
      saveTemplate: () => calls.push('trame'),
      openNewProducts: () => calls.push('ouvrir'),
      rememberColumnRoles: () => calls.push('rôles'),
    };
    // Écriture du journal refusée : rien n'est modifié.
    const failed = await commitImportPlan({ journal, writeJournal: async () => null, effects });
    assert.equal(failed.ok, false);
    assert.equal(failed.stage, 'journal');
    assert.deepEqual(calls, [], 'Échec du journal : aucune modification');
    const thrown = await commitImportPlan({ journal, writeJournal: async () => { throw new Error('réseau'); }, effects });
    assert.equal(thrown.stage, 'journal');
    assert.deepEqual(calls, []);
    // Succès : journal d'abord, puis les modifications dans l'ordre.
    const order = [];
    const ok = await commitImportPlan({
      journal,
      writeJournal: async (key, value, ts) => { order.push('journal'); assert.equal(key, 'orderTemplateImportBackup:frais'); return ts; },
      effects: { ...effects, applyProducts: () => order.push('produits'), applyOrderLines: () => order.push('états'), saveTemplate: () => order.push('trame'), openNewProducts: () => order.push('ouvrir'), rememberColumnRoles: () => order.push('rôles') },
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(order, ['journal', 'produits', 'états', 'trame', 'ouvrir', 'rôles']);
    // Échec en cours d'enregistrement : signalé, jamais un succès.
    const broken = await commitImportPlan({
      journal, writeJournal: async (key, value, ts) => ts,
      effects: { ...effects, saveTemplate: () => { throw new Error('écriture refusée'); } },
    });
    assert.equal(broken.ok, false);
    assert.equal(broken.stage, 'apply');
    assert.equal(broken.step, 'trame');
  }

  // 6. Annuler : le calcul de la vérification n'écrit rien (modules purs, aucun effet).
  {
    const products = [product('p1', 'farine')];
    const before = JSON.stringify(products);
    const lines = [lineOf('Farine', 'F')];
    const matches = matchImportLines(lines, { products: [{ id: 'p1', name: 'farine', searchName: 'farine' }], rows: [] }, { mode: 'first' }).matches;
    computeImportReview({ lines, matches, decisions: {}, keepDecisions: {}, mode: 'first', supplierProducts: products });
    orderFirstImportRows(matches);
    getUnlinkedProductIds([{ kind: 'new' }], products);
    assert.equal(JSON.stringify(products), before, 'Annuler ou quitter : rien n’est modifié');
  }

  // 7. Ordre du tableau du premier import : sans proposition d'abord, « sûrs » comptés.
  {
    const matches = [
      { lineIndex: 0, level: 'sure', candidates: [], reasons: [], preselectedProductId: 'a' },
      { lineIndex: 1, level: 'none', candidates: [], reasons: [] },
      { lineIndex: 2, level: 'probable', candidates: [], reasons: [], preselectedProductId: 'b' },
      { lineIndex: 3, level: 'toConfirm', candidates: [], reasons: [], preselectedProductId: 'c' },
      { lineIndex: 4, level: 'toConfirm', candidates: [], reasons: [] },
    ];
    const ordered = orderFirstImportRows(matches);
    assert.deepEqual(ordered.rows.map((match) => match.lineIndex), [4, 3, 2, 1]);
    assert.equal(ordered.sureCount, 1);
  }

  // 8. Le hook d'import : aucune écriture avant « Enregistrer la trame », journal avant les modifications.
  {
    const hook = readFileSync(join(process.cwd(), 'src', 'hooks', 'useOrderTemplateImportFlow.ts'), 'utf8');
    const beforeSave = hook.slice(0, hook.indexOf('const saveReview'));
    assert.doesNotMatch(beforeSave, /setProducts\(|setOrderTemplatesBySupplier\(|saveStoredColumnMapping\(|updateOrderLineField\(|openNewRatioProducts\(/, 'Avant « Enregistrer la trame » : aucune écriture');
    assert.match(hook, /await commitImportPlan\(/);
    assert.match(hook, /'stage' in outcome/, 'Un échec n’est jamais affiché comme réussi');
    const table = readFileSync(join(process.cwd(), 'src', 'hooks', 'useTemplateWorkingTable.ts'), 'utf8');
    assert.doesNotMatch(table, /importedRows/, 'Le tableau de travail ne reçoit plus de lignes importées non enregistrées');
    const screen = readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', 'TemplateImportReview.tsx'), 'utf8');
    assert.match(screen, /Enregistrer la trame/);
    assert.match(screen, /Accepter les propositions/);
    assert.match(screen, /réponse\(s\) manquante\(s\)/);
    assert.match(screen, /Ce n’est pas lui/);
    const editor = readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', 'TemplateSupplierEditor.tsx'), 'utf8');
    assert.match(editor, /Trame enregistrée/);
  }

  console.log('Vérification avant enregistrement : plan unique, produits reliés intacts, journal écrit avant toute modification : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
