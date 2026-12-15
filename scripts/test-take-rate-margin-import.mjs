// Taux de prise : import d'un nouveau classeur de marge. Récapitulatif avant écriture, mois avec ventes figés avec
// l'ancienne carte, produit renommé de façon évidente, marges saisies à la main signalées, rien écrit en cas d'erreur.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-margin-import-'));
const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};
const transpile = (name) => {
  const sourcePath = join(root, 'src', 'utils', `${name}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  writeFileSync(join(tempDir, `${name}.mjs`), outputText.replace(/from '(\.\/[A-Za-z]+)'/g, "from '$1.mjs'"), 'utf8');
};

const item = (label, section, costHt, sellPriceHt) => ({
  label, normalized: `1-${label}`, costHt, sellPriceHt, marginPercent: null, marginEuro: null, sourceSheet: 'Produits', section,
});
const row = (id, label, family, costHt, sellPriceHt, linkedImports = [], extra = {}) => ({
  id, label, family, costHt, sellPriceHt, linkedImports, marginSource: 'auto', marginEuro: '', marginPercent: '', ...extra,
});

try {
  ['takeRateResultsModel', 'takeRateMappingModel', 'takeRateMarginRowsModel', 'takeRateSalesParser', 'takeRateSnapshot',
    'takeRateSnapshotFromImport', 'takeRateMarginImportPlan'].forEach(transpile);
  const planner = await import(pathToFileURL(join(tempDir, 'takeRateMarginImportPlan.mjs')).href);

  const existing = deepFreeze([
    row('a', 'Faux-filet', 'Bœuf', '4,46', '19,90', ['Faux-Filet']),
    row('b', 'Burger Chicken', 'Burger', '2,22', '16,90', ['Burger Chicken']),
    row('c', 'Tiramisu', 'Dessert', '1,00', '7,00', ['Tiramisu', 'Tiramisu L'], { marginSource: 'manual', marginEuro: '5,50' }),
    row('d', 'Café gourmand', 'Dessert', '1,63', '8,90', ['Caf Gourmand'], { marginSource: 'manual', marginEuro: '6,00', marginPercent: '' }),
    row('e', 'Steak au poivre', 'Bœuf', '4,61', '20,90', ['Steak au Poivre']),
    row('f', 'Crème brûlée', 'Dessert', '0,97', '6,90', ['Crme Brule']),
    row('g', 'Mousse au chocolat', 'Dessert', '1,03', '7,50', []),
  ]);
  const catalog = deepFreeze([
    item('Faux-filet', 'Bœuf', 4.8, 21),
    item('Burger Chicken', 'Burger', 2.22, 16.9),
    item('Café gourmand', 'Dessert', 1.7, 8.9),
    item('Steak au poivre sauce maison', 'Bœuf', 4.9, 22),
    item('Crème brûlée vanille', 'Dessert', 1, 7),
    item('Crème brûlée caramel', 'Dessert', 1, 7),
    item('Mousse au chocolat kids', 'Dessert', 0.5, 3),
    item('Pancake', 'Dessert', 1.2, 8.9),
  ]);
  const plan = planner.buildTakeRateMarginImportPlan(catalog, existing);
  const { summary } = plan;
  const byLabel = (label) => plan.rows.find(item => item.label === label);

  // Récapitulatif : mis à jour, nouveaux, disparus, liaisons perdues, renommés, marges à la main.
  assert.deepEqual(summary.updated.map(item => item.label).sort(), ['Café gourmand', 'Faux-filet']);
  assert.match(summary.updated.find(item => item.label === 'Faux-filet').changes.join(' '), /coût 4,46 → 4,80/);
  assert.equal(summary.unchangedCount, 1, 'Burger Chicken est inchangé');
  assert.deepEqual(summary.removed.map(item => item.label).sort(), ['Crème brûlée', 'Mousse au chocolat', 'Tiramisu']);
  assert.equal(summary.lostLinks, 3, 'Tiramisu (2) et Crème brûlée (1)');
  assert.deepEqual(summary.removed.find(item => item.label === 'Tiramisu').links, ['Tiramisu', 'Tiramisu L']);
  assert.deepEqual(summary.manualKept, ['Café gourmand']);
  assert.deepEqual(summary.manualLost, ['Tiramisu'], 'une marge saisie à la main sur un produit disparu est signalée');

  // Liaisons conservées pour un produit identique ; marge saisie à la main jamais écrasée.
  assert.deepEqual(byLabel('Faux-filet').linkedImports, ['Faux-Filet']);
  assert.equal(byLabel('Faux-filet').costHt, '4,80', 'coût mis à jour');
  assert.equal(byLabel('Café gourmand').marginSource, 'manual');
  assert.equal(byLabel('Café gourmand').marginEuro, '6,00');
  assert.equal(byLabel('Café gourmand').costHt, '1,70');

  // Produit renommé de façon évidente : il garde sa liaison et son identifiant.
  assert.deepEqual(summary.renamed, [{ from: 'Steak au poivre', to: 'Steak au poivre sauce maison', links: 1 }]);
  assert.deepEqual(byLabel('Steak au poivre sauce maison').linkedImports, ['Steak au Poivre']);
  assert.equal(byLabel('Steak au poivre sauce maison').id, 'e');

  // Renommage ambigu (deux candidats) ou conflit (version enfant) : aucune liaison reprise, produit ajouté sans liaison.
  assert.deepEqual(byLabel('Crème brûlée vanille').linkedImports, []);
  assert.deepEqual(byLabel('Crème brûlée caramel').linkedImports, []);
  assert.deepEqual(byLabel('Mousse au chocolat kids').linkedImports, []);
  assert.deepEqual(byLabel('Pancake').linkedImports, []);
  assert.deepEqual(summary.added.sort(), ['Crème brûlée caramel', 'Crème brûlée vanille', 'Mousse au chocolat kids', 'Pancake']);
  assert.equal(plan.rows.length, catalog.length);

  // Confirmation : les mois avec ventes sont figés avec l'ANCIENNE carte ; un mois déjà figé n'est pas touché.
  const CSV = 'LIBELLE,NOMBRE\nFaux-Filet,10\n';
  const alreadyFrozen = { marker: 'ancien figement' };
  const inputs = deepFreeze({
    frozenMonths: { feb: alreadyFrozen },
    prepImportsByMonth: { jan: CSV, feb: CSV, mar: '', apr: CSV },
    covers: { jan: 100, feb: 200, apr: 300 },
  });
  const applied = planner.applyTakeRateMarginImport({
    plan, ...inputs, monthKeys: ['jan', 'feb', 'mar', 'apr'], previousMarginCatalog: [{ label: 'ancienne carte' }], previousMarginFileName: 'PE 2026.xlsx',
  });
  assert.deepEqual(applied.frozenNow, ['jan', 'apr']);
  assert.equal(applied.frozenMonths.feb, alreadyFrozen);
  assert.equal(applied.frozenMonths.mar, undefined, 'un mois sans ventes n’est pas figé');
  const january = applied.frozenMonths.jan;
  assert.equal(january.rows.find(item => item.id === 'a').costHt, '4,46', 'ancienne carte : ancien coût');
  assert.equal(january.rows.length, existing.length);
  assert.equal(january.marginFileName, 'PE 2026.xlsx');
  assert.equal(january.covers, 100);
  assert.equal(january.salesByImport['faux filet'], 10);
  assert.equal(applied.baseRows.find(item => item.label === 'Faux-filet').costHt, '4,80', 'nouvelle carte pour les mois ouverts');
  assert.deepEqual(inputs.frozenMonths, { feb: alreadyFrozen }, 'entrées non modifiées');

  // Sans ancienne carte, rien à figer.
  const firstImport = planner.buildTakeRateMarginImportPlan(catalog, []);
  assert.deepEqual(planner.applyTakeRateMarginImport({
    plan: firstImport, ...inputs, monthKeys: ['jan'], previousMarginCatalog: [], previousMarginFileName: '',
  }).frozenNow, []);
  assert.equal(firstImport.summary.removed.length, 0);

  // ── Colonne « Libellé caisse » ──
  const cashItem = (label, section, cashLabels) => ({ ...item(label, section, 5, 20), ...(cashLabels ? { cashLabels } : {}) });
  const cashExisting = deepFreeze([
    row('t1', 'Infusion', 'Boissons', '0,30', '3,50', ['Th  Infusions', 'Infusion Menthe']),
    row('t2', 'Thé', 'Boissons', '0,30', '3,50', ['The Vert']),
    row('t3', 'Entrecôte env. 300 g', 'Viandes', '9,00', '29,00', ['Ancienne Entrecte', 'Entrecte 300']),
    row('t4', 'Tiramisu', 'Desserts', '1,00', '7,00', ['Tiramisu']),
    row('t5', 'Café', 'Boissons', '0,20', '2,50', ['Cafe']),
  ]);
  const cashCatalog = deepFreeze([
    cashItem('Infusion', 'Boissons', ['Infusion Menthe']),
    cashItem('Thé', 'Boissons', ['th infusions']),
    cashItem('Entrecôte env. 300 g', 'Viandes', ['Entrecte 300', 'Entrecte 300 LIV', 'Libelle absent des ventes']),
    cashItem('Tiramisu', 'Desserts', []),
    cashItem('Café', 'Boissons', undefined),
  ]);
  const cashPlan = planner.buildTakeRateMarginImportPlan(cashCatalog, cashExisting);
  const cashRow = label => cashPlan.rows.find(item => item.label === label);
  assert.deepEqual(cashPlan.conflicts, []);
  // Cellule remplie : remplace les liaisons ; un libellé du classeur est retiré de l'autre produit.
  assert.deepEqual(cashRow('Thé').linkedImports, ['th infusions'], 'remplace « The Vert » ; espaces et casse ignorés');
  assert.deepEqual(cashRow('Infusion').linkedImports, ['Infusion Menthe'], '« Th  Infusions » passe de Infusion à Thé');
  assert.deepEqual(cashRow('Entrecôte env. 300 g').linkedImports, ['Entrecte 300', 'Entrecte 300 LIV', 'Libelle absent des ventes'], 'libellé absent des ventes conservé');
  // Cellule vide ou colonne absente : inchangé.
  assert.deepEqual(cashRow('Tiramisu').linkedImports, ['Tiramisu']);
  assert.deepEqual(cashRow('Café').linkedImports, ['Cafe']);
  // Récapitulatif : ajoutées, remplacées, retirées.
  assert.equal(cashPlan.summary.cashLinks.products, 3);
  assert.equal(cashPlan.summary.cashLinks.added, 3, 'th infusions, Entrecte 300 LIV, Libelle absent');
  assert.equal(cashPlan.summary.cashLinks.replaced, 3, 'The Vert, Ancienne Entrecte et Th  Infusions (ancienne liaison d’Infusion)');
  assert.equal(cashPlan.summary.cashLinks.removed, 0, 'aucun produit sans cellule ne perd de libellé ici');
  // Retrait chez un produit sans cellule.
  const removalPlan = planner.buildTakeRateMarginImportPlan([
    cashItem('Infusion', 'Boissons', undefined),
    cashItem('Thé', 'Boissons', ['Th Infusions']),
  ], deepFreeze([row('i', 'Infusion', 'Boissons', '0,30', '3,50', ['th  infusions', 'Autre']), row('j', 'Thé', 'Boissons', '0,30', '3,50', [])]));
  assert.deepEqual(removalPlan.rows.find(item => item.label === 'Infusion').linkedImports, ['Autre']);
  assert.equal(removalPlan.summary.cashLinks.removed, 1);
  assert.equal(removalPlan.summary.cashLinks.added, 1);
  // Aucune proposition à confirmer pour une liaison du classeur, même si le prix diffère.
  const mapping = await import(pathToFileURL(join(tempDir, 'takeRateMappingModel.mjs')).href);
  const mismatch = mapping.planTakeRateLinks(cashPlan.rows, [{ label: 'Entrecte 300 LIV', prices: [1] }, { label: 'th infusions', prices: [99] }]);
  assert.deepEqual(mismatch.proposals.filter(item => ['Thé', 'Entrecôte env. 300 g'].includes(item.rowLabel)), []);
  // Un même libellé sur deux produits du classeur : import refusé, message clair.
  const conflictPlan = planner.buildTakeRateMarginImportPlan([
    cashItem('Infusion', 'Boissons', ['Th  Infusions']),
    cashItem('Thé', 'Boissons', ['th infusions']),
  ], cashExisting);
  assert.equal(conflictPlan.conflicts.length, 1);
  assert.deepEqual(conflictPlan.conflicts[0].products, ['Infusion', 'Thé']);
  assert.match(planner.describeTakeRateCashLabelConflicts(conflictPlan.conflicts), /refusé.*« Infusion » et à « Thé ».*Rien n'a été modifié/);
  // Mois figés : l'ancienne carte (liaisons comprises) reste celle des ventes déjà figées.
  const cashApplied = planner.applyTakeRateMarginImport({
    plan: cashPlan, frozenMonths: {}, monthKeys: ['jan'], prepImportsByMonth: { jan: 'LIBELLE,NOMBRE\nTh Infusions,3\n' }, covers: { jan: 10 },
    previousMarginCatalog: [], previousMarginFileName: 'ancien.xlsx',
  });
  assert.deepEqual(cashApplied.frozenMonths.jan.rows.find(item => item.id === 't1').linkedImports, ['Th  Infusions', 'Infusion Menthe']);
  assert.deepEqual(cashApplied.baseRows.find(item => item.label === 'Thé').linkedImports, ['th infusions']);

  // Écran : le fichier n'écrit rien avant la confirmation ; boutons et phrase demandés.
  const page = readFileSync(join(root, 'src', 'pages', 'TakeRatePage.tsx'), 'utf8');
  const start = page.indexOf('const handleImportMarginFile');
  const body = page.slice(start, page.indexOf("input.value = '';", start));
  assert.match(body, /plan\.conflicts\.length > 0[\s\S]*return;[\s\S]*setPendingMarginImport/);
  assert.match(body, /setPendingMarginImport\(\{ catalog, fileName: file\.name, plan \}\)/);
  ['persistBaseRows', 'persistMarginBase', 'setBaseRows', 'setFrozenMonths', 'persistFrozenMonths'].forEach(name => {
    assert.equal(body.includes(name), false, `l’import du fichier ne doit pas écrire (${name}) avant la confirmation`);
  });
  const confirmBody = page.slice(page.indexOf('const confirmMarginImport'), start);
  assert.ok(confirmBody.indexOf('applyTakeRateMarginImport(') < confirmBody.indexOf('persistFrozenMonths('), 'calcul complet avant la première écriture');
  assert.ok(confirmBody.indexOf('applyTakeRateMarginImport(') < confirmBody.indexOf('persistBaseRows('));
  assert.match(confirmBody, /catch \(error\)[\s\S]*rien n’a été modifié/);
  const dialog = readFileSync(join(root, 'src', 'components', 'TakeRateMarginImportDialog.tsx'), 'utf8');
  assert.match(dialog, /Importer\s*<\/button>/);
  assert.match(dialog, /Annuler\s*<\/button>/);
  assert.match(dialog, /figés automatiquement avec l'ancienne carte au moment de confirmer/);

  console.log('Import du classeur de marge : récapitulatif avant écriture, mois figés avec l’ancienne carte, renommages et marges à la main protégés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
