import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourcePath = join(process.cwd(), 'src', 'utils', 'orderTemplateCatalog.ts');
const source = readFileSync(sourcePath, 'utf8');
const pageSource = readFileSync(join(process.cwd(), 'src', 'pages', 'OrderTemplatePage.tsx'), 'utf8');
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
  ['orderTemplateCatalog', 'templateHistoryTransfer', 'ratioImportNames'].forEach(transpileUtil);
  const catalog = await import(pathToFileURL(join(tempDir, 'orderTemplateCatalog.mjs')).href);
  const transferModule = await import(pathToFileURL(join(tempDir, 'templateHistoryTransfer.mjs')).href);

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

  const result = catalog.synchronizeOrderTemplateProducts({
    rows: [
      { ...linkedLegacy[0], article: 'Steak 100 g nouvelle présentation', packagingUnit: 'carton x 16' },
      { id: 'r2', article: 'Nouveau produit', storageUnit: 'pièce', packagingUnit: 'boîte x 6' },
    ],
    products,
    supplierId: 'bof',
    makeProductId: index => `new-${index}`,
  });

  assert.equal(result.updates.length, 1);
  assert.equal(result.updates[0].id, 'p1');
  assert.equal(result.updates[0].packaging, 16);
  assert.equal(result.creations.length, 1);
  assert.equal(result.creations[0].packaging, 6);
  assert.deepEqual(result.productIdsToOpen, ['new-1']);
  assert.equal(result.linkedRows[0].productId, 'p1');
  assert.equal(result.linkedRows[1].productId, 'new-1');

  const previouslyCreatedButHidden = catalog.synchronizeOrderTemplateProducts({
    rows: [{
      id: 'carpaccio-row',
      article: 'Carpaccio',
      storageUnit: 'pièce',
      packagingUnit: 'carton x 12',
    }],
    products: [{
      ...products[0],
      id: 'carpaccio-existing',
      name: 'Carpaccio',
      searchName: 'Carpaccio',
      salesHistory: {},
      ratioSnapshots: {},
    }],
    supplierId: 'bof',
    makeProductId: index => `should-not-create-${index}`,
  });
  assert.equal(
    previouslyCreatedButHidden.creations.length,
    0,
    'Un produit déjà créé lors d’un essai précédent ne doit pas être dupliqué',
  );
  assert.deepEqual(
    previouslyCreatedButHidden.productIdsToOpen,
    ['carpaccio-existing'],
    'Une nouvelle ligne retrouvant un produit existant caché doit réouvrir ce seul produit',
  );
  assert.equal(previouslyCreatedButHidden.linkedRows[0].productId, 'carpaccio-existing');

  const alphabeticallyInserted = catalog.mergeTemplateProductChanges({
    products: [
      { ...products[0], name: 'Entrecôte' },
      { ...products[0], id: 'p2', name: 'Saumon' },
      { ...products[0], id: 'other', supplierId: 'autre', name: 'Produit autre fournisseur' },
    ],
    updates: [],
    creations: [
      { ...result.creations[0], id: 'carpaccio', name: 'Carpaccio' },
      { ...result.creations[0], id: 'magret', name: 'Magret' },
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

  const updatedExisting = { ...products[0], ...result.updates[0] };
  assert.equal(updatedExisting.searchName, 'STEAK HACHE IMPORT', 'Le mapping manuel doit être conservé');
  assert.deepEqual(updatedExisting.salesHistory, { oct: 204 }, 'L’historique de ventes doit être conservé');
  assert.deepEqual(
    updatedExisting.ratioSnapshots,
    { oct: { salesValue: 204, ratio: 0.04 } },
    'Les ratios figés doivent être conservés',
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
  assert.match(pageSource, /Modifications enregistrées automatiquement/);
  assert.match(
    pageSource,
    /Créer les nouveaux produits/,
    'Le bouton de création doit rester présent après la création de la première trame',
  );
  assert.doesNotMatch(
    pageSource,
    /\{hasRowsToCreate \? \(\s*<button/,
    'Le bouton de création ne doit plus disparaître quand toutes les lignes actuelles sont déjà liées',
  );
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

  // --- Rattachement par alias (étape 4) ------------------------------------
  const aliasProduct = {
    id: 'old-orange', supplierId: 'c10', name: 'Nectar orange', searchName: 'Jus orange nectar 100cl',
    packaging: 6, salesHistory: { jan: 12 },
  };
  const byAlias = catalog.synchronizeOrderTemplateProducts({
    rows: [{ id: 'r1', article: 'jus ORANGE nectar 100 cl', storageUnit: 'pièce', packagingUnit: 'carton x 6' }],
    products: [aliasProduct],
    supplierId: 'c10',
    makeProductId: index => `new-${index}`,
  });
  assert.equal(byAlias.creations.length, 0, 'Une ligne dont le nom égale un alias ne doit pas créer de doublon');
  assert.equal(byAlias.removals.length, 0, 'Le produit rattaché par alias ne doit pas être supprimé');
  assert.equal(byAlias.linkedRows[0].productId, 'old-orange');
  assert.deepEqual(byAlias.productIdsToOpen, [], 'Un rattachement par alias ne rouvre pas les mois figés du produit');
  assert.equal(
    catalog.linkTemplateRowsToExistingProducts(
      [{ id: 'r1', article: 'Jus orange nectar 100cl', storageUnit: '', packagingUnit: '' }],
      [aliasProduct],
      'c10',
    )[0].productId,
    'old-orange',
  );
  const sharedAlias = catalog.synchronizeOrderTemplateProducts({
    rows: [{ id: 'r1', article: 'Jus orange nectar 100cl', storageUnit: '', packagingUnit: 'pièce' }],
    products: [aliasProduct, { ...aliasProduct, id: 'other-orange', name: 'Orange bis' }],
    supplierId: 'c10',
    makeProductId: index => `new-${index}`,
  });
  assert.equal(sharedAlias.creations.length, 1, 'Un alias porté par deux produits est ambigu : aucun rattachement');
  const nameWins = catalog.synchronizeOrderTemplateProducts({
    rows: [
      { id: 'r1', article: 'Nectar orange', storageUnit: '', packagingUnit: 'pièce' },
      { id: 'r2', article: 'Jus orange nectar 100cl', storageUnit: '', packagingUnit: 'pièce' },
    ],
    products: [aliasProduct],
    supplierId: 'c10',
    makeProductId: index => `new-${index}`,
  });
  assert.equal(nameWins.linkedRows[0].productId, 'old-orange', 'L’égalité de nom reste prioritaire sur l’alias');
  assert.equal(nameWins.creations.length, 1, 'Une autre ligne ne peut pas capter le produit déjà reconnu par son nom');

  // --- Reprise d'historique ------------------------------------------------
  const oldAnanas = {
    id: 'old-ananas', supplierId: 'c10', name: 'Nectar ananas Granini PET L', searchName: 'Nectar ananas bouteille 100 cl || Nectar ananas VP',
    packaging: 6, storageUnit: 'carton', packagingUnit: 'carton x 6', importDivisor: 0.5,
    salesHistory: { jan: 30, feb: 25 },
    ratioSnapshots: { jan: { salesValue: 30, ratio: 0.1, searchName: 'Nectar ananas bouteille 100 cl' } },
    ratioImportLinks: { jan: { status: 'ok', alias: 'Nectar ananas bouteille 100 cl' } },
  };
  const oldFuze = {
    id: 'old-fuze', supplierId: 'c10', name: 'Fuze Tea pêche 25 cl', searchName: 'Fuze Tea pêche 25 cl',
    packaging: 24, salesHistory: { jan: 5 },
  };
  const oldVinaigre = {
    id: 'old-vinaigre', supplierId: 'c10', name: 'Vinaigre balsamique', searchName: 'Vinaigre balsamique',
    packaging: 1, salesHistory: {},
  };
  const keptJus = {
    id: 'kept-jus', supplierId: 'c10', name: 'Jus pomme', searchName: 'Jus pomme 100cl PET',
    packaging: 6, salesHistory: { jan: 9 },
  };
  const otherSupplier = { id: 'autre', supplierId: 'vins', name: 'Nectar ananas', searchName: 'Nectar ananas', packaging: 1, salesHistory: { jan: 1 } };
  const newAnanas = {
    id: 'new-ananas', supplierId: 'c10', name: 'Nectar ananas bouteille 100 cl', searchName: 'Nectar ananas bouteille 100 cl',
    packaging: 12, storageUnit: 'bouteille', packagingUnit: 'carton x 12', salesHistory: {},
  };
  const newFuze = {
    id: 'new-fuze', supplierId: 'c10', name: 'Fuze Tea pêche 50 cl', searchName: 'Fuze Tea pêche 50 cl',
    packaging: 12, salesHistory: {},
  };
  const newPomme = {
    id: 'new-pomme', supplierId: 'c10', name: 'Jus de pomme bouteille 100 cl', searchName: 'Jus de pomme bouteille 100 cl',
    packaging: 6, salesHistory: {},
  };
  const analysis = transferModule.analyzeTemplateChanges({
    removals: [oldAnanas, oldFuze, oldVinaigre],
    creations: [newAnanas, newFuze, newPomme],
    keptProducts: [keptJus],
  });
  assert.deepEqual(
    analysis.proposals.map(proposal => [proposal.removedId, proposal.createdId]),
    [['old-ananas', 'new-ananas']],
    'Seul le produit renommé est proposé ; un grammage différent (25 cl / 50 cl) élimine le candidat',
  );
  assert.deepEqual(
    analysis.duplicates.map(duplicate => [duplicate.createdId, duplicate.existingId]),
    [['new-pomme', 'kept-jus']],
    'Un nouveau produit dont un produit conservé porte déjà l’alias est signalé comme doublon probable',
  );
  const competing = transferModule.analyzeTemplateChanges({
    removals: [
      { ...oldAnanas, id: 'a', name: 'Nectar ananas', searchName: 'Nectar ananas' },
      { ...oldAnanas, id: 'b', name: 'Nectar ananas bouteille 100 cl', searchName: 'Nectar ananas bouteille 100 cl' },
    ],
    creations: [newAnanas],
    keptProducts: [],
  });
  assert.equal(competing.proposals.length, 1, 'Un nouveau produit ne reprend l’historique que d’un seul ancien produit');
  assert.equal(competing.proposals[0].removedId, 'b', 'Le meilleur score est attribué en premier');

  const baseProducts = [otherSupplier, oldFuze, oldAnanas, keptJus, oldVinaigre];
  const mergeWith = transfers => catalog.mergeTemplateProductChanges({
    products: baseProducts,
    updates: [],
    creations: [newAnanas, newFuze],
    removals: [oldFuze, oldAnanas, oldVinaigre],
    supplierId: 'c10',
    transfers,
  });

  const withoutAnswer = mergeWith([]);
  assert.deepEqual(
    withoutAnswer.map(product => product.id),
    ['autre', 'new-fuze', 'kept-jus', 'new-ananas'],
    'Sans réponse, le comportement actuel est conservé : produit différent, ancien supprimé',
  );
  assert.deepEqual(withoutAnswer.find(product => product.id === 'new-ananas').salesHistory, {});

  const reused = mergeWith([{ removedId: 'old-ananas', createdId: 'new-ananas' }]);
  assert.deepEqual(
    reused.map(product => product.id),
    ['autre', 'new-fuze', 'new-ananas', 'kept-jus'],
    'Le produit repris prend la place de l’ancien ; l’ancien disparaît',
  );
  const taken = reused.find(product => product.id === 'new-ananas');
  assert.deepEqual(taken.salesHistory, { jan: 30, feb: 25 }, 'L’historique des ventes est repris');
  assert.deepEqual(taken.ratioSnapshots, oldAnanas.ratioSnapshots, 'Les snapshots figés sont repris');
  assert.equal(taken.searchName, 'Nectar ananas bouteille 100 cl || Nectar ananas VP', 'Les alias sont repris');
  assert.equal(taken.importDivisor, 0.5, 'Le diviseur est repris');
  assert.deepEqual(taken.ratioImportLinks, oldAnanas.ratioImportLinks, 'Les statuts de liaison sont repris');
  assert.equal(taken.name, 'Nectar ananas bouteille 100 cl', 'Le nouveau produit garde son nom');
  assert.equal(taken.packaging, 12, 'Le nouveau produit garde son conditionnement');
  assert.equal(taken.packagingUnit, 'carton x 12', 'Le nouveau produit garde ses unités');
  assert.equal(taken.storageUnit, 'bouteille');
  assert.equal(taken.id, 'new-ananas');
  assert.equal(reused.find(product => product.id === 'autre'), otherSupplier, 'Les autres fournisseurs ne sont pas touchés');

  const invalidTransfer = mergeWith([
    { removedId: 'kept-jus', createdId: 'new-ananas' },
    { removedId: 'old-ananas', createdId: 'unknown' },
  ]);
  assert.deepEqual(
    invalidTransfer.map(product => product.id),
    withoutAnswer.map(product => product.id),
    'Une reprise qui ne vise ni un produit supprimé ni un produit créé est ignorée',
  );
  assert.ok(invalidTransfer.some(product => product.id === 'kept-jus') === true);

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
  const clearedSync = catalog.synchronizeOrderTemplateProducts({
    rows: [], products: catalogProducts, supplierId: 'c10', makeProductId: index => `n-${index}`,
  });
  assert.deepEqual(clearedSync.removals.map(product => product.id), ['k1'], 'Une trame vide propose de retirer tous les produits du fournisseur');
  assert.match(pageSource, /userEditedTemplateRef\.current = true;\s*if \(alsoCatalog\) removeCatalogProducts\(removals\);\s*setOrderTemplateRows\(\[\]\)/, 'Vider la trame est une modification voulue ; les produits ne sont retirés que si l’utilisateur le choisit');
  assert.match(pageSource, /Vider la trame ET Calcul vente ratio/, 'Vider la trame propose de supprimer aussi Calcul vente ratio ou de le garder');
  assert.match(pageSource, /Supprimer la ligne ET le produit de Calcul vente ratio/, 'Supprimer une ligne liée propose de retirer ou garder le produit');
  assert.match(pageSource, /Les garder et les remettre dans la trame/, 'Un écart trame / Calcul vente ratio peut être résolu dans les deux sens');
  assert.match(pageSource, /orderTemplateRows\.length === 0 && !currentSupplierHasProducts/, 'Avec des produits à retirer, le bouton reste actif sur une trame vide');
  assert.match(pageSource, /catalogOnlyProductCount > 0/, 'Les produits encore présents dans Calcul vente ratio sont signalés');

  assert.match(pageSource, /TemplateSavePlanDialog/, 'La confirmation passe par l’écran de reprise d’historique');
  assert.doesNotMatch(
    pageSource,
    /window\.confirm\(\s*`\$\{result\.removals\.length\} produit\(s\) absent/,
    'La confirmation de suppression est intégrée à l’écran de reprise',
  );
  assert.match(
    pageSource,
    /result\.productIdsToOpen\.filter\(id => !transferredCreatedIds\.has\(id\)\)/,
    'Un produit qui reprend un historique ne doit pas être rouvert sur ses douze mois',
  );

  // La reprise d'historique emporte le marqueur Prêt ET les statuts de liaison (les deux sont nécessaires).
  const withReady = {
    id: 'old', name: 'Ancien', searchName: 'Steak', salesHistory: { jan: 5 }, importDivisor: '',
    ratioSnapshots: { jan: { salesValue: 5, ready: true, isLinked: true } },
    ratioImportLinks: { jan: { status: 'ok' } },
    ratioOrigins: { aliases: { steak: 'user' }, divisor: 'user' },
  };
  const transferred = transferModule.transferProductHistory(withReady, { id: 'new', name: 'Nouveau', searchName: '', salesHistory: {}, importDivisor: '' });
  assert.equal(transferred.ratioSnapshots.jan.ready, true, 'Le marqueur Prêt suit le produit repris');
  assert.equal(transferred.ratioImportLinks.jan.status, 'ok', 'Le statut de liaison suit le produit repris');
  assert.deepEqual(transferred.ratioOrigins, withReady.ratioOrigins, 'L’origine des alias et du diviseur suit le produit repris');
  assert.equal(transferred.ratioSnapshots.jan.isLinked, true, 'La garde de commande relira le même isLinked');

  console.log('Catalogue trames OK : réactivation ciblée, sauvegarde automatique, création et paramètres ratio conservés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
