// Saisie du stock en colisage : le brouillon est écrit après un court délai, à la fermeture de la page
// et au changement de case, sans attendre le blur ; une synchronisation ne remplace pas la frappe.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(root, '.stock-draft-'));
try {
  const sourcePath = join(root, 'src', 'utils', 'stockDraftModel.ts');
  writeFileSync(join(tempDir, 'stockDraftModel.mjs'), ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const m = await import(pathToFileURL(join(tempDir, 'stockDraftModel.mjs')).href);

  // Calcul : colisage 5, « 65 » colis = 325 pièces.
  assert.equal(m.computeStockFromSplit(5, '65', '0'), '325');
  assert.equal(m.computeStockFromSplit(5, '2', '3'), '13');
  assert.equal(m.computeStockFromSplit(5, '', ''), '', 'les deux cases vidées vident le stock');
  assert.equal(m.computeStockFromSplit('', '4', ''), '4', 'sans colisage, 1 pièce par colis');
  assert.equal(m.computeStockFromSplit(5, '-3', 'abc'), '0');

  // Brouillon en cours : écriture prévue pour le produit concerné seulement.
  const products = [
    { id: 'a', stock: 10, packaging: 5 },
    { id: 'b', stock: '', packaging: 6 },
    { id: 'c', stock: 7, packaging: 1 },
  ];
  assert.deepEqual(m.collectStockDraftWrites({}, products), []);
  assert.deepEqual(m.collectStockDraftWrites({ 'b:cases': '3' }, products), [{ productId: 'b', value: '18' }]);
  assert.deepEqual(
    m.collectStockDraftWrites({ 'a:pieces': '2' }, products),
    [{ productId: 'a', value: '12' }],
    'l’autre case garde sa valeur actuelle (2 colis + 2 pièces)',
  );
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '2' }, products), [], 'valeur inchangée : aucune écriture');
  assert.deepEqual(m.collectStockDraftWrites({ 'b:cases': '' }, products), [], 'case vide sur stock vide : rien');
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '', 'a:pieces': '' }, products), [{ productId: 'a', value: '' }]);
  // Effacer une case alors que l'autre affiche un 0 non tapé : le stock redevient vide ; un 0 tapé reste 0.
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '' }, [{ id: 'a', stock: 10, packaging: 5 }]), [{ productId: 'a', value: '' }]);
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '' }, [{ id: 'a', stock: 13, packaging: 5 }]), [{ productId: 'a', value: '3' }], 'Pcs. non nul : conservé');
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '', 'a:pieces': '0' }, [{ id: 'a', stock: 10, packaging: 5 }]), [{ productId: 'a', value: '0' }], '0 tapé : reste 0');
  assert.deepEqual(m.collectStockDraftWrites({ 'a:cases': '0' }, [{ id: 'a', stock: 10, packaging: 5 }]), [{ productId: 'a', value: '0' }], '0 tapé en Col. : reste 0');
  // Une synchronisation reçue change le stock : le calcul repart de la valeur reçue, la frappe reste dans le brouillon.
  assert.deepEqual(
    m.collectStockDraftWrites({ 'a:cases': '4' }, [{ id: 'a', stock: 13, packaging: 5 }]),
    [{ productId: 'a', value: '23' }],
  );
  assert.ok(m.STOCK_DRAFT_DELAY_MS >= 300 && m.STOCK_DRAFT_DELAY_MS <= 1500);

  // Câblage de la page.
  const page = read('src', 'pages', 'SupplierOrderPage.tsx');
  assert.match(page, /STOCK_DRAFT_DELAY_MS/, 'écriture différée pendant la frappe');
  assert.match(page, /window\.setTimeout\(writePendingStockDrafts/);
  assert.match(page, /visibilitychange/);
  assert.match(page, /pagehide/);
  assert.match(page, /flushReliablePendingSaves\(\)/, 'la file est vidée juste après l’écriture du brouillon');
  assert.match(page, /onBlur=\{\(\) => commitStockDraft\(p\.id, field\)\}/);
  assert.match(page, /key in stockDrafts/, 'le brouillon prime sur la valeur synchronisée à l’affichage');

  // Les anciennes fonctions de sauvegarde différée jamais appelées ne reviennent pas.
  const supabaseSource = read('src', 'utils', 'supabase.ts');
  assert.doesNotMatch(supabaseSource, /flushAllPendingSaves|upsertOrderLineStateDebounced/);
  console.log('Stock en colisage : brouillon écrit pendant la frappe, à la fermeture et au changement de case.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
