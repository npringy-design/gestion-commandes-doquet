// Bloc « À vérifier » : une carte par produit non Prêt, jamais plus ni moins que le badge du fournisseur,
// y compris après chaque type de geste. Cinq types de cartes ; nom puis conversion sur la même carte.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-review-cards-'));

const transpile = (fileName) => {
  const sourcePath = join(root, 'src', 'utils', `${fileName}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, esModuleInterop: true, verbatimModuleSyntax: false },
  });
  writeFileSync(
    join(tempDir, `${fileName}.mjs`),
    outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'").replace("'../config/columnKeywords'", "'./columnKeywords.mjs'"),
    'utf8',
  );
};

try {
  writeFileSync(join(tempDir, 'spreadsheetImportWorker.mjs'), 'export const readSpreadsheetAsCsv = async () => "";\n', 'utf8');
  const keywordsPath = join(root, 'src', 'config', 'columnKeywords.ts');
  writeFileSync(
    join(tempDir, 'columnKeywords.mjs'),
    ts.transpileModule(readFileSync(keywordsPath, 'utf8'), {
      fileName: keywordsPath,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    'utf8',
  );
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching', 'ratioPageModel'].forEach(transpile);
  const matching = await import(pathToFileURL(join(tempDir, 'ratioImportMatching.mjs')).href);
  const names = await import(pathToFileURL(join(tempDir, 'ratioImportNames.mjs')).href);
  const readiness = await import(pathToFileURL(join(tempDir, 'ratioReadiness.mjs')).href);
  const model = await import(pathToFileURL(join(tempDir, 'ratioPageModel.mjs')).href);

  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const csv = [
    header,
    'Beurre doux;4;Cuisine;à la pièce',
    'Pain losange 40g;50;Cuisine;à la pièce',
    'Moutarde forte;1;Cuisine;à la pièce',
    'Moutarde ancienne;1;Cuisine;à la pièce',
    'Crème fleurette;2;Cuisine;au kg',
    'Sel fin;5;Cuisine;au kg',
    'Ribs de porc cuit BBQ pièce 550 G JPAC à la pcs (surg) -p;88;Cuisine;à la pièce',
    'Crispy bacon tranche entière kg Hippo (surg) -p;13.4;Cuisine;au kg',
    'Nouveau nom retenu;3;Cuisine;à la pièce',
  ].join('\n');
  const csvByMonth = Object.fromEntries(months.filter((_, index) => index % 2 === 0).map(month => [month, csv]));
  const key = names.cleanImportName;

  // Un produit par situation. Chaque mois reçoit le même jeu : seules les liaisons du mois testé comptent.
  const withLinks = (link) => Object.fromEntries(months.map(month => [month, link]));
  const make = (id, searchName, extra = {}) => ({ id, name: `Produit ${id}`, searchName, supplierId: 'c10', salesHistory: {}, ...extra });
  const month0 = 'sep';
  const baseProducts = () => [
    make('ready', 'Beurre doux', { name: 'Beurre doux', ratioImportLinks: withLinks({ status: 'ok', alias: 'Beurre doux' }) }),
    make('proposal', 'Pain losange 45g', { ratioImportLinks: withLinks({ status: 'toConfirm' }) }),
    make('noClose', 'Zzz inconnu', { ratioImportLinks: withLinks({ status: 'toConfirm' }) }),
    make('auto', 'Moutarde forte', {
      ratioImportLinks: { ...withLinks({ status: 'auto', alias: 'Moutarde forte' }), jan: { status: 'ok', alias: 'Moutarde ancienne' } },
      ratioOrigins: { aliases: { [key('Moutarde forte')]: 'auto' } },
    }),
    make('system', 'Vinaigre', { ratioImportLinks: withLinks({ status: 'noMovement' }) }),
    make('conversion', 'Crème fleurette', {
      ratioImportLinks: withLinks({ status: 'divisorToConfirm', alias: 'Crème fleurette' }),
      ratioOrigins: { aliases: { [key('Crème fleurette')]: 'user' } },
      importDivisor: '',
    }),
    make('both', 'Sel fin', {
      ratioImportLinks: withLinks({ status: 'divisorToConfirm', alias: 'Sel fin' }),
      ratioOrigins: { aliases: { [key('Sel fin')]: 'auto' } },
      importDivisor: '',
      storageUnit: 'pièce',
    }),
    // Produits vendus sous un nouveau nom : « pas vendu » posé par le système, mais le fichier contient un nom proche.
    make('ribs', 'Ribs porc cuit sauce barbecue s/v 550 G carton 11 Kg JPAC', { supplierId: 'c10', ratioImportLinks: withLinks({ status: 'noMovement' }) }),
    make('crispy', 'Crispy bacon tranche entière au Kg 1 Kg PHILEA', { ratioImportLinks: withLinks({ status: 'noMovement' }) }),
    // Le nom du fichier proche de « crispy bacon » est déjà relié à un produit d'un autre fournisseur.
    make('oignon', 'Crispy bacon tranche entière kg Hippo (surg) -p', {
      name: 'oignon crispy', supplierId: 'autre', ratioImportLinks: withLinks({ status: 'ok', alias: 'Crispy bacon tranche entière kg Hippo (surg) -p' }),
    }),
    // Renommage automatique : l'ancien nom n'est dans aucun autre mois, seulement dans la liste des noms du produit.
    make('rename', 'Ancien nom || Nouveau nom retenu', { ratioImportLinks: { [month0]: { status: 'auto', alias: 'Nouveau nom retenu' } } }),
    // Le nom précédent est le nom du produit lui-même (première entrée de la liste de noms) : « Avant » masqué.
    make('renameSame', 'Produit renameSame || Nouveau nom retenu', { ratioImportLinks: { [month0]: { status: 'auto', alias: 'Nouveau nom retenu' } } }),
    make('nolink', 'Autre produit'),
    make('other-supplier', 'Pain losange 45g', { supplierId: 'autre', ratioImportLinks: withLinks({ status: 'toConfirm' }) }),
  ];

  const supplierOf = (products, supplierId) => products.filter(product => product.supplierId === supplierId);
  const cardsFor = (products, month, supplierId = 'c10') => model.buildReviewCards({
    products: supplierOf(products, supplierId),
    allProducts: products,
    month,
    csvByMonth,
    months,
    isLegacyFrozen: () => false,
  });
  const badgeFor = (products, month, supplierId = 'c10') => model.countRatioStates(
    supplierOf(products, supplierId), month, () => false,
  ).toReview;
  const sameCountAsBadge = (products, month, supplierId, label) => {
    const cards = cardsFor(products, month, supplierId);
    assert.equal(cards.length, badgeFor(products, month, supplierId), `${label} (${month}, ${supplierId}) : autant de cartes que le badge`);
    const unready = supplierOf(products, supplierId)
      .filter(product => !readiness.isRatioLinkReady(product, month))
      .map(product => product.id);
    assert.deepEqual(cards.map(card => card.productId), unready, `${label} : une carte par produit À vérifier, dans l’ordre de la liste`);
    return cards;
  };

  // 1. Cohérence sur 12 mois × fournisseurs, sans inventaire = aucune carte.
  const products = baseProducts();
  months.forEach((month) => {
    ['c10', 'autre'].forEach((supplierId) => {
      if (!csvByMonth[month]) {
        assert.deepEqual(cardsFor(products, month, supplierId), [], `${month} sans inventaire : aucune carte`);
        return;
      }
      sameCountAsBadge(products, month, supplierId, 'état initial');
    });
  });

  // 2. Les cinq types de cartes, avec leur contenu.
  const monthWithCsv = 'sep';
  const cards = Object.fromEntries(cardsFor(products, monthWithCsv).map(card => [card.productId, card]));
  assert.equal(cards.proposal.kind, 'proposal');
  assert.ok(cards.proposal.candidates.some(candidate => candidate.name === 'Pain losange 40g' && candidate.grammageDiffers));
  assert.equal(cards.noClose.kind, 'noClose');
  assert.equal(cards.noClose.candidates.length, 0);
  assert.equal(cards.auto.kind, 'autoRename');
  assert.equal(cards.auto.systemName, 'Moutarde forte');
  assert.equal(cards.auto.previousName, 'Moutarde ancienne', 'renommage automatique : l’ancien nom du mois précédent est affiché');
  assert.deepEqual(cards.auto.candidates.map(candidate => candidate.tag), ['system', 'lastMonth']);
  assert.equal(cards.system.kind, 'systemNoMovement');
  // « Pas vendu » posé par le système : la carte cherche les noms proches comme une proposition.
  assert.equal(cards.ribs.kind, 'systemNoMovement');
  assert.ok(
    cards.ribs.candidates.some(candidate => candidate.name.startsWith('Ribs de porc cuit BBQ')),
    'Ribs : le nom du fichier est proposé avec « C’est celui-ci »',
  );
  assert.equal(cards.crispy.kind, 'systemNoMovement');
  const claimedCandidate = cards.crispy.candidates.find(candidate => candidate.name.startsWith('Crispy bacon tranche entière kg'));
  assert.ok(claimedCandidate, 'Crispy bacon : le nom est proposé même s’il est déjà relié à un autre produit');
  assert.equal(claimedCandidate.claimedBy, 'oignon crispy', '« Déjà relié à oignon crispy »');
  assert.equal(claimedCandidate.claimedSameSupplier, false, 'autre fournisseur : la liaison reste possible');
  assert.equal(
    cards.crispy.candidates.findIndex(candidate => candidate === claimedCandidate),
    cards.crispy.candidates.length - 1,
    'les noms déjà reliés passent après les noms libres',
  );
  // Renommage automatique : « Avant : » = dernier autre nom du produit quand aucun autre mois n'en porte.
  assert.equal(cards.rename.kind, 'autoRename');
  assert.equal(cards.rename.previousName, 'Ancien nom');
  // « Avant : » n'est jamais le nom du produit lui-même ni le nom retenu.
  assert.equal(cards.renameSame.kind, 'autoRename');
  assert.equal(cards.renameSame.previousName, undefined, 'le nom précédent égal au nom du produit est masqué');
  // « Produit de la trame » : nom de la ligne de trame, rien sans ligne de trame.
  const withTemplate = model.buildReviewCards({
    products: supplierOf(products, 'c10'), allProducts: products, month: monthWithCsv, csvByMonth, months, isLegacyFrozen: () => false,
    templateNameOf: id => (id === 'auto' ? 'Moutarde (ligne de trame)' : undefined),
  });
  assert.equal(withTemplate.find(card => card.productId === 'auto').templateName, 'Moutarde (ligne de trame)');
  assert.equal(withTemplate.find(card => card.productId === 'rename').templateName, '', 'sans ligne de trame : rien');
  assert.ok(withTemplate.every(card => card.templateName !== card.expectedName), 'jamais le nom du fichier'); 
  assert.equal(cards.rename.systemName, 'Nouveau nom retenu');
  assert.equal(cards.conversion.kind, 'conversion');
  assert.match(cards.conversion.unitLabel, /Conversion d'unité/);
  assert.equal(cards.both.kind, 'autoRename', 'nom à valider ET conversion : la carte demande d’abord le nom');
  assert.ok(['noClose', 'proposal'].includes(cards.nolink.kind), 'sans lien : proposition ou aucun nom proche');
  assert.equal(cards.ready, undefined);
  assert.equal(cards['other-supplier'], undefined, 'un autre fournisseur n’a pas de carte ici');
  assert.deepEqual(
    new Set(Object.values(cards).map(card => card.kind)),
    new Set(['proposal', 'noClose', 'autoRename', 'systemNoMovement', 'conversion']),
    'les cinq types sont présents',
  );

  // 3. Après chaque type de geste : mêmes comptes que le badge ; la carte du produit disparaît (ou passe à l'étape suivante).
  const apply = (list, productId, gesture) => list.map(product => (product.id === productId ? gesture(product) : product));
  const step = (list, productId, gesture, label) => {
    const next = apply(list, productId, gesture);
    sameCountAsBadge(next, monthWithCsv, 'c10', label);
    return next;
  };
  const cardOf = (list, productId) => cardsFor(list, monthWithCsv).find(card => card.productId === productId);
  const total = (list) => cardsFor(list, monthWithCsv).length;

  // « C'est celui-ci » sur une proposition : la carte disparaît.
  let list = products;
  const before = total(list);
  list = step(list, 'proposal', product => matching.confirmRatioAlias(product, monthWithCsv, 'Pain losange 40g', csvByMonth), 'C’est celui-ci');
  assert.equal(cardOf(list, 'proposal'), undefined);
  assert.equal(total(list), before - 1);
  // « Autre » (un autre nom de l'import) sur « aucun nom proche » : la carte disparaît.
  list = step(list, 'noClose', product => matching.confirmRatioAlias(product, monthWithCsv, 'Moutarde ancienne', csvByMonth), 'Autre');
  assert.equal(cardOf(list, 'noClose'), undefined);
  // « Pas vendu ce mois » sur une carte système et sur une proposition : les cartes disparaissent.
  list = step(list, 'system', product => matching.markRatioNoMovement(product, monthWithCsv), 'Pas vendu (système)');
  assert.equal(cardOf(list, 'system'), undefined);
  list = step(list, 'nolink', product => matching.markRatioNoMovement(product, monthWithCsv), 'Pas vendu (sans lien)');
  assert.equal(cardOf(list, 'nolink'), undefined);
  // Renommage automatique validé : la carte disparaît.
  list = step(list, 'auto', product => matching.confirmRatioAlias(product, monthWithCsv, 'Moutarde forte', csvByMonth), 'Renommage validé');
  assert.equal(cardOf(list, 'auto'), undefined);
  // Conversion saisie : la carte disparaît.
  list = step(list, 'conversion', product => matching.confirmRatioDivisor(product, monthWithCsv, 0.5), 'Conversion saisie');
  assert.equal(cardOf(list, 'conversion'), undefined);

  // Nom puis conversion sur la MÊME carte : même produit, même place, jusqu'à la conversion saisie.
  const positionOfBoth = () => cardsFor(list, monthWithCsv).findIndex(card => card.productId === 'both');
  assert.equal(cardOf(list, 'both').kind, 'autoRename');
  const position = positionOfBoth();
  list = step(list, 'both', product => matching.confirmRatioAlias(product, monthWithCsv, 'Sel fin', csvByMonth), 'Nom validé');
  assert.equal(cardOf(list, 'both')?.kind, 'conversion', 'le nom validé, la même carte demande la conversion');
  assert.equal(positionOfBoth(), position, 'même place dans la liste');
  assert.match(cardOf(list, 'both').unitLabel, /1 pièce = … kg/, 'conversion lue sur les unités réelles : 1 unité du produit = … unités du fichier');
  list = step(list, 'both', product => matching.confirmRatioDivisor(product, monthWithCsv, 1), 'Conversion saisie');
  assert.equal(cardOf(list, 'both'), undefined);

  // Retrait d'un nom (page) : le produit redevient À vérifier et reçoit une carte avec son ancien nom en premier.
  list = step(list, 'ready', product => matching.reopenRatioLink(
    { ...product, searchName: names.removeAlias(product.searchName, 'Beurre doux') },
    monthWithCsv,
    'Beurre doux',
  ), 'Retrait d’un nom');
  const reopened = cardOf(list, 'ready');
  assert.ok(reopened, 'un produit repassé À vérifier a une carte');
  assert.equal(reopened.candidates[0]?.name, 'Beurre doux');
  assert.equal(reopened.candidates[0]?.tag, 'previous', 'le nom retiré reste proposé en premier choix');

  // Ancien mois figé : pas de carte (état à part, il garde son « Défiger »).
  const frozenCards = model.buildReviewCards({
    products: supplierOf(products, 'c10'),
    allProducts: products,
    month: monthWithCsv,
    csvByMonth,
    months,
    isLegacyFrozen: product => product.id === 'proposal',
  });
  assert.ok(!frozenCards.some(card => card.productId === 'proposal'), 'un produit figé (ancien) n’a pas de carte');

  // Différence de grammage lue dans les deux noms (affichée en badge sur la carte).
  assert.equal(names.describeGrammageDifference('Coca 50 cl', 'Coca 100 cl'), '50 cl ≠ 100 cl');
  assert.equal(names.describeGrammageDifference('Riz 1 kg', 'Riz 2,5 kg'), '1 kg ≠ 2,5 kg');
  assert.equal(names.describeGrammageDifference('Coca 50 cl', 'Coca 500 ml'), undefined, 'valeurs équivalentes');
  assert.equal(names.getNameContents('Vittel 50cl pet'), '50 cl', 'contenance courte');
  assert.equal(names.getNameContents('Vittel pet'), '', 'sans valeur lisible : rien');
  assert.equal(
    names.describeGrammageDifference('Brochette de poulet carton 5 Kg', 'Brochette poulet 300 g, carton 5 kg'),
    'carton 5 kg ≠ 300 g, carton 5 kg',
    'toutes les valeurs lisibles de chaque nom, avec l’emballage',
  );
  assert.equal(names.describeGrammageDifference('Coca', 'Coca 100 cl'), undefined, 'aucune valeur lisible');

  console.log('Cartes À vérifier OK : 5 types, cartes = badge sur 12 mois et après chaque geste, nom puis conversion sur la même carte.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
