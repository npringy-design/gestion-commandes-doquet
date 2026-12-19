import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readOrderTemplateSources } from './helpers/order-template-sources.mjs';

const sourcePath = join(process.cwd(), 'src', 'utils', 'orderTemplateCatalog.ts');
const source = readFileSync(sourcePath, 'utf8');
const pageSource = readOrderTemplateSources();
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-order-template-catalog-'));

try {
  const transpileUtil = (fileName) => {
    const utilPath = join(process.cwd(), 'src', 'utils', `${fileName}.ts`);
    const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(utilPath, 'utf8'), {
      fileName: utilPath,
      reportDiagnostics: true,
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
      },
    });
    assert.equal(
      diagnostics.length,
      0,
      diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'),
    );
    writeFileSync(
      join(tempDir, `${fileName}.mjs`),
      outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"),
      'utf8',
    );
  };
  ['orderTemplateCatalog', 'ratioImportNames'].forEach(transpileUtil);
  const catalog = await import(pathToFileURL(join(tempDir, 'orderTemplateCatalog.mjs')).href);

  const supplierOptions = catalog.getOrderTemplateSupplierOptions({
    historique: { id: 'historique', name: 'Historique', isArchived: true },
    doquet: { id: 'doquet', name: 'Doquet' },
    nouveau_fournisseur: { id: 'nouveau_fournisseur', name: 'Nouveau fournisseur' },
  });
  assert.deepEqual(
    supplierOptions.map(supplier => supplier.id),
    ['doquet', 'nouveau_fournisseur'],
    'Tout fournisseur actif créé dans les paramètres doit apparaître dans les trames, même sans produit',
  );

  const products = [{
    id: 'p1',
    supplierId: 'bof',
    name: 'Steak 100 g',
    searchName: 'STEAK HACHE IMPORT',
    storageUnit: 'au Kg',
    packagingUnit: 'carton x 10',
    packaging: 10,
    salesHistory: { oct: 204 },
    ratioSnapshots: { oct: { salesValue: 204, ratio: 0.04 } },
  }];

  const legacyRows = [{ id: 'r1', article: 'Steak 100 g', storageUnit: 'au Kg', packagingUnit: 'carton x 10' }];
  const linkedLegacy = catalog.linkTemplateRowsToExistingProducts(legacyRows, products, 'bof');
  assert.equal(linkedLegacy[0].productId, 'p1', 'Une ancienne ligne doit retrouver son produit sans recréation');

  const creationOf = (id, name) => ({
    id, supplierId: 'bof', name, searchName: name, packaging: 6, packagingUnit: 'boîte x 6', defaultMargin: 0, salesHistory: {},
  });

  const alphabeticallyInserted = catalog.mergeTemplateProductChanges({
    products: [
      { ...products[0], name: 'Entrecôte' },
      { ...products[0], id: 'p2', name: 'Saumon' },
      { ...products[0], id: 'other', supplierId: 'autre', name: 'Produit autre fournisseur' },
    ],
    updates: [],
    creations: [
      creationOf('carpaccio', 'Carpaccio'),
      creationOf('magret', 'Magret'),
    ],
    removals: [],
    supplierId: 'bof',
  });
  const withRemoval = catalog.mergeTemplateProductChanges({
    products: [
      { ...products[0], name: 'Entrecôte' },
      { ...products[0], id: 'p2', name: 'Saumon' },
    ],
    updates: [],
    creations: [],
    removals: [{ ...products[0], id: 'p2', name: 'Saumon' }],
    supplierId: 'bof',
  });
  assert.deepEqual(
    withRemoval.map(product => product.name),
    ['Entrecôte'],
    'Les produits absents de la nouvelle trame doivent être supprimés du catalogue',
  );
  assert.deepEqual(
    alphabeticallyInserted.filter(product => product.supplierId === 'bof').map(product => product.name),
    ['Carpaccio', 'Entrecôte', 'Magret', 'Saumon'],
    'Les nouveaux produits doivent être insérés à leur place alphabétique dans Calcul vente ratio',
  );
  assert.equal(
    alphabeticallyInserted.findIndex(product => product.id === 'other'),
    4,
    'Les produits des autres fournisseurs ne doivent pas être déplacés entre eux',
  );

  const rebuilt = catalog.buildTemplateRowsFromProducts(products, 'bof');
  assert.equal(rebuilt.length, 1);
  assert.equal(rebuilt[0].productId, 'p1');
  assert.equal(rebuilt[0].packagingUnit, 'carton x 10');

  const automaticUpdates = catalog.getLinkedTemplateProductUpdates({
    rows: [{ ...linkedLegacy[0], storageUnit: 'à la pièce', packagingUnit: 'carton x 24' }],
    products,
    supplierId: 'bof',
  });
  assert.equal(automaticUpdates.length, 1, 'Une ligne liée modifiée doit produire une mise à jour automatique');
  assert.equal(automaticUpdates[0].id, 'p1');
  assert.equal(automaticUpdates[0].storageUnit, 'à la pièce');
  assert.equal(automaticUpdates[0].packaging, 24, 'Le colisage automatique doit alimenter la page Commandes');
  assert.deepEqual(
    catalog.getLinkedTemplateProductUpdates({ rows: linkedLegacy, products, supplierId: 'bof' }),
    [],
    'Une trame inchangée ne doit déclencher aucune sauvegarde inutile',
  );
  assert.deepEqual(
    catalog.getLinkedTemplateProductUpdates({
      rows: [{ id: 'new-row', article: 'Produit à créer', storageUnit: 'pièce', packagingUnit: 'carton x 3' }],
      products,
      supplierId: 'bof',
    }),
    [],
    'Une nouvelle ligne ne doit jamais créer silencieusement un produit',
  );
  assert.doesNotMatch(pageSource, /Enregistrer les modifications/);
  assert.match(pageSource, /Tes corrections s’enregistrent toutes seules/);
  assert.doesNotMatch(pageSource, /Créer les nouveaux produits|Créer les produits/, 'Le bouton de création est supprimé (lot 4)');
  assert.match(pageSource, /updateOrderLineField\(update\.id, 'packaging', update\.packaging\)/);

  // Régression : le tableau de travail d'un fournisseur ne doit jamais être
  // copié sous un autre (onglet fournisseur partagé avec Calcul vente ratio).
  const episaveursRows = [{ id: 'r1', article: 'Sauce béchamel 1 L', storageUnit: 'au Kg', packagingUnit: 'brique' }];
  const emptyCatalog = { epi: episaveursRows };
  assert.equal(
    catalog.shouldMigrateLegacyTemplate(emptyCatalog, ['epi', 'surgele']),
    false,
    'Dès qu’un fournisseur a une trame, la migration de l’ancienne trame unique est interdite',
  );
  assert.equal(catalog.shouldMigrateLegacyTemplate({}, ['epi', 'surgele']), true);
  const surgeleRows = catalog.resolveTemplateRowsForSupplier(emptyCatalog, [], 'surgele');
  assert.deepEqual(surgeleRows, [], 'Un fournisseur sans trame ne reprend jamais les lignes d’un autre');
  const epiRows = catalog.resolveTemplateRowsForSupplier(emptyCatalog, [], 'epi');
  assert.deepEqual(epiRows, episaveursRows);
  assert.notEqual(epiRows[0], episaveursRows[0], 'Le tableau de travail doit être une copie du catalogue');

  // --- Rattachement par alias et ligne ajoutée à la main -------------------
  const aliasProduct = {
    id: 'old-orange', supplierId: 'c10', name: 'Nectar orange', searchName: 'Jus orange nectar 100cl',
    packaging: 6, salesHistory: { jan: 12 },
  };
  const added = (article, extra = {}) => ({ id: 'r1', origin: 'manual', article, storageUnit: 'pièce', packagingUnit: 'carton x 6', ...extra });
  const commit = (rows, list = [aliasProduct]) => catalog.createProductForAddedRow({
    rows, rowId: 'r1', products: list, supplierId: 'c10', makeProductId: () => 'new-1',
  });
  assert.equal(
    catalog.linkTemplateRowsToExistingProducts([added('Jus orange nectar 100cl')], [aliasProduct], 'c10')[0].productId,
    'old-orange',
  );
  const byAlias = commit([added('jus ORANGE nectar 100 cl')]);
  assert.equal(byAlias.creation, undefined, 'Une ligne dont le nom égale un alias ne crée pas de doublon');
  assert.equal(byAlias.rows[0].productId, 'old-orange');
  const created = commit([added('  Produit   à créer ')]);
  assert.equal(created.creation.name, 'Produit à créer');
  assert.equal(created.creation.packaging, 6);
  assert.equal(created.rows[0].productId, 'new-1');
  assert.equal(commit([added('')]), null, 'Sans nom, rien n’est créé');
  assert.equal(commit([added('Nectar orange', { origin: undefined })]), null, 'Une ancienne ligne ne crée jamais de produit');
  assert.equal(commit([added('Nectar orange', { productId: 'x' })]), null, 'Une ligne déjà liée non plus');
  assert.equal(commit([added('Nectar orange'), { ...added('Nectar orange'), id: 'r2', productId: 'old-orange' }]), null, 'Produit déjà pris : pas de doublon');

  assert.match(
    pageSource,
    /latestDraftRef.current[\s\S]{0,400}setOrderTemplatesBySupplier\(prev => \{\s*if \(prev\[supplierId\] === rows\) return prev;/,
    'La trame en cours doit être écrite au catalogue au démontage de la page',
  );
  // --- Trame vidée / ligne supprimée : l'état voulu est conservé --------------
  const catalogProducts = [{ id: 'k1', supplierId: 'c10', name: 'Nectar orange', packaging: 6, salesHistory: {} }];
  assert.deepEqual(
    catalog.resolveTemplateRowsForSupplier({ c10: [] }, catalogProducts, 'c10'),
    [],
    'Une trame vidée volontairement ne doit pas être reconstruite depuis les produits',
  );
  assert.equal(
    catalog.resolveTemplateRowsForSupplier({}, catalogProducts, 'c10').length,
    1,
    'Une trame jamais enregistrée reste reconstruite depuis les produits',
  );
  assert.doesNotMatch(pageSource, /Vider le tableau|Vider la trame/, 'Le bouton « Vider le tableau » est supprimé (refonte de la page Trame commande)');
  assert.match(pageSource, /Supprimer la ligne ET le produit de Calcul vente ratio/, 'Supprimer une ligne liée propose de retirer ou garder le produit');
  assert.doesNotMatch(pageSource, /TemplateSavePlanDialog|synchronizeOrderTemplateProducts|Les garder et les remettre/, 'Ancien enregistrement supprimé');

  console.log('Catalogue trames OK : sauvegarde automatique, ligne ajoutée et paramètres ratio conservés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
