// Vérification avant enregistrement d'une trame : plan unique, produits reliés intacts, premier import,
// journal écrit avant toute modification. Exemples fictifs uniquement.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';

const { modules, tempDir } = await loadOrderTemplateModules([
  'ratioImportNames',
  'orderTemplateCatalog',
  'orderTemplateProductMatching',
  'orderTemplateImportDiff',
  'orderTemplateImportReview',
  'orderTemplateImportPlan',
  'orderTemplateImportJournal',
  'orderTemplateRowOrigin',
  'columnKeywords',
  'pdfTableLayout',
  'orderTemplateColumnRoles',
  'orderTemplateRowExtraction',
  'orderTemplateImportRestore',
  'orderTemplateSupplierStatus',
]);
try {
  const { matchImportLines } = modules.orderTemplateProductMatching;
  const { resolveLineLinks, acceptPreselectedProposals } = modules.orderTemplateImportDiff;
  const { computeImportReview, orderFirstImportRows, getUnlinkedProductIds } = modules.orderTemplateImportReview;
  const { buildImportPlan } = modules.orderTemplateImportPlan;
  const { buildImportJournal, commitImportPlan, getImportJournalKey } = modules.orderTemplateImportJournal;
  const { mergeTemplateProductChanges, buildTemplateRowsFromProducts } = modules.orderTemplateCatalog;
  const { hasPdfRows, getPdfProductIds, getRowOrigin } = modules.orderTemplateRowOrigin;
  const { getRemovalWarning } = modules.orderTemplateImportReview;

  const product = (id, name, extra = {}) => ({
    id, supplierId: 'frais', name, searchName: name, storageUnit: 'Kg', packagingUnit: 'carton x 5', packaging: 5,
    defaultMargin: 0.3, salesHistory: { '2026-11': 12 }, ratioSnapshots: { '2026-10': { ratio: 1.5 } }, ...extra,
  });
  const lineOf = (article, code, storageUnit = 'Kg', packagingUnit = 'carton x 5') => ({ article, code, storageUnit, packagingUnit });
  let counter = 0;
  const makeProductId = () => `new-${++counter}`;
  const makeRowId = (index) => `row-${index}`;
  // Import propre : toutes les lignes lues ont un article, aucune page écartée.
  const clean = (lines) => ({
    readRowCount: lines.filter((line) => line.article.trim() !== '').length,
    noArticleRowCount: 0, unmatchedPageCount: 0, skippedChecked: false,
  });

  const counted = (input) => ({ ...clean(input.lines), ...input });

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
      supplierId: 'frais', lines, links: answered.links, products, keptProductIds: answered.keptProductIds, makeProductId, makeRowId, ...clean(lines),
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
    const built = buildImportPlan({ supplierId: 'frais', lines, links, products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.equal(built.ok, true);
    assert.deepEqual(built.plan.result.updates, [], '« Kg » et « au Kg » ne sont pas une modification : produit non réécrit');
    assert.deepEqual(built.plan.createdProductIds, []);
    const merged = mergeTemplateProductChanges({ products, updates: built.plan.result.updates, creations: [], removals: [], supplierId: 'frais' });
    assert.deepEqual(merged, products, 'Produits reliés strictement inchangés');
    // Une vraie modification d'unité ne touche que les unités.
    const changed = buildImportPlan(counted({
      supplierId: 'frais', lines: [lineOf('Beurre doux plaquette 250 g', 'B1', 'plaquette', 'carton x 5')],
      links: [{ kind: 'product', productId: 'p1' }], products: [p1], keptProductIds: [], makeProductId, makeRowId,
    }));
    const after = mergeTemplateProductChanges({ products: [p1], updates: changed.plan.result.updates, creations: [], removals: [], supplierId: 'frais' })[0];
    assert.equal(after.id, 'p1');
    assert.equal(after.storageUnit, 'plaquette');
    assert.deepEqual(after.salesHistory, p1.salesHistory);
    assert.deepEqual(after.ratioSnapshots, p1.ratioSnapshots);
    assert.equal(after.searchName, p1.searchName, 'searchName inchangé');
    assert.equal(after.name, p1.name);
    // Une unité absente du PDF ne vide jamais celle du produit.
    const blank = buildImportPlan(counted({
      supplierId: 'frais', lines: [{ article: 'Beurre doux plaquette 250 g', code: 'B1', storageUnit: '', packagingUnit: '' }],
      links: [{ kind: 'product', productId: 'p1' }], products: [p1], keptProductIds: [], makeProductId, makeRowId,
    }));
    assert.deepEqual(blank.plan.result.updates, []);
  }

  // 3. Import identique deux fois : au second, 0 nouveau, 0 modifié, 0 retiré.
  {
    const lines = [lineOf('Farine T55 sac 25 kg', 'F1'), lineOf('Sucre glace 1 kg', 'S1', 'sac', 'carton x 10'), lineOf('Levure fraîche 500 g', 'L1', 'pièce', 'colis')];
    let products = [];
    let savedRows = undefined;
    const runImport = () => {
      const mode = hasPdfRows(savedRows) ? 'reimport' : 'first';
      const supplierProducts = products.filter((item) => item.supplierId === 'frais');
      const matches = matchImportLines(lines, {
        products: supplierProducts.map(({ id, name, searchName }) => ({ id, name, searchName })),
        rows: savedRows ?? [],
      }, { mode }).matches;
      const view = computeImportReview({ lines, matches, decisions: acceptPreselectedProposals(matches, {}), keepDecisions: {}, mode, supplierProducts, pdfProductIds: getPdfProductIds(savedRows) });
      return { matches, view };
    };
    // Premier import : tout est nouveau (aucun produit existant).
    const first = runImport();
    assert.equal(first.view.missingAnswers, 0);
    assert.equal(first.view.diff.added.length, 3);
    const plan1 = buildImportPlan({ supplierId: 'frais', lines, links: first.view.links, products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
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
    const plan2 = buildImportPlan({ supplierId: 'frais', lines, links: second.view.links, products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.deepEqual([plan2.plan.createdProductIds, plan2.plan.modifiedProductIds, plan2.plan.removedProductIds], [[], [], []]);
  }

  // 4. Deux lignes reliées au même produit : bloqué, jamais écarté en silence.
  {
    const products = [product('p1', 'farine')];
    const links = [{ kind: 'product', productId: 'p1' }, { kind: 'product', productId: 'p1' }];
    const lines = [lineOf('Farine A', 'A'), lineOf('Farine B', 'B')];
    const blocked = buildImportPlan({ supplierId: 'frais', lines, links, products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.blocked.duplicateProductIds, ['p1']);
    const matches = [
      { lineIndex: 0, level: 'toConfirm', candidates: [], reasons: [] },
      { lineIndex: 1, level: 'toConfirm', candidates: [], reasons: [] },
    ];
    const view = computeImportReview({ lines, matches, decisions: { 0: links[0], 1: links[1] }, keepDecisions: {}, mode: 'reimport', supplierProducts: products });
    assert.equal(view.missingAnswers, 1, 'Le produit en double compte comme une réponse manquante');
    // Question ouverte : bloqué aussi.
    const open = buildImportPlan({ supplierId: 'frais', lines, links: [undefined, { kind: 'new' }], products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.equal(open.ok, false);
    assert.deepEqual(open.blocked.unresolvedLineIndexes, [0]);
  }

  // 5. Journal : écrit avant toute modification ; s'il échoue, rien n'est modifié.
  {
    const products = [product('p1', 'farine'), product('p2', 'sucre')];
    const lines = [lineOf('Farine', 'F', 'sac', 'carton x 5')];
    const built = buildImportPlan({ supplierId: 'frais', lines, links: [{ kind: 'product', productId: 'p1' }], products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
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
    assert.deepEqual(ordered.rows.map((match) => match.lineIndex), [1, 4, 3, 2], 'Sans proposition d’abord');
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
    assert.match(screen, /Produits existants non reliés/);
    assert.match(screen, /→/, 'Unités modifiées : avant et après');
    assert.match(screen, /removalWarning/);
    const editor = readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', 'TemplateSupplierEditor.tsx'), 'utf8');
    assert.match(editor, /Trame enregistrée/);
    assert.doesNotMatch(hook, /const message = `✓ Trame enregistrée/, 'Message de succès : un seul « Trame enregistrée »');
    assert.match(hook, /showToast\(`✓ Trame enregistrée : \$\{details\}`/);
  }

  // 9. Corrections du lot 3 (essai à l'écran).
  {
    // Origine des lignes : sans champ, « à la main », qu'il y ait un code source ou non.
    assert.equal(getRowOrigin({ sourceCode: 'A12' }), 'manual');
    assert.equal(getRowOrigin({ origin: 'pdf' }), 'pdf');
    assert.equal(getRowOrigin({}), 'manual');
    assert.equal(getRowOrigin({ origin: 'manual', sourceCode: 'A12' }), 'manual');
    assert.equal(hasPdfRows([{ productId: 'a' }, { productId: 'b', origin: 'manual' }]), false);
    assert.deepEqual(getPdfProductIds([{ productId: 'a', origin: 'pdf' }, { productId: 'b' }, { productId: 'c', sourceCode: 'X' }]), ['a']);
    assert.ok(buildTemplateRowsFromProducts([product('p1', 'x')], 'frais').every((row) => row.origin === 'manual'), 'Une ligne gardée est « à la main »');

    // 46 produits saisis à la main, trame enregistrée sans PDF, puis import.
    const names = Array.from({ length: 46 }, (_, index) => `Produit numéro ${index + 1} ${['farine', 'sucre', 'beurre', 'crème', 'lait', 'oeuf'][index % 6]}`);
    let products = names.map((name, index) => product(`h${index}`, name, { searchName: '' }));
    let savedRows = buildTemplateRowsFromProducts(products, 'frais');
    assert.equal(hasPdfRows(savedRows), false, 'Trame sans PDF : un import reste un premier import');
    // Une simple correction d'unité à la main ne change pas ça.
    const corrected = savedRows.map((row, index) => (index === 0 ? { ...row, storageUnit: 'sac' } : row));
    assert.equal(hasPdfRows(corrected), false);
    // Le PDF ne reprend que 30 produits, avec des articles légèrement différents et 3 articles inconnus.
    const pdfLines = [
      ...names.slice(0, 30).map((name, index) => lineOf(name, `C${index}`)),
      lineOf('Article inconnu alpha', 'Z1'), lineOf('Article inconnu beta', 'Z2'), lineOf('Article inconnu gamma', 'Z3'),
    ];
    const runFirst = (rows, items, decisions = {}) => {
      const mode = hasPdfRows(rows) ? 'reimport' : 'first';
      const supplierProducts = items.filter((item) => item.supplierId === 'frais');
      const matches = matchImportLines(pdfLines, { products: supplierProducts.map(({ id, name, searchName }) => ({ id, name, searchName })), rows }, { mode }).matches;
      const input = { lines: pdfLines, matches, decisions, keepDecisions: {}, mode, supplierProducts, pdfProductIds: getPdfProductIds(rows) };
      return { mode, matches, input, view: computeImportReview(input) };
    };
    const first = runFirst(savedRows, products);
    assert.equal(first.mode, 'first');
    assert.deepEqual(first.view.diff.added, [], 'Aucune création sans question');
    assert.ok(first.view.missingAnswers >= 3, 'Les 3 articles inconnus demandent une réponse');
    assert.ok(first.view.diff.removed.every((item) => item.kept), 'Aucun retrait par défaut');
    assert.equal(first.view.removalWarning.removedCount, 16, 'Avertissement sur les produits sortants au départ');
    // Réponses : les inconnus sont de nouveaux produits (réponse explicite).
    const answered = { ...first.input.decisions };
    first.matches.forEach((match) => { if (match.level !== 'sure' && answered[match.lineIndex] === undefined && match.lineIndex >= 30) answered[match.lineIndex] = { kind: 'new' }; });
    const afterAnswers = runFirst(savedRows, products, acceptPreselectedProposals(first.matches, answered));
    assert.equal(afterAnswers.view.missingAnswers, 0);
    const keptIds = afterAnswers.view.keptProductIds;
    assert.equal(keptIds.length, 16, '46 - 30 produits non repris : gardés');
    const plan1 = buildImportPlan({ supplierId: 'frais', lines: pdfLines, links: afterAnswers.view.links, products, keptProductIds: keptIds, makeProductId, makeRowId, ...clean(pdfLines), });
    assert.equal(plan1.ok, true);
    assert.deepEqual(plan1.plan.removedProductIds, [], 'Aucun retrait sans action');
    assert.equal(plan1.plan.createdProductIds.length, 3);
    assert.equal(plan1.plan.result.linkedRows.length, pdfLines.length + 16, 'Lignes enregistrées = lignes du PDF + gardées');
    products = mergeTemplateProductChanges({ products, updates: plan1.plan.result.updates, creations: plan1.plan.result.creations, removals: plan1.plan.result.removals, supplierId: 'frais' });
    savedRows = plan1.plan.result.linkedRows;
    assert.equal(hasPdfRows(savedRows), true);
    // Second import identique : 0 nouveau, 0 modifié, 0 retiré par défaut ; les gardés restent gardés.
    const second = runFirst(savedRows, products);
    assert.equal(second.mode, 'reimport');
    assert.equal(second.view.missingAnswers, 0);
    assert.equal(second.view.diff.added.length, 0);
    assert.equal(second.view.diff.modified.length, 0);
    assert.ok(second.view.diff.removed.every((item) => item.kept), 'Une ligne gardée (à la main) reste gardée à chaque import');
    const plan2 = buildImportPlan({ supplierId: 'frais', lines: pdfLines, links: second.view.links, products, keptProductIds: second.view.keptProductIds, makeProductId, makeRowId, ...clean(pdfLines), });
    assert.deepEqual([plan2.plan.createdProductIds, plan2.plan.modifiedProductIds, plan2.plan.removedProductIds], [[], [], []]);
    assert.equal(plan2.plan.result.linkedRows.length, pdfLines.length + 16);

    // Au réimport, un produit dont la ligne venait d'un PDF est retiré par défaut.
    const shorter = pdfLines.slice(0, 20);
    const sup = products.filter((item) => item.supplierId === 'frais');
    const matchesShort = matchImportLines(shorter, { products: sup.map(({ id, name, searchName }) => ({ id, name, searchName })), rows: savedRows }, { mode: 'reimport' }).matches;
    const viewShort = computeImportReview({ lines: shorter, matches: matchesShort, decisions: acceptPreselectedProposals(matchesShort, {}), keepDecisions: {}, mode: 'reimport', supplierProducts: sup, pdfProductIds: getPdfProductIds(savedRows) });
    const removedShort = viewShort.diff.removed.filter((item) => !item.kept);
    assert.ok(removedShort.length >= 10, 'Produits venus du PDF absents du nouveau PDF : retirés par défaut');
    assert.ok(viewShort.diff.removed.filter((item) => item.kept).length >= 16, 'Produits à la main : gardés par défaut');
    assert.match(viewShort.removalWarning?.message ?? '', /produits sur \d+ seraient retirés : le PDF est-il complet \?/);

    // Seuil d'avertissement : au moins 25 %, quel que soit le nombre de produits retirés.
    assert.equal(getRemovalWarning(1, 4).message, '1 produit sur 4 seraient retirés : le PDF est-il complet ?');
    assert.equal(getRemovalWarning(4, 10).removedCount, 4);
    assert.equal(getRemovalWarning(1, 5), null);
    assert.equal(getRemovalWarning(0, 5), null);
    assert.equal(getRemovalWarning(5, 40), null);
    assert.equal(getRemovalWarning(11, 25).message, '11 produits sur 25 seraient retirés : le PDF est-il complet ?');
    assert.equal(getRemovalWarning(0, 0), null);
  }

  // 10. Aucune ligne perdue ni reliée en silence.
  {
    // « Nouveau produit » crée toujours un nouveau produit, même si un produit porte ce nom ou cet alias.
    const products = [product('p1', 'beurre doux', { searchName: 'Beurre doux plaquette' })];
    const built = buildImportPlan(counted({
      supplierId: 'frais', lines: [lineOf('Beurre doux', 'B1'), lineOf('Beurre doux plaquette', 'B2')],
      links: [{ kind: 'new' }, { kind: 'new' }], products, keptProductIds: [], makeProductId, makeRowId,
    }));
    assert.equal(built.ok, true);
    assert.equal(built.plan.createdProductIds.length, 2, 'Deux nouveaux produits, même nom ou alias qu’un produit existant');
    assert.ok(built.plan.result.linkedRows.every((row) => row.productId !== 'p1'), 'Jamais relié par le nom');
    assert.equal(built.plan.result.linkedRows.length, 2, 'Deux lignes du PDF, deux lignes enregistrées');
    assert.deepEqual(built.plan.removedProductIds, ['p1']);

    // Même article deux fois dans le PDF : une réponse explicite est demandée, jamais d'écart silencieux.
    const lines = [lineOf('Farine T55', 'F1'), lineOf('Farine  T55', 'F2')];
    const known = [product('p1', 'farine t55')];
    const matches = matchImportLines(lines, { products: [{ id: 'p1', name: 'farine t55', searchName: '' }], rows: [] }, { mode: 'reimport' }).matches;
    const base = { lines, matches, keepDecisions: {}, mode: 'reimport', supplierProducts: known, pdfProductIds: [] };
    const first0 = { kind: 'product', productId: 'p1' };
    const asked = computeImportReview({ ...base, decisions: { 0: first0 } });
    assert.deepEqual(asked.duplicateArticleLineIndexes, [1]);
    assert.ok(asked.missingAnswers >= 1, 'La seconde ligne attend une réponse');
    assert.ok(asked.questionLineIndexes.includes(1));
    const blocked = buildImportPlan({ supplierId: 'frais', lines, links: asked.links, products: known, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.blocked.unresolvedLineIndexes, [1]);
    const answeredNew = computeImportReview({ ...base, decisions: { 0: first0, 1: { kind: 'new' } } });
    assert.equal(answeredNew.missingAnswers, 0);
    const saved = buildImportPlan({ supplierId: 'frais', lines, links: answeredNew.links, products: known, keptProductIds: [], makeProductId, makeRowId, ...clean(lines), });
    assert.equal(saved.ok, true);
    assert.equal(saved.plan.result.linkedRows.length, 2, 'Les deux lignes du PDF sont enregistrées');
    // Les deux lignes reliées au même produit restent bloquées.
    const sameProduct = computeImportReview({ ...base, decisions: { 0: first0, 1: { kind: 'product', productId: 'p1' } } });
    assert.ok(sameProduct.missingAnswers >= 1);

    // Une ligne vide du PDF n'est pas une ligne.
    const withBlank = buildImportPlan(counted({
      supplierId: 'frais', lines: [lineOf('Farine', 'F'), { article: '  ', code: '' }], links: [{ kind: 'new' }, { kind: 'new' }],
      products: [], keptProductIds: [], makeProductId, makeRowId,
    }));
    assert.equal(withBlank.plan.result.linkedRows.length, 1);
  }

  // 11. « Conditionnement inattendu » : jamais pour une unité déjà connue sur le site.
  {
    const source = readFileSync(join(process.cwd(), 'src', 'utils', 'orderTemplateRowExtraction.ts'), 'utf8');
    assert.match(source, /knownUnits/);
    assert.match(source, /isExpectedUnit\(packagingUnit\)/);
  }

  // 12. Trame d'avant le champ origin (56 lignes avec code source, reliées) : aucun retrait par défaut.
  {
    const products = Array.from({ length: 56 }, (_, index) => product('s' + index, 'surgelé ' + index));
    const rows = products.map((item, index) => ({ id: 'r' + index, productId: item.id, sourceCode: 'S' + index, article: item.name }));
    assert.equal(hasPdfRows(rows), false, 'Premier import');
    const view = computeImportReview({
      lines: [], matches: [], decisions: {}, keepDecisions: {}, mode: 'first', supplierProducts: products, pdfProductIds: getPdfProductIds(rows),
    });
    assert.equal(view.diff.removed.filter((item) => !item.kept).length, 0, '0 retrait par défaut');
    assert.equal(view.removalWarning.removedCount, 56);
  }

  // 13. Aucune ligne écartée sans le dire : lignes sans article et pages non reconnues bloquent.
  {
    const { extractTemplateRows } = modules.orderTemplateRowExtraction;
    const columns = (count) => Array.from({ length: count }, (_, index) => ({ index, xStart: index * 100, xEnd: index * 100 + 90 }));
    const page = (pageNumber, count, body) => ({
      source: 'grille', columns: columns(count), bodyStart: 0, pageNumber,
      rows: [['Désignation', 'Unité', 'Colisage', 'Prix'].slice(0, count), ...body],
    });
    const roles = ['article', 'storageUnit', 'packagingUnit', 'ignore'];
    const headers = ['Désignation', 'Unité', 'Colisage', 'Prix'];
    const read = (layouts) => extractTemplateRows(layouts, roles, headers);
    const save = (extracted, skippedChecked) => {
      const lines = extracted.rows.map((row) => ({ article: row.article, storageUnit: row.storageUnit, packagingUnit: row.packagingUnit }));
      return buildImportPlan({
        supplierId: 'frais', lines, links: lines.map(() => ({ kind: 'new' })), products: [], keptProductIds: [], makeProductId, makeRowId,
        readRowCount: extracted.readRowCount, noArticleRowCount: extracted.noArticleRows.length,
        unmatchedPageCount: extracted.unmatchedPages.length, skippedChecked,
      });
    };

    const proper = read([page(1, 4, [['Farine', 'Kg', 'sac', ''], ['', '', '', '']])]);
    assert.deepEqual([proper.readRowCount, proper.noArticleRows, proper.unmatchedPages], [1, [], []]);
    assert.equal(save(proper, false).ok, true, 'Import propre : aucun blocage');

    const orphan = read([page(1, 4, [['Farine', 'Kg', 'sac', ''], ['', 'Kg', 'sac', '2,10'], ['', '', '', 'texte isolé']])]);
    assert.equal(orphan.rows.length, 1);
    assert.equal(orphan.readRowCount, 3);
    assert.deepEqual(orphan.noArticleRows, [{ page: 1, text: 'Kg | sac | 2,10' }, { page: 1, text: 'texte isolé' }]);
    assert.equal(save(orphan, false).blocked.unconfirmedSkipped, true);
    assert.equal(save(orphan, true).ok, true);
    // Une ligne lue qui disparaît entre la lecture et le plan bloque toujours.
    assert.equal(save({ ...orphan, readRowCount: 4 }, true).blocked.rowCountMismatch, true);

    const unknownPage = read([
      page(1, 4, [['Farine', 'Kg', 'sac', '']]),
      { source: 'colonnes', columns: [{ index: 0, xStart: 900, xEnd: 990 }], bodyStart: 0, pageNumber: 2, rows: [['Sucre']] },
    ]);
    assert.deepEqual(unknownPage.unmatchedPages, [2]);
    assert.equal(save(unknownPage, false).blocked.unconfirmedSkipped, true);
    assert.equal(save(unknownPage, true).ok, true);

    const screen = readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', 'TemplateImportReview.tsx'), 'utf8');
    assert.match(screen, /Lignes sans article \(/);
    assert.match(screen, /J’ai vérifié ces lignes/);
  }

  // 14. Page de texte libre après le tableau, et page de suite sans en-tête avec des codes.
  {
    const { buildTable } = modules.pdfTableLayout;
    const { extractTemplateRows } = modules.orderTemplateRowExtraction;
    const edges = [0, 100, 300, 400, 500];
    const lineWords = (cells, y) => cells.flatMap((text, column) => (text
      ? [{ text, x: edges[column] + 5, yTop: y + 4, width: 60, height: 10 }]
      : []));
    const body = Array.from({ length: 9 }, (_, index) => ['10000' + index, 'Article ' + index, 'Kg', 'carton']);
    const table = [['Code', 'Désignation', 'Unité', 'Colisage'], ...body];
    const grid = { columnEdges: edges, rowEdges: Array.from({ length: table.length + 1 }, (_, index) => index * 20) };
    const page1 = { ...buildTable(table.flatMap((cells, index) => lineWords(cells, index * 20)), grid), pageNumber: 1 };
    const roles = ['code', 'article', 'storageUnit', 'packagingUnit'];
    const read = (next) => extractTemplateRows([page1, { ...next, pageNumber: 2 }], roles, table[0]);
    const freeText = [
      ['Conditions', 'générales de vente', '', ''],
      ['Les', 'marchandises voyagent aux risques', 'du', 'client'],
      ['Toute', 'réclamation sous 48 heures', '', ''],
      ['Aucun', 'article repris sans accord', 'de', 'unité'],
    ];
    const terms = buildTable(freeText.flatMap((cells, index) => lineWords(cells, index * 20)), null, edges);
    const withTerms = read(terms);
    assert.equal(withTerms.rows.length, 9, '9 lignes lues : aucun nouveau produit tiré du texte libre');
    assert.equal(withTerms.noArticleRows.length, 4);
    assert.ok(withTerms.noArticleRows.every((row) => row.page === 2));
    assert.deepEqual(withTerms.unmatchedPages, [2]);
    const lines = withTerms.rows.map((row) => ({ article: row.article, code: row.code }));
    const save = (skippedChecked) => buildImportPlan({
      supplierId: 'frais', lines, links: lines.map(() => ({ kind: 'new' })), products: [], keptProductIds: [], makeProductId, makeRowId,
      readRowCount: withTerms.readRowCount, noArticleRowCount: withTerms.noArticleRows.length,
      unmatchedPageCount: withTerms.unmatchedPages.length, skippedChecked,
    });
    assert.equal(save(false).blocked.unconfirmedSkipped, true);
    assert.equal(save(true).plan.createdProductIds.length, 9);

    const nextCells = [['100010', 'Poivre', 'Kg', 'boîte'], ['100011', 'Sel', 'Kg', 'sac']];
    const continuation = read(buildTable(nextCells.flatMap((cells, index) => lineWords(cells, index * 20)), null, edges));
    assert.equal(continuation.rows.length, 11, 'Page de suite sans en-tête, avec codes : lue normalement');
    assert.deepEqual([continuation.noArticleRows, continuation.unmatchedPages], [[], []]);

    // PDF sans aucun code : la page de suite n'est lue que si elle porte son propre quadrillage.
    const bare = { ...page1, rows: page1.rows.map((row) => ['', ...row.slice(1)]) };
    const bareRoles = ['ignore', 'article', 'storageUnit', 'packagingUnit'];
    const readBare = (next) => extractTemplateRows([bare, { ...next, pageNumber: 2 }], bareRoles, table[0]);
    assert.equal(readBare(terms).rows.length, 9);
    const nextGrid = { columnEdges: edges, rowEdges: [0, 20, 40] };
    const bareCells = nextCells.map((cells) => ['', ...cells.slice(1)]);
    assert.equal(readBare(buildTable(bareCells.flatMap((cells, index) => lineWords(cells, index * 20)), nextGrid)).rows.length, 11);
  }

  // 15. Article deux fois dans le PDF : la première occurrence est reliée seule, la seconde demande une réponse.
  //     Un produit relié ou en attente de réponse n'est jamais listé comme retiré.
  {
    const products = Array.from({ length: 9 }, (_, index) => product('d' + index, 'Produit doublon ' + 'ABCDEFGHI'[index], { searchName: '' }));
    const lines = [...products, ...products].map((item, index) => lineOf(item.name, 'K' + (index % 9)));
    const rows = products.map((item, index) => ({ id: 'r' + index, productId: item.id, article: item.name, sourceCode: 'K' + index, origin: 'pdf' }));
    const matches = matchImportLines(lines, { products: products.map(({ id, name, searchName }) => ({ id, name, searchName })), rows }, { mode: 'reimport' }).matches;
    assert.ok(matches.slice(0, 9).every((match, index) => match.level === 'sure' && match.preselectedProductId === 'd' + index));
    assert.ok(matches.slice(9).every((match) => match.level === 'toConfirm' && match.preselectedProductId === undefined));
    const view = computeImportReview({ lines, matches, decisions: {}, keepDecisions: {}, mode: 'reimport', supplierProducts: products, pdfProductIds: getPdfProductIds(rows) });
    assert.equal(view.missingAnswers, 9, '9 questions pour 9 doublons');
    assert.deepEqual(view.diff.removed, []);

    // Question ouverte : le produit proposé n'est pas annoncé comme retiré ; les autres le restent.
    const open = computeImportReview({
      lines: [lineOf('Ligne douteuse', 'Z')],
      matches: [{ lineIndex: 0, level: 'toConfirm', candidates: [{ productId: 'd0' }], reasons: [] }],
      decisions: {}, keepDecisions: {}, mode: 'reimport', supplierProducts: products.slice(0, 2), pdfProductIds: ['d0', 'd1'],
    });
    assert.deepEqual(open.diff.removed.map((item) => item.productId), ['d1']);
  }

  // 16. Une seule liste des retraits ; les échecs d'import restent affichés.
  {
    const read = (...parts) => readFileSync(join(process.cwd(), 'src', ...parts), 'utf8').replace(/\r\n/g, '\n');
    const screen = read('components', 'orderTemplate', 'TemplateImportReview.tsx');
    assert.doesNotMatch(screen, /Je valide ces retraits|confirmedRemovalKey/, 'La case de validation est supprimée');
    const toast = read('components', 'Toast.tsx');
    assert.match(toast, /if \(options\?\.persistent\) return;/);
    assert.match(toast, /aria-label="Fermer"/);
    const pdfHook = read('hooks', 'useOrderTemplatePdfImport.ts');
    assert.match(pdfHook, /Aucun tableau reconnu[^\n]*persistent: true/);
    assert.equal(pdfHook.match(/'error', \{ persistent: true \}/g).length, 2, 'Page non remise à l’endroit : message gardé');
  }

  // 17. Revenir à la trame d'avant.
  {
    const { parseImportJournal, restoreProducts, restoreTemplates, getOrderLineRestores, summarizeRestore } = modules.orderTemplateImportRestore;
    const other = product('z', 'autre', { supplierId: 'vins' });
    const products = [product('p1', 'farine'), other, product('p2', 'sucre'), product('p3', 'sel')];
    const lines = [lineOf('Farine', 'F', 'sac', 'carton x 8'), lineOf('Sel', 'S'), lineOf('Poivre', 'P')];
    const built = buildImportPlan({
      supplierId: 'frais', lines, links: [{ kind: 'product', productId: 'p1' }, { kind: 'product', productId: 'p3' }, { kind: 'new' }],
      products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines),
    });
    const previousRows = [{ id: 'a', productId: 'p1', article: 'Farine', storageUnit: 'Kg', packagingUnit: 'carton x 5' }];
    const journal = buildImportJournal({
      plan: built.plan, products, previousRows, orderLineStates: { p2: { stock: 7, packaging: 5 }, p1: { stock: 2, packaging: 5 } },
      importedAt: '2026-12-19T10:00:00.000Z',
    });
    let after = mergeTemplateProductChanges({ products, updates: built.plan.result.updates, creations: built.plan.result.creations, removals: built.plan.result.removals, supplierId: 'frais' });
    // Ventes importées après l'import : conservées par le retour.
    after = after.map((item) => (item.id === 'p1' ? { ...item, salesHistory: { '2026-12': 3 } } : item));
    const restored = restoreProducts(after, parseImportJournal(JSON.parse(JSON.stringify(journal)), 'frais'));
    assert.deepEqual(restored.map((item) => item.id), ['p1', 'z', 'p2', 'p3'], 'Créés retirés, retiré revenu, ordre d’avant');
    assert.deepEqual(restored[0], { ...products[0], salesHistory: { '2026-12': 3 } });
    assert.deepEqual(restored[2], products[2], 'Produit retiré : objet complet, même identifiant');
    assert.deepEqual(restoreProducts(restored, journal), restored, 'Deux fois de suite : même résultat');
    assert.deepEqual(getOrderLineRestores(after, journal), [
      { productId: 'p1', field: 'packaging', value: 5 },
      { productId: 'p2', field: 'stock', value: 7 },
      { productId: 'p2', field: 'packaging', value: 5 },
    ], 'Le stock d’un produit modifié n’est pas écrasé');
    assert.deepEqual(restoreTemplates({ frais: [], vins: [] }, journal), { frais: previousRows, vins: [] });
    assert.deepEqual(restoreTemplates({ frais: [] }, { ...journal, previousRows: null }), {});
    const createdId = built.plan.createdProductIds[0];
    assert.deepEqual(summarizeRestore(after, { [createdId]: { stock: 4 } }, journal), { createdCount: 1, createdWithDataCount: 1 });
    assert.equal(parseImportJournal({ version: 1, supplierId: 'frais', restoredAt: 'x' }, 'frais'), null, 'Journal vidé : plus de bouton');
    assert.equal(parseImportJournal(journal, 'vins'), null);
  }

  // 18. Doublons du PDF : ignorés, reliés ou créés ; bouton « Ignorer tous les doublons identiques ».
  {
    const products = [product('f', 'Farine', { searchName: '' }), product('s', 'Sel', { searchName: '' }), product('b', 'Farine bis', { searchName: '' })];
    // Farine en double au même code, Sel en double avec un autre code.
    const lines = [lineOf('Farine', 'F1'), lineOf('Sel', 'S1'), lineOf('Farine', 'F1'), lineOf('Sel', 'S2')];
    const rows = [{ id: 'a', productId: 'f', article: 'Farine', sourceCode: 'F1', origin: 'pdf' }, { id: 'b', productId: 's', article: 'Sel', sourceCode: 'S1', origin: 'pdf' }];
    const matches = matchImportLines(lines, { products: products.map(({ id, name, searchName }) => ({ id, name, searchName })), rows }, { mode: 'reimport' }).matches;
    const viewOf = (decisions) => computeImportReview({
      lines, matches, decisions, keepDecisions: { b: true }, mode: 'reimport', supplierProducts: products, pdfProductIds: ['f', 's'],
    });
    const open = viewOf({});
    assert.deepEqual(open.duplicateArticleLineIndexes, [2, 3]);
    assert.deepEqual(open.identicalDuplicateLineIndexes, [2], 'Même nom mais code différent : laissé à choisir');
    assert.equal(open.links[0].productId, 'f', 'La première occurrence reste reliée');
    assert.equal(open.links[2], undefined, 'Par défaut : à choisir');
    assert.equal(open.missingAnswers, 2);
    const afterButton = viewOf({ 2: { kind: 'skip' } });
    assert.equal(afterButton.links[3], undefined);
    assert.equal(afterButton.missingAnswers, 1);

    const planOf = (decisions) => {
      const view = viewOf(decisions);
      assert.equal(view.missingAnswers, 0);
      const built = buildImportPlan({
        supplierId: 'frais', lines, links: view.links, products, keptProductIds: view.keptProductIds,
        makeProductId, makeRowId, ...clean(lines),
      });
      assert.ok(built.ok, 'Aucun blocage au contrôle du nombre de lignes');
      return { view, plan: built.plan };
    };
    const skipped = planOf({ 2: { kind: 'skip' }, 3: { kind: 'skip' } });
    assert.equal(skipped.view.skippedCount, 2);
    assert.deepEqual(skipped.view.diff.added, []);
    assert.deepEqual(skipped.plan.createdProductIds, [], 'Doublon ignoré : aucun produit créé');
    assert.deepEqual(skipped.plan.result.linkedRows.map((row) => row.productId), ['f', 's', 'b'], 'Deux lignes lues et une gardée');

    const linked = planOf({ 2: { kind: 'product', productId: 'b' }, 3: { kind: 'skip' } });
    assert.deepEqual(linked.plan.result.linkedRows.map((row) => row.productId), ['f', 's', 'b']);
    assert.deepEqual(linked.plan.createdProductIds, []);

    const created = planOf({ 2: { kind: 'new' }, 3: { kind: 'skip' } });
    assert.equal(created.plan.createdProductIds.length, 1, 'Doublon en « Nouveau produit »');
    assert.equal(created.plan.result.linkedRows.length, 4);

    const read = (name) => readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', name), 'utf8');
    assert.match(read('TemplateLinkPicker.tsx'), /Nouveau produit\s*<\/button>\s*<\/li>\s*\{allowSkip/);
    assert.match(read('TemplateImportReview.tsx'), /Ignorer tous les doublons identiques/);
    assert.match(read('TemplateImportReview.tsx'), /ligne\(s\) ignorée\(s\)/);
  }

  // 19. Produits sortants : aucun décidé d'avance, chacun disparaît au clic, bandeau stable.
  {
    const { setKeepDecisions } = modules.orderTemplateImportReview;
    const products = ['f', 's', 'p', 'm', 'a', 'b', 'c', 'd'].map((id) => product(id, 'Produit ' + id, { searchName: '' }));
    const viewOf = (keepDecisions, supplierProducts = products) => computeImportReview({
      lines: [lineOf('Produit f', 'F1')], matches: [{ lineIndex: 0, level: 'sure', preselectedProductId: 'f', candidates: [], reasons: [] }],
      decisions: {}, keepDecisions, mode: 'reimport', supplierProducts, pdfProductIds: ['f', 's'],
    });
    const ids = (items) => items.map((item) => item.productId);
    const start = viewOf({});
    assert.deepEqual(ids(start.undecidedRemovals), ['s', 'p', 'm', 'a', 'b', 'c', 'd'], 'Aucun produit décidé d’avance');
    assert.equal(start.removalWarning.removedCount, 7);
    const one = setKeepDecisions({}, ['s'], false);
    assert.deepEqual(ids(viewOf(one).undecidedRemovals), ['p', 'm', 'a', 'b', 'c', 'd'], 'Disparition au clic');
    const almost = setKeepDecisions(one, ['p', 'm', 'a', 'b', 'c'], true);
    assert.deepEqual(viewOf(almost).removalWarning, start.removalWarning, 'Bandeau stable tant que la liste n’est pas vide');
    for (const kept of [true, false]) {
      const all = viewOf(setKeepDecisions({}, ids(start.undecidedRemovals), kept));
      assert.equal(all.undecidedRemovals.length, 0, 'Tout garder / Tout retirer vide la liste');
      assert.equal(all.removalWarning, null);
      assert.equal(all.keptProductIds.length, kept ? 7 : 0);
    }
    const none = viewOf({}, []);
    assert.equal(none.diff.removed.length, 0, 'Fournisseur sans produit : aucune liste');
    assert.equal(none.removalWarning, null);

    const read = (...parts) => readFileSync(join(process.cwd(), 'src', ...parts), 'utf8').replace(/\r\n/g, '\n');
    const shared = read('components', 'orderTemplate', 'TemplateAbsentProducts.tsx');
    ['Tout garder', 'Tout retirer', 'grid-cols-[minmax(0,1fr)_12.5rem]', 'w-24', 'break-words', 'role="alert"']
      .forEach((text) => assert.ok(shared.includes(text), text));
    assert.doesNotMatch(shared, /Appliquer les choix par défaut|Revoir mes choix|getRemovalSummary|aria-pressed/);
    const screen = read('components', 'orderTemplate', 'TemplateImportReview.tsx');
    assert.doesNotMatch(screen, /retiré par défaut/);
    assert.match(screen, /view\.undecidedRemovals\.length === 0/, 'Enregistrement bloqué tant que la liste n’est pas vide');
    assert.match(screen, /produit\(s\) à décider\)/);
    assert.match(read('hooks', 'useOrderTemplateImportFlow.ts'), /const mode: MatchMode = 'reimport';/);
  }

  // 20. La trame est la source de Vente ratio : vider ou supprimer efface le produit ; le réimport repart de zéro.
  {
    const { clearSupplierTemplate, getTemplateRowActions, getTemplateSupplierStatus } = modules.orderTemplateSupplierStatus;
    const { getProductRemovedWithRow, resolveTemplateRowsForSupplier } = modules.orderTemplateCatalog;
    const { purgeFromImportJournal, restoreProducts, restoreTemplates } = modules.orderTemplateImportRestore;
    const products = [product('p1', 'Farine', { searchName: '' }), product('p2', 'Sel', { searchName: '' }), product('z', 'Vin', { supplierId: 'vins' })];
    const lines = [lineOf('Farine', 'F'), lineOf('Sel', 'S')];
    const rows = [{ id: 'a', productId: 'p1', article: 'Farine', sourceCode: 'F', origin: 'pdf' }, { id: 'b', productId: 'p2', article: 'Sel', sourceCode: 'S', origin: 'pdf' }];
    const templates = { frais: rows, vins: [{ id: 'v', productId: 'z', article: 'Vin' }] };

    // Vider : tous les produits du fournisseur sortent de Vente ratio, les autres restent.
    const removals = products.filter((item) => item.supplierId === 'frais');
    const afterClear = mergeTemplateProductChanges({ products, updates: [], creations: [], removals, supplierId: 'frais' });
    assert.deepEqual(afterClear.map((item) => item.id), ['z']);
    const cleared = clearSupplierTemplate(templates, 'frais');
    assert.deepEqual(cleared, { frais: [], vins: templates.vins });
    assert.deepEqual(resolveTemplateRowsForSupplier(cleared, afterClear, 'frais'), []);
    const status = getTemplateSupplierStatus({ supplierId: 'frais', products: afterClear, templatesBySupplier: cleared });
    assert.deepEqual([status.state, status.productCount], ['noTemplate', 0]);
    assert.deepEqual(getTemplateRowActions(status), { canView: false, canClear: false });

    // Réimport du même PDF : produits neufs, sans doublon ni ancienne vente.
    const matches = matchImportLines(lines, { products: [], rows: [] }, { mode: 'reimport' }).matches;
    const view = computeImportReview({ lines, matches, decisions: {}, keepDecisions: {}, mode: 'reimport', supplierProducts: [], pdfProductIds: [] });
    assert.deepEqual([view.missingAnswers, view.undecidedRemovals.length], [0, 0]);
    const built = buildImportPlan({ supplierId: 'frais', lines, links: view.links, products: afterClear, keptProductIds: [], makeProductId, makeRowId, ...clean(lines) });
    assert.equal(built.plan.result.creations.length, 2);
    assert.ok(built.plan.result.creations.every((item) => Object.keys(item.salesHistory).length === 0));

    // Supprimer une ligne : son produit part, sauf si une autre ligne le porte.
    assert.equal(getProductRemovedWithRow(rows, 'a', products, 'frais').id, 'p1');
    assert.equal(getProductRemovedWithRow([...rows, { ...rows[0], id: 'c' }], 'a', products, 'frais'), undefined);
    assert.equal(getProductRemovedWithRow(rows, 'inconnu', products, 'frais'), undefined);

    // Le produit supprimé est effacé du journal : « Revenir à la trame d'avant » ne le ramène pas.
    const journal = {
      version: 1, supplierId: 'frais', importedAt: '2026-12-20T10:00:00.000Z', previousRows: rows,
      touchedProducts: [products[0], products[1]], createdProductIds: [], orderStates: { p1: { stock: 3 }, p2: null },
      supplierProductOrder: ['p1', 'p2'],
    };
    const purged = purgeFromImportJournal(journal, ['p1']);
    assert.ok(!JSON.stringify(purged).includes('"p1"'), 'Plus aucune copie du produit supprimé');
    assert.deepEqual(restoreProducts([products[2]], purged).map((item) => item.id), ['z', 'p2']);
    assert.deepEqual(restoreTemplates({}, purged).frais.map((row) => row.productId), ['p2']);

    const read = (...parts) => readFileSync(join(process.cwd(), 'src', ...parts), 'utf8').replace(/\r\n/g, '\n');
    const page = read('pages', 'OrderTemplatePage.tsx');
    assert.doesNotMatch(page, /garder le produit/, 'Plus d’option « garder le produit »');
    assert.match(page, /disparaîtront de la trame et de Vente ratio/);
    assert.match(page, /removals\.forEach\(product => deleteOrderLineForProduct\(product\.id\)\);/);
    assert.match(page, /restore\.forgetSupplier\(supplierId\)/);
    assert.match(read('hooks', 'useOrderTemplateImportFlow.ts'), /result\.removals\.forEach\(removed => deleteOrderLineForProduct/);
  }

  // 21. Après « Vider la trame » : comme un fournisseur sans trame, avant et après rechargement.
  {
    const { getTemplateSupplierStatus, getTemplateRowActions, sortTemplateSupplierStatuses } = modules.orderTemplateSupplierStatus;
    const { resolveTemplateRowsForSupplier } = modules.orderTemplateCatalog;
    const products = [product('z', 'Vin', { supplierId: 'vins' })];
    const ghost = [{ id: 'a', productId: 'supprime-1', article: 'Farine', origin: 'pdf' }, { id: 'b', productId: 'supprime-2', article: 'Sel', origin: 'pdf' }];
    const vins = [{ id: 'v', productId: 'z', article: 'Vin' }];
    // Juste après (lignes vidées) et après rechargement (lignes restées enregistrées).
    for (const frais of [[], ghost]) {
      const templatesBySupplier = JSON.parse(JSON.stringify({ frais, vins }));
      const statuses = ['vins', 'maison', 'frais'].map((supplierId) => getTemplateSupplierStatus({ supplierId, products, templatesBySupplier }));
      const [, never, emptied] = statuses;
      assert.deepEqual({ ...emptied, supplierId: 'maison' }, never, 'Identique à un fournisseur sans trame');
      assert.deepEqual(getTemplateRowActions(emptied), { canView: false, canClear: false });
      assert.deepEqual(sortTemplateSupplierStatuses(statuses).map((item) => item.supplierId), ['maison', 'frais', 'vins'], 'Pas remonté en tête');
      assert.deepEqual(resolveTemplateRowsForSupplier(templatesBySupplier, products, 'frais'), []);
    }
    // « À réimporter » reste pour les lignes sans produit et une trame en partie seulement supprimée.
    const partly = getTemplateSupplierStatus({ supplierId: 'vins', products, templatesBySupplier: { vins: [...vins, ghost[0]] } });
    assert.equal(partly.state, 'toReimport');
    const unlinked = getTemplateSupplierStatus({ supplierId: 'vins', products, templatesBySupplier: { vins: [{ id: 'x', article: 'Sans produit' }] } });
    assert.equal(unlinked.state, 'toReimport');
    // Réimport sur des lignes restées : comme un fournisseur neuf.
    const lines = [lineOf('Farine', 'F'), lineOf('Sel', 'S')];
    const matches = matchImportLines(lines, { products: [], rows: ghost }, { mode: 'reimport' }).matches;
    const view = computeImportReview({ lines, matches, decisions: {}, keepDecisions: {}, mode: 'reimport', supplierProducts: [], pdfProductIds: [] });
    assert.deepEqual([view.missingAnswers, view.diff.added.length], [0, 2]);
    const built = buildImportPlan({ supplierId: 'frais', lines, links: view.links, products, keptProductIds: [], makeProductId, makeRowId, ...clean(lines) });
    assert.equal(built.plan.result.linkedRows.length, 2);
  }

  console.log('Vérification avant enregistrement : plan unique, produits reliés intacts, journal écrit avant toute modification : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
