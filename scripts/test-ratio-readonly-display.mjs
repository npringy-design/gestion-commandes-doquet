// Affichage de Calcul vente ratio en LECTURE SEULE : ouvrir la page, choisir un mois ou changer de
// fournisseur n'écrit rien. On n'écrit qu'à l'import ou sur un geste de l'utilisateur.
//
// Pas de bibliothèque de rendu (aucune dépendance ajoutée) : le test couvre (1) les fonctions que la
// page appelle pour calculer son affichage, sur des produits GELÉS en profondeur (toute mutation
// lèverait une erreur) et sur les 12 mois × tous les fournisseurs, et (2) le code de la page : aucun
// effet n'appelle une action d'écriture.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-readonly-display-'));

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
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching'].forEach(transpile);
  const matching = await import(pathToFileURL(join(tempDir, 'ratioImportMatching.mjs')).href);

  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const suppliers = ['doquet', 'vins', 'pomona'];
  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const csv = [
    header,
    'Beurre doux;4;Cuisine;à la pièce',
    'Pain losange 40g;50;Cuisine;à la pièce',
    'Moutarde forte;1;Cuisine;à la pièce',
  ].join('\n');
  // Un CSV par mois : certains mois sans inventaire, d'autres avec.
  const csvByMonth = Object.fromEntries(months.filter((_, index) => index % 2 === 0).map(month => [month, csv]));

  const make = (id, supplierId, searchName, extra = {}) => ({
    id, name: searchName, searchName, supplierId, salesHistory: {}, ...extra,
  });
  const products = deepFreeze([
    make('a', 'doquet', 'Beurre doux'),
    make('b', 'doquet', 'Pain losange 45g'),
    make('c', 'vins', 'Moutarde forte', { ratioImportLinks: { jan: { status: 'ok', alias: 'Moutarde forte' } } }),
    make('d', 'pomona', 'Produit absent', { salesHistory: { jan: 3 } }),
    make('e', 'pomona', 'Beurre doux'),
  ]);
  const before = JSON.stringify(products);

  let changedViews = 0;
  months.forEach((month) => {
    suppliers.forEach((supplierId) => {
      const view = matching.reconcileProductsForDisplay(
        products,
        [{ supplierId, month }],
        csvByMonth,
        () => true,
      );
      if (view !== products) changedViews++;
      if (!csvByMonth[month]) assert.equal(view, products, `Mois sans inventaire (${month}) : liste inchangée, même référence`);
    });
    // Tous les fournisseurs d'un coup, comme à l'ouverture de la page.
    matching.reconcileProductsForDisplay(
      products,
      suppliers.map(supplierId => ({ supplierId, month })),
      csvByMonth,
      () => true,
    );
  });
  assert.ok(changedViews > 0, 'Le rapprochement en mémoire produit bien un affichage (sinon le test ne prouve rien)');
  assert.equal(JSON.stringify(products), before, 'Les produits enregistrés ne sont jamais modifiés par l’affichage');

  const view = matching.reconcileProductsForDisplay(products, [{ supplierId: 'doquet', month: 'jan' }], csvByMonth, () => true);
  assert.equal(view.find(p => p.id === 'a').ratioImportLinks.jan.status, 'ok', 'La liaison est visible à l’écran…');
  assert.equal(products.find(p => p.id === 'a').ratioImportLinks, undefined, '… mais rien n’est écrit dans le produit enregistré');
  const again = matching.reconcileProductsForDisplay(view, [{ supplierId: 'doquet', month: 'jan' }], csvByMonth, () => true);
  assert.equal(again, view, 'Un mois déjà rapproché ne change plus (stable, sans nouvelle liste)');

  // Produit figé : jamais rapproché à l'affichage.
  const frozenView = matching.reconcileProductsForDisplay(products, [{ supplierId: 'doquet', month: 'jan' }], csvByMonth, product => product.id !== 'a');
  assert.equal(frozenView.find(p => p.id === 'a').ratioImportLinks, undefined);

  // --- Code de la page : aucun effet n'écrit ---
  const pageSource = readFileSync(join(root, 'src', 'pages', 'RatiosPage.tsx'), 'utf8');
  assert.doesNotMatch(pageSource, /reconcileRatioMonth/, 'La page n’appelle plus le rapprochement qui écrit');
  assert.match(pageSource, /reconcileProductsForDisplay\(/);
  const effects = [...pageSource.matchAll(/React\.useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[/g)].map(match => match[1]);
  assert.ok(effects.length >= 2, 'Les effets de la page sont bien repérés');
  effects.forEach((body) => {
    assert.doesNotMatch(
      body,
      /state\.(add|remove|mark|confirm|reconcile|toggle|delete|register|set(?!RatioTab))\w*|setProducts|persist/,
      `Un effet de la page écrit : ${body.trim().slice(0, 80)}`,
    );
  });

  console.log('Affichage en lecture seule OK : 12 mois, tous les fournisseurs, produits gelés intacts, aucun effet d’écriture.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
