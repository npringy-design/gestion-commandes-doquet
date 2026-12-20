// Différences d'un import de trame et états des fournisseurs. Exemples fictifs uniquement.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';

const { modules, tempDir } = await loadOrderTemplateModules([
  'ratioImportNames',
  'orderTemplateProductMatching',
  'orderTemplateImportDiff',
  'orderTemplateCatalog',
  'orderTemplateSupplierStatus',
]);
try {
  const { matchImportLines } = modules.orderTemplateProductMatching;
  const { resolveLineLinks, acceptPreselectedProposals, diffTemplateImport } = modules.orderTemplateImportDiff;
  const { getTemplateSupplierStatus, sortTemplateSupplierStatuses } = modules.orderTemplateSupplierStatus;

  const products = [
    { id: 'p1', name: 'cola vc', searchName: 'Cola vc bouteille 33 cl', storageUnit: 'bouteille', packagingUnit: 'caisse x 24' },
    { id: 'p2', name: 'tonic vc', searchName: 'Tonic vc bouteille 25 cl', storageUnit: 'bouteille', packagingUnit: 'caisse x 24' },
    { id: 'p3', name: 'limonade', searchName: '', storageUnit: 'bouteille', packagingUnit: 'carton x 6' },
    { id: 'p4', name: 'produit retiré du catalogue', searchName: '', storageUnit: 'pièce', packagingUnit: 'carton' },
  ];
  const lines = [
    { article: 'Cola vc bouteille 33 cl', storageUnit: 'bouteille', packagingUnit: 'caisse x 24' },
    { article: 'Tonic vc bouteille 25 cl', storageUnit: 'bouteille', packagingUnit: 'caisse x 12' },
    { article: 'Limonade bouteille 100 cl marque', storageUnit: 'au L', packagingUnit: 'carton x 6' },
    { article: 'Sirop inédit', storageUnit: 'bouteille', packagingUnit: 'carton x 6' },
  ];
  const matches = matchImportLines(lines, { products, rows: [] }, { mode: 'reimport' }).matches;
  assert.deepEqual(matches.map((match) => match.level), ['sure', 'sure', 'toConfirm', 'none']);

  // Liens : probable = produit proposé, aucun = nouveau, à confirmer = question ouverte.
  const open = resolveLineLinks(matches);
  assert.deepEqual(open.unresolvedLineIndexes, [2], 'Une ligne à confirmer reste en question tant qu\'elle n\'a pas de réponse');
  assert.deepEqual(open.links[0], { kind: 'product', productId: 'p1' });
  assert.deepEqual(open.links[3], { kind: 'new' });
  assert.equal(open.links[2], undefined);

  // « Accepter les propositions » : seulement les lignes à confirmer qui ont une présélection.
  const accepted = acceptPreselectedProposals(matches, {});
  assert.deepEqual(accepted, { 2: { kind: 'product', productId: 'p3' } });
  const noPreselection = acceptPreselectedProposals([
    { lineIndex: 0, level: 'toConfirm', candidates: [], reasons: [] },
    { lineIndex: 1, level: 'sure', candidates: [], reasons: [], preselectedProductId: 'p1' },
  ], {});
  assert.deepEqual(noPreselection, {}, 'Pas de présélection, ou ligne déjà sûre : rien n\'est accepté');
  const kept = acceptPreselectedProposals(matches, { 2: { kind: 'new' } });
  assert.deepEqual(kept[2], { kind: 'new' }, 'Un choix déjà fait n\'est jamais écrasé');

  // Différences.
  const resolved = resolveLineLinks(matches, accepted);
  assert.deepEqual(resolved.unresolvedLineIndexes, []);
  const diff = diffTemplateImport({ lines, links: resolved.links, products });
  assert.deepEqual(diff.added, [3]);
  assert.deepEqual(diff.modified, [
    { lineIndex: 1, productId: 'p2', changes: ['packagingUnit'] },
    { lineIndex: 2, productId: 'p3', changes: ['storageUnit'] },
  ]);
  assert.equal(diff.unchangedCount, 1, 'Les inchangés ne sont qu\'un nombre');
  assert.deepEqual(diff.removed, [{ productId: 'p4', kept: false }]);
  assert.deepEqual(diff.unresolvedLineIndexes, []);

  // « Garder » : par produit, ou par défaut au premier import.
  assert.deepEqual(diffTemplateImport({ lines, links: resolved.links, products, keepDecisions: { p4: true } }).removed, [{ productId: 'p4', kept: true }]);
  assert.deepEqual(diffTemplateImport({ lines, links: resolved.links, products, keepByDefault: true }).removed, [{ productId: 'p4', kept: true }]);
  assert.deepEqual(diffTemplateImport({ lines, links: resolved.links, products, keepByDefault: true, keepDecisions: { p4: false } }).removed, [{ productId: 'p4', kept: false }]);

  // Question ouverte : comptée, jamais classée.
  const pending = diffTemplateImport({ lines, links: open.links, products });
  assert.deepEqual(pending.unresolvedLineIndexes, [2]);
  assert.equal(pending.modified.some((item) => item.lineIndex === 2), false);

  // Unités comparées avec normalizeUnitName : « Kg » et « au Kg » ne sont pas une modification.
  const unitProducts = [{ id: 'k1', name: 'farine', storageUnit: 'Kg', packagingUnit: 'carton x 5' }];
  const sameUnits = diffTemplateImport({
    lines: [{ article: 'Farine', storageUnit: 'au Kg', packagingUnit: 'Carton x 5' }],
    links: [{ kind: 'product', productId: 'k1' }],
    products: unitProducts,
  });
  assert.equal(sameUnits.modified.length, 0);
  assert.equal(sameUnits.unchangedCount, 1);
  const otherUnit = diffTemplateImport({
    lines: [{ article: 'Farine', storageUnit: 'sac', packagingUnit: 'carton x 5' }],
    links: [{ kind: 'product', productId: 'k1' }],
    products: unitProducts,
  });
  assert.deepEqual(otherUnit.modified, [{ lineIndex: 0, productId: 'k1', changes: ['storageUnit'] }]);

  // Deux lignes reliées au même produit.
  const twice = diffTemplateImport({
    lines: [{ article: 'a' }, { article: 'b' }],
    links: [{ kind: 'product', productId: 'p1' }, { kind: 'product', productId: 'p1' }],
    products,
  });
  assert.deepEqual(twice.duplicateProductIds, ['p1']);

  // Lignes vides ignorées.
  assert.equal(diffTemplateImport({ lines: [{ article: ' ' }], links: [undefined], products }).unresolvedLineIndexes.length, 0);

  // --- États des fournisseurs ----------------------------------------------------------------------------
  const base = [
    { id: 'a1', supplierId: 'a' }, { id: 'a2', supplierId: 'a' },
    { id: 'b1', supplierId: 'b' },
  ];
  const row = (productId) => ({ id: `r-${productId ?? 'x'}`, productId, article: 'x', storageUnit: '', packagingUnit: '' });
  const status = (supplierId, templatesBySupplier) => getTemplateSupplierStatus({ supplierId, products: base, templatesBySupplier });

  assert.equal(status('a', {}).state, 'noTemplate', 'Jamais enregistrée : pas de trame');
  assert.equal(status('a', { a: [] }).state, 'noTemplate', 'Enregistrée mais vide : pas de trame');
  assert.equal(status('a', { a: [row('a1'), row('a2')] }).state, 'upToDate');
  assert.equal(status('a', { a: [row('a1'), row('a2')] }).productCount, 2);
  const other = status('a', { a: [row('a1'), row('b1')] });
  assert.equal(other.state, 'toReimport');
  assert.equal(other.issues.otherSupplier, 1);
  const deleted = status('a', { a: [row('a1'), row('supprime')] });
  assert.equal(deleted.state, 'toReimport');
  assert.equal(deleted.issues.deletedOrUnknownProduct, 1);
  const withoutProduct = status('a', { a: [row(undefined)] });
  assert.equal(withoutProduct.state, 'toReimport');
  assert.equal(withoutProduct.issues.withoutProduct, 1);

  const sorted = sortTemplateSupplierStatuses([
    status('a', { a: [row('a1'), row('a2')] }),
    status('b', {}),
    { ...status('c', { c: [row(undefined)] }) },
  ]);
  assert.deepEqual(sorted.map((item) => item.supplierId), ['c', 'b', 'a'], 'À réimporter, puis pas de trame, puis à jour');

  console.log('Différences d\'import et états des fournisseurs : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
