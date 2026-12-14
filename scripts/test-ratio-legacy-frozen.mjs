// Anciens mois figés (ancien figé fournisseur sans surcharge du produit) : ils restent protégés, ne sont
// jamais recalculés par un réimport, affichent « Figé (ancien) » et n'ont un « Défiger » que par produit.
// Aucun ancien mois figé n'existe sur TEST : le comportement est prouvé ici par des données de test.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-legacy-frozen-'));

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
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioFreezeModel', 'ratioImportMatching', 'ratioPageModel'].forEach(transpile);
  const freeze = await import(pathToFileURL(join(tempDir, 'ratioFreezeModel.mjs')).href);
  const matching = await import(pathToFileURL(join(tempDir, 'ratioImportMatching.mjs')).href);
  const pageModel = await import(pathToFileURL(join(tempDir, 'ratioPageModel.mjs')).href);

  const month = 'jun';
  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const oldCsv = [header, 'Beurre doux;4;Cuisine;à la pièce', 'Crème;2;Cuisine;à la pièce'].join('\n');
  const newCsv = [header, 'Beurre doux;99;Cuisine;à la pièce', 'Crème;77;Cuisine;à la pièce'].join('\n');
  const make = (id, searchName, extra = {}) => ({ id, name: searchName, searchName, supplierId: 'c10', salesHistory: {}, ...extra });

  const frozenLink = { jun: { status: 'ok', alias: 'Beurre doux' } };
  const products = [
    make('f1', 'Beurre doux', { ratioImportLinks: frozenLink }),
    make('f2', 'Crème', { ratioImportLinks: { jun: { status: 'ok', alias: 'Crème' } } }),
    make('n1', 'Beurre doux', { supplierId: 'autre', ratioImportLinks: frozenLink }),
  ];
  // Ancien figé : tout le fournisseur c10 est figé sur juin (statut global), sans surcharge de produit.
  const legacyMonths = { jun: true };
  const supplierMonths = {};
  let unfrozen = {};
  const frozenOf = (product) => freeze.isRatioProductMonthFrozen(
    legacyMonths, supplierMonths, unfrozen, String(product.supplierId), product.id, month,
  );

  // 1. États affichés : « Figé (ancien) » pour les produits figés, jamais pour les autres.
  assert.equal(pageModel.getRatioRowState(products[0], month, frozenOf(products[0])), 'legacyFrozen');
  assert.equal(pageModel.getRatioRowState(products[1], month, frozenOf(products[1])), 'legacyFrozen');
  const counts = pageModel.countRatioStates(products.slice(0, 2), month, frozenOf);
  assert.deepEqual({ ...counts }, { total: 2, ready: 0, toReview: 0, legacyFrozen: 2 });

  // 2. Un réimport (rapprochement complet, pas seulement « les manquants ») ne touche jamais un produit figé.
  const frozenBefore = JSON.stringify(products.slice(0, 2));
  const afterReimport = matching.reconcileRatioProducts(products, {
    month,
    csvByMonth: { [month]: newCsv },
    isProductOpen: (product) => !frozenOf(product),
    onlyMissing: false,
  });
  assert.equal(JSON.stringify(afterReimport.slice(0, 2)), frozenBefore, 'les produits figés ne sont pas recalculés par un réimport');
  assert.equal(afterReimport[0], products[0], 'même objet : aucune écriture à prévoir');
  assert.equal(afterReimport[1], products[1]);
  // Le chemin « Oui, remplacer » écarte aussi les figés, avant de regarder « Prêt ».
  const appState = readFileSync(join(root, 'src', 'hooks', 'useAppState.ts'), 'utf8');
  assert.match(
    appState,
    /options\.replace\s*&&\s*!isRatioProductMonthFrozen\(product\.id, String\(product\.supplierId \|\| 'doquet'\), month\)\s*&&\s*isRatioLinkReady\(old, month\)/,
    'le remplacement ne recalcule que les Prêt non figés',
  );
  assert.match(
    appState,
    /if \(isRatioProductMonthFrozen\(product\.id, String\(product\.supplierId \|\| 'doquet'\), month\)\) frozen\+\+;\s*else if \(isRatioLinkReady\(product, month\)\) ready\+\+;/,
    'la question de réimport compte les figés à part, avant les Prêt',
  );

  // 3. « Défiger » agit sur UN produit : f1 rouvert, f2 reste figé, un autre fournisseur n'est pas concerné.
  unfrozen = freeze.setRatioProductMonthUnfrozen(unfrozen, 'f1', month, true);
  assert.equal(frozenOf(products[0]), false, 'f1 est rouvert');
  assert.equal(frozenOf(products[1]), true, 'f2 reste figé');
  assert.notEqual(pageModel.getRatioRowState(products[0], month, frozenOf(products[0])), 'legacyFrozen');
  assert.equal(pageModel.getRatioRowState(products[1], month, frozenOf(products[1])), 'legacyFrozen');
  // Rouvert, il relit l'inventaire au prochain réimport ; le voisin figé, non.
  const afterOpen = matching.reconcileRatioProducts(products, {
    month,
    csvByMonth: { [month]: newCsv },
    isProductOpen: (product) => !frozenOf(product),
    onlyMissing: false,
  });
  assert.equal(afterOpen[1], products[1], 'f2 toujours intact');

  // 4. Écran : « Figé (ancien) » et « Défiger » n'existent que pour ces produits ; aucune tuile fournisseur.
  const page = readFileSync(join(root, 'src', 'pages', 'RatiosPage.tsx'), 'utf8');
  const panel = readFileSync(join(root, 'src', 'components', 'RatioProductPanel.tsx'), 'utf8');
  const table = readFileSync(join(root, 'src', 'components', 'RatiosTable.tsx'), 'utf8');
  assert.equal((panel.match(/Défiger/g) ?? []).length, 1, 'le mot Défiger : un seul bouton, dans le panneau de détail');
  assert.equal((page.match(/Défiger/g) ?? []).length, 0);
  assert.match(
    panel,
    /rowState === 'legacyFrozen' && canEdit && \(\s*<button[\s\S]*?onClick=\{onUnfreeze\}[\s\S]*?Défiger\s*<\/button>/,
    'le bouton Défiger n’apparaît que sur un produit figé',
  );
  assert.match(page, /onUnfreeze=\{\(\) => state\.toggleProductValidateMonth\(openProduct\.id, monthKey\)\}/, 'et agit sur ce seul produit');
  assert.match(table, /label: 'Figé \(ancien\)'/);
  assert.doesNotMatch(page, /toggleValidateMonth|Refiger|Figer/, 'aucune tuile ne fige ou défige un fournisseur entier');

  console.log('Anciens mois figés OK : protégés, jamais recalculés par un réimport, Défiger par produit uniquement.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
