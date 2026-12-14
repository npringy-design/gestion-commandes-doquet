// Conversion d'unité générique : dès que l'unité de la ligne d'import diffère de l'unité du produit, dans
// un sens ou dans l'autre, le produit est À vérifier avec une carte de conversion. Valeur proposée lue dans
// le nom (poids ou volume), vide sinon ; retenue pour les mois suivants une fois validée. Mêmes unités ou
// unité inconnue : rien ne change. Affichage en lecture seule.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-conversion-'));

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

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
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
  const readiness = await import(pathToFileURL(join(tempDir, 'ratioReadiness.mjs')).href);
  const model = await import(pathToFileURL(join(tempDir, 'ratioPageModel.mjs')).href);

  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const csv = [
    header,
    'Ribs de porc cuit BBQ pièce 550 G JPAC à la pcs (surg) -p;88;Cuisine;pièce',
    'Farine kg;13.4;Cuisine;au Kg',
    'Huile olive;6;Cuisine;au L',
    'Sirop menthe;3;Cuisine;bouteille',
    'Beurre doux;4;Cuisine;à l unité',
    'Pâtes sèches;7;Cuisine;pièce',
    'Crème;2;Cuisine;au Kg',
    'Vin rouge 75 cl;5;Cuisine;bouteille',
    'Lait;5;Cuisine;pièce',
  ].join('\n');
  const csvByMonth = { sep: csv, jun: csv };
  const ok = (alias) => Object.fromEntries(['sep', 'jun'].map(month => [month, { status: 'ok', alias }]));
  const make = (id, alias, extra = {}) => ({
    id, name: extra.name ?? alias, searchName: alias, supplierId: 's', salesHistory: {}, ratioImportLinks: ok(alias), ...extra,
  });

  const cases = {
    // import pièce, produit au kg : 550 G lu dans le nom du fichier -> 1,818 pièce par kg
    ribs: make('ribs', 'Ribs de porc cuit BBQ pièce 550 G JPAC à la pcs (surg) -p', { name: 'Ribs porc cuit sauce barbecue s/v Sx(550gx4) carton 11 Kg JPAC', storageUnit: 'au Kg', packagingUnit: 'carton', importDivisor: '' }),
    // import kg, produit pièce : poids du conditionnement -> 0,15 kg par pièce (règle d'origine, inchangée)
    farine: make('farine', 'Farine kg', { storageUnit: 'pièce', packagingUnit: 'sachet 150 g', importDivisor: '' }),
    // import L, produit bouteille : volume lu dans le nom -> 0,7 L par bouteille
    huile: make('huile', 'Huile olive', { name: 'Huile olive bouteille 70 cl', storageUnit: 'bouteille', importDivisor: '' }),
    // import bouteille, produit au L : 1 / 0,75 L = 1,333 bouteille par L
    vin: make('vin', 'Vin rouge 75 cl', { storageUnit: 'au L', importDivisor: '' }),
    // import bouteille, produit carton : pas de poids ni de volume -> champ vide
    sirop: make('sirop', 'Sirop menthe', { storageUnit: 'carton', importDivisor: '' }),
    // mêmes unités (écritures différentes) : rien ne change
    beurre: make('beurre', 'Beurre doux', { storageUnit: "à l'unité", importDivisor: '' }),
    pates: make('pates', 'Pâtes sèches', { storageUnit: 'pièce', importDivisor: '' }),
    // unité du produit inconnue : rien ne change
    creme: make('creme', 'Crème', { importDivisor: '' }),
    // conversion déjà validée : rien ne change
    lait: make('lait', 'Lait', { storageUnit: 'au Kg', importDivisor: 2, ratioOrigins: { divisor: 'user' } }),
  };
  const products = deepFreeze(Object.values(cases));
  const before = JSON.stringify(products);
  const viewOf = (month) => matching.reconcileProductsForDisplay(
    products, [{ supplierId: 's', month }], csvByMonth, () => true,
  );
  const byId = (list) => Object.fromEntries(list.map(product => [product.id, product]));
  const view = byId(viewOf('sep'));

  // Produits À vérifier avec une conversion proposée ou à saisir ; les autres restent Prêt.
  const notReady = Object.values(view).filter(product => !readiness.isRatioLinkReady(product, 'sep')).map(product => product.id).sort();
  assert.deepEqual(notReady, ['farine', 'huile', 'ribs', 'sirop', 'vin'], 'conversion à vérifier dans les deux sens, jamais pour les mêmes unités ni une unité inconnue');
  assert.equal(view.ribs.importDivisor, 1.818, 'Ribs : 550 G donne 1,818 pièce par kg');
  assert.equal(view.farine.importDivisor, 0.15, 'kg → pièce : règle d’origine conservée (0,15)');
  assert.equal(view.huile.importDivisor, 0.7, 'L → bouteille : 70 cl donne 0,7');
  assert.equal(view.vin.importDivisor, 1.333, 'bouteille → L : 75 cl donne 1,333');
  assert.equal(view.sirop.ratioImportLinks.sep.status, 'divisorToConfirm', 'pièce ↔ carton : sans valeur lisible, champ vide');
  assert.equal(view.sirop.importDivisor, '');
  assert.equal(view.beurre, cases.beurre, 'mêmes unités : même objet');
  assert.equal(view.creme, cases.creme, 'unité du produit inconnue : même objet');
  assert.equal(view.lait, cases.lait, 'conversion déjà validée : même objet');

  // Affichage en lecture seule : les produits gelés d'entrée ne sont jamais modifiés.
  assert.equal(JSON.stringify(products), before);

  // Cartes : une carte de conversion par produit concerné, valeur proposée préremplie, unités réelles.
  const cards = Object.fromEntries(model.buildReviewCards({
    products: Object.values(view), allProducts: Object.values(view), month: 'sep', csvByMonth, months: ['jun', 'sep'], isLegacyFrozen: () => false,
  }).map(card => [card.productId, card]));
  assert.deepEqual(Object.keys(cards).sort(), ['farine', 'huile', 'ribs', 'sirop', 'vin']);
  Object.values(cards).forEach(card => assert.equal(card.kind, 'conversion'));
  assert.equal(cards.ribs.currentDivisor, 1.818);
  assert.match(cards.ribs.unitLabel, /1 kg = … pièce/, 'sens explicite avec les unités réelles et leurs accents');
  assert.equal(cards.ribs.productUnit, 'kg');
  assert.equal(cards.ribs.importUnit, 'pièce');
  assert.match(cards.huile.unitLabel, /1 bouteille = … L/);
  assert.match(cards.vin.unitLabel, /1 L = … bouteille/);
  assert.equal(cards.sirop.currentDivisor, undefined, 'sans valeur lisible, le champ est vide');

  // « Valider la conversion » : écrit sur le produit, retenue pour les autres mois comme un nom confirmé.
  const validated = matching.confirmRatioDivisor(cases.ribs, 'sep', 1.818);
  assert.equal(validated.importDivisor, 1.818);
  assert.equal(validated.ratioOrigins.divisor, 'user');
  assert.equal(readiness.isRatioLinkReady(validated, 'sep'), true);
  const afterValidation = matching.reconcileProductsForDisplay([validated], [{ supplierId: 's', month: 'jun' }], csvByMonth, () => true)[0];
  assert.equal(afterValidation, validated, 'mois suivant : plus de conversion à confirmer');
  assert.equal(readiness.isRatioLinkReady(afterValidation, 'jun'), true, 'et le produit y est Prêt');

  // Le réimport (rapprochement complet) applique la même règle aux produits liés.
  const reimported = matching.reconcileRatioProducts(
    [make('ribs2', 'Ribs de porc cuit BBQ pièce 550 G JPAC à la pcs (surg) -p', { storageUnit: 'au Kg', importDivisor: '', ratioImportLinks: {} })],
    { month: 'sep', csvByMonth, isProductOpen: () => true },
  )[0];
  assert.equal(reimported.importDivisor, 1.818);
  assert.equal(reimported.ratioOrigins.divisor, 'auto');

  // Aucune liste de produits ni de marques dans la règle.
  const source = readFileSync(join(root, 'src', 'utils', 'ratioImportMatching.ts'), 'utf8');
  assert.doesNotMatch(source, /Ribs|Crispy|JPAC|Orangina/i, 'aucun produit en dur');

  console.log('Conversion générique OK : sens kg ↔ pièce, L ↔ bouteille, pièce ↔ carton, valeur lue dans le nom, retenue aux mois suivants.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
