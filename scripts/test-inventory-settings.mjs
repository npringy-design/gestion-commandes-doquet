import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.inventory-settings-'));
const compile = (rel, out, replacements = []) => {
  const path = join(root, rel);
  let { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  });
  replacements.forEach(([from, to]) => { outputText = outputText.split(from).join(to); });
  writeFileSync(join(tempDir, out), outputText, 'utf8');
};

try {
  compile('src/config/columnKeywords.ts', 'columnKeywords.mjs');
  compile('src/utils/inventoryColumns.ts', 'inventoryColumns.mjs', [["'../config/columnKeywords'", "'./columnKeywords.mjs'"]]);
  compile('src/hooks/inventorySettingsModel.ts', 'inventorySettingsModel.mjs', [["'../utils/inventoryColumns'", "'./inventoryColumns.mjs'"]]);
  const m = await import(pathToFileURL(join(tempDir, 'inventorySettingsModel.mjs')).href);

  // Une ligne par élément, jamais un bloc global.
  const settings = {
    columns: { productName: 'nom interne', consumptionValue: 'quantite vendue' },
    ignoredLabels: [{ key: 'sauce maison', label: 'Sauce maison' }, { key: 'pain', label: 'Pain' }],
  };
  const rows = m.buildInventorySettingsRows(settings);
  assert.equal(rows.size, 4);
  assert.ok(rows.has('inventoryColumn:productName') && rows.has('ratioIgnoredLabel:sauce%20maison'));

  // Aller-retour : lignes -> réglages ; réactivation par marqueur de suppression.
  const values = Object.fromEntries(rows);
  const rebuilt = m.reconstructInventorySettings(values);
  assert.deepEqual(rebuilt.columns, settings.columns);
  assert.deepEqual(rebuilt.ignoredLabels.map(i => i.key), ['pain', 'sauce maison']);
  const reactivated = m.reconstructInventorySettings({
    ...values,
    'ratioIgnoredLabel:pain': m.createIgnoredLabelTombstone('pain'),
  });
  assert.deepEqual(reactivated.ignoredLabels.map(i => i.key), ['sauce maison'], 'Réactiver = marqueur de suppression');
  assert.equal(m.reconstructInventorySettings({ covers: {} }), undefined, 'Sans ligne concernée, rien n’est écrasé');
  assert.equal(m.reconstructInventorySettings({ 'inventoryColumn:inconnu': { header: 'x' } }).columns.inconnu, undefined);

  // Reprise cloud : un réglage local récent et absent du cloud est conservé, un réglage déjà présent ne l'est pas deux fois.
  const cloud = m.reconstructInventorySettings({ 'ratioIgnoredLabel:pain': { key: 'pain', label: 'Pain' } });
  const local = { columns: { productName: 'nom interne' }, ignoredLabels: [{ key: 'sel', label: 'Sel' }, { key: 'pain', label: 'Pain' }] };
  const kept = m.keepLocallyNewerInventorySettings(
    cloud, local, { 'ratioIgnoredLabel:pain': {} },
    { 'ratioIgnoredLabel:sel': '2026-12-13T10:00:00.000Z', 'inventoryColumn:productName': '2026-12-13T10:00:00.000Z' },
  );
  assert.deepEqual(kept.ignoredLabels.map(i => i.key), ['pain', 'sel']);
  assert.equal(kept.columns.productName, 'nom interne');
  const untouched = m.keepLocallyNewerInventorySettings(cloud, local, { 'ratioIgnoredLabel:pain': {} }, {});
  assert.deepEqual(untouched.ignoredLabels.map(i => i.key), ['pain'], 'Jamais écrit ici : le cloud fait foi');

  // Garde-fous de câblage : stockage par ligne, pas de blob global.
  const persistence = readFileSync(join(root, 'src/hooks/useAppStatePersistence.ts'), 'utf8');
  assert.match(persistence, /buildInventorySettingsRows\(inventorySettings\)/);
  assert.doesNotMatch(persistence, /persistAppState\('inventorySettings'/, 'Jamais de bloc global inventorySettings');
  assert.match(persistence, /createIgnoredLabelTombstone/);
  const page = readFileSync(join(root, 'src/pages/RatiosPage.tsx'), 'utf8');
  assert.match(page, /state\.inventorySettings\.ignoredLabels/);
  assert.match(page, /InventoryImportSettingsPanel/);

  console.log('Réglages inventaire OK : une ligne par élément, réactivation, reprise cloud sans perte.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
