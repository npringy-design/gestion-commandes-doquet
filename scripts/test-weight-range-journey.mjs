// Parcours complet : import en pièces, produit au kg, libellé « env. 250/350g pièce 275 g » : 275 g retenu,
// proposé en diviseur (jamais appliqué sur un diviseur déjà saisi ni sur un mois figé) ;
// fourchette sans poids après « pièce » : aucune proposition.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.weight-journey-'));

const transpile = (fileName) => {
  const sourcePath = join(root, 'src', 'utils', `${fileName}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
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
  const readiness = await import(pathToFileURL(join(tempDir, 'ratioReadiness.mjs')).href);

  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const csv = [
    header,
    'Magret de canard cru (env. 250/350g) pièce 275 g ROUGIE;12;Cuisine;pièce',
    'Magret saisi (env. 250/350g) pièce 275 g ROUGIE;12;Cuisine;pièce',
    'Concombre droit 400/500g pièces;6;Cuisine;pièce',
    'Magret figé (env. 250/350g) pièce 275 g ROUGIE;12;Cuisine;pièce',
  ].join('\n');
  const csvByMonth = { sep: csv, jun: csv };
  const ok = (alias) => Object.fromEntries(['sep', 'jun'].map((month) => [month, { status: 'ok', alias }]));
  const make = (id, alias, extra = {}) => ({
    id, name: alias, searchName: alias, supplierId: 's', salesHistory: {}, ratioImportLinks: ok(alias),
    storageUnit: 'au Kg', importDivisor: '', ...extra,
  });
  const magret = make('magret', 'Magret de canard cru (env. 250/350g) pièce 275 g ROUGIE');
  const saisi = make('saisi', 'Magret saisi (env. 250/350g) pièce 275 g ROUGIE', { importDivisor: 4, ratioOrigins: { divisor: 'user' } });
  const concombre = make('concombre', 'Concombre droit 400/500g pièces');
  const fige = make('fige', 'Magret figé (env. 250/350g) pièce 275 g ROUGIE');
  const products = deepFreeze([magret, saisi, concombre, fige]);
  const before = JSON.stringify(products);
  const byId = (list) => Object.fromEntries(list.map((product) => [product.id, product]));
  const isOpen = (product) => product.id !== 'fige';

  // 1. Import en pièces, produit au kg : 275 g annoncé après « pièce », proposition 1 / 0,275 = 3,636 pièces par kg.
  const proposed = byId(matching.reconcileRatioProducts(products, { month: 'sep', csvByMonth, isProductOpen: isOpen }));
  assert.equal(proposed.magret.importDivisor, 3.636);
  assert.equal(readiness.isRatioLinkReady(proposed.magret, 'sep'), false, 'la proposition reste À vérifier : jamais appliquée seule');
  // 2. Diviseur déjà saisi : conservé.
  assert.equal(proposed.saisi.importDivisor, 4);
  // 3. Fourchette sans poids après « pièce » : aucune proposition (jamais une borne comme 0,5 kg), reste À vérifier.
  assert.equal(proposed.concombre.importDivisor, '');
  assert.equal(readiness.isRatioLinkReady(proposed.concombre, 'sep'), false);
  // 4. Mois figé (produit fermé) : strictement inchangé.
  assert.deepEqual(proposed.fige, fige);
  // 5. Affichage en lecture seule : mêmes propositions, entrées jamais modifiées.
  const view = byId(matching.reconcileProductsForDisplay(products, [{ supplierId: 's', month: 'sep' }], csvByMonth, isOpen));
  assert.equal(view.magret.importDivisor, 3.636);
  assert.equal(view.saisi.importDivisor, 4);
  assert.equal(view.concombre.importDivisor, '');
  assert.deepEqual(view.fige, fige);
  assert.equal(JSON.stringify(products), before, 'les produits d’entrée ne sont jamais modifiés');
  // 6. Ré-import du même mois : résultat identique.
  const again = byId(matching.reconcileRatioProducts(Object.values(proposed), { month: 'sep', csvByMonth, isProductOpen: isOpen }));
  assert.equal(again.magret.importDivisor, 3.636);
  assert.equal(again.saisi.importDivisor, 4);
  console.log('Magret : 275 g proposé, diviseur saisi et mois figé intacts, fourchette seule sans proposition.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
