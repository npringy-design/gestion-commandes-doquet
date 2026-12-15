// Une ligne remise dans la trame reprend sa place d'origine (celle du catalogue), pas la fin de liste.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readOrderTemplateSources } from './helpers/order-template-sources.mjs';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.template-restore-'));
try {
  ['orderTemplateCatalog', 'templateHistoryTransfer', 'ratioImportNames'].forEach((name) => {
    const path = join(root, 'src', 'utils', `${name}.ts`);
    writeFileSync(join(tempDir, `${name}.mjs`), ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"), 'utf8');
  });
  const catalog = await import(pathToFileURL(join(tempDir, 'orderTemplateCatalog.mjs')).href);

  const names = ['Angus', 'Bavette', 'Grimbergen Blanche', 'Grimbergen Rouge', 'Magret'];
  const products = names.map((name, index) => ({ id: `p${index}`, supplierId: 's', name, salesHistory: {} }));
  products.push({ id: 'other', supplierId: 'autre', name: 'Autre', salesHistory: {} });
  const rowOf = (index) => ({ id: `template-p${index}`, productId: `p${index}`, article: names[index], storageUnit: '', packagingUnit: 'pièce' });
  const order = (rows) => rows.map((row) => row.productId).join(',');

  // Une ligne du milieu retirée puis remise : retour entre ses voisines.
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(0), rowOf(1), rowOf(3), rowOf(4)], [rowOf(2)], products, 's')), 'p0,p1,p2,p3,p4');
  // Première ligne : tête de trame. Dernière ligne : fin de trame.
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(1), rowOf(2), rowOf(3), rowOf(4)], [rowOf(0)], products, 's')), 'p0,p1,p2,p3,p4');
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(0), rowOf(1)], [rowOf(4)], products, 's')), 'p0,p1,p4');
  // Plusieurs lignes consécutives remises ensemble.
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(0), rowOf(4)], [rowOf(1), rowOf(2), rowOf(3)], products, 's')), 'p0,p1,p2,p3,p4');
  // Trame vide : ordre du catalogue ; ordre propre de la trame préservé pour les lignes déjà là.
  assert.equal(order(catalog.insertRestoredTemplateRows([], [rowOf(2), rowOf(0)], products, 's')), 'p0,p2');
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(4), rowOf(0)], [rowOf(2)], products, 's')), 'p4,p0,p2');
  // Ligne déjà présente : jamais dupliquée ; ligne sans produit connu : en fin de trame.
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(0), rowOf(1)], [rowOf(1)], products, 's')), 'p0,p1');
  const orphan = { id: 'x', productId: 'inconnu', article: 'Inconnu', storageUnit: '', packagingUnit: 'pièce' };
  assert.equal(order(catalog.insertRestoredTemplateRows([rowOf(0)], [orphan], products, 's')), 'p0,inconnu');

  const page = readOrderTemplateSources(root);
  assert.match(page, /insertRestoredTemplateRows\(prev, restoredRows, products, selectedSupplierId\)/);
  assert.doesNotMatch(page, /\[\.\.\.prev, \.\.\.restoredRows\]/);
  console.log('Trame : une ligne remise reprend sa place d’origine.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
