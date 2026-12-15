// Enregistrement d'une trame : un produit absent de la trame est gardé et remis dans la trame par défaut ;
// sa suppression demande un clic explicite.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readOrderTemplateSources } from './helpers/order-template-sources.mjs';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(root, '.template-keep-'));
try {
  ['orderTemplateCatalog', 'templateHistoryTransfer', 'ratioImportNames'].forEach((name) => {
    const path = join(root, 'src', 'utils', `${name}.ts`);
    writeFileSync(join(tempDir, `${name}.mjs`), ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"), 'utf8');
  });
  const catalog = await import(pathToFileURL(join(tempDir, 'orderTemplateCatalog.mjs')).href);

  const names = ['Angus', 'Camembert', 'Magret', 'Saumon'];
  const products = names.map((name, index) => ({ id: `p${index}`, supplierId: 's', name, salesHistory: {} }));
  const rowOf = (index) => ({ id: `r${index}`, productId: `p${index}`, article: names[index], storageUnit: '', packagingUnit: 'pièce' });
  const result = {
    linkedRows: [rowOf(0), rowOf(2), rowOf(3)],
    updates: [], creations: [], removals: [products[1]], productIdsToOpen: [], duplicateCount: 0,
  };
  const order = (rows) => rows.map((row) => row.productId).join(',');

  const kept = catalog.keepRemovedProductsInTemplate(result, ['p1'], products, 's');
  assert.deepEqual(kept.removals, [], 'le produit gardé n’est plus supprimé');
  assert.equal(order(kept.linkedRows), 'p0,p1,p2,p3', 'et revient à sa place d’origine');
  assert.equal(result.removals.length, 1, 'le plan d’origine n’est pas modifié');

  const deleted = catalog.keepRemovedProductsInTemplate(result, [], products, 's');
  assert.equal(deleted, result, 'aucun produit gardé : plan inchangé, suppression appliquée');
  assert.equal(deleted.removals.length, 1);

  const dialog = read('src', 'components', 'TemplateSavePlanDialog.tsx');
  assert.match(dialog, /Garder et remettre dans la trame/);
  assert.match(dialog, /Supprimer définitivement/);
  assert.match(dialog, /choiceClass\(!willDelete\)/, 'garder est sélectionné par défaut');
  assert.match(dialog, /useState<Set<string>>\(\(\) => new Set\(\)\);\n\s+\/\/ Une suppression demande toujours un clic/, 'aucune suppression par défaut');
  assert.match(dialog, /\.filter\(removed => !reused\.has\(removed\.id\) && !deletedIds\.has\(removed\.id\)\)/, 'seuls les produits non supprimés explicitement sont gardés');
  assert.doesNotMatch(dialog, /Produits supprimés définitivement \(\$\{deletedCount\}\)|supprimés du catalogue avec leur historique/, 'ancienne annonce de suppression automatique retirée');
  const page = readOrderTemplateSources(root);
  assert.match(page, /keepRemovedProductsInTemplate\(plannedResult, keptProductIds, products, selectedSupplierId\)/);
  assert.match(page, /commitTemplateSave\(plan\.result, transfers, keptProductIds\)/);
  console.log('Trame : produit absent gardé par défaut, suppression explicite.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
