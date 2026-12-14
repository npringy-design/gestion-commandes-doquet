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

  // Une ligne par rôle, jamais un bloc global.
  const settings = { columns: { productName: 'nom interne', consumptionValue: 'quantite vendue' }, importedAt: {} };
  const rows = m.buildInventorySettingsRows(settings);
  assert.equal(rows.size, 2);
  assert.ok(rows.has('inventoryColumn:productName') && rows.has('inventoryColumn:consumptionValue'));
  const rebuilt = m.reconstructInventorySettings(Object.fromEntries(rows));
  assert.deepEqual(rebuilt.columns, settings.columns);
  assert.equal(m.reconstructInventorySettings({ covers: {} }), undefined, 'Sans ligne concernée, rien n’est écrasé');
  assert.equal(m.reconstructInventorySettings({ 'inventoryColumn:inconnu': { header: 'x' } }).columns.inconnu, undefined);
  assert.equal(m.reconstructInventorySettings({ 'ratioIgnoredLabel:pain': { key: 'pain' } }), undefined, 'Les libellés ignorés n’existent plus');

  // Reprise cloud : un choix local récent absent du cloud est conservé, sinon le cloud fait foi.
  const cloud = { columns: { consumptionValue: 'quantite vendue' }, importedAt: {} };
  const local = { columns: { productName: 'nom interne', consumptionValue: 'autre' }, importedAt: {} };
  const kept = m.keepLocallyNewerInventorySettings(
    cloud, local, { 'inventoryColumn:consumptionValue': {} },
    { 'inventoryColumn:productName': '2026-12-13T10:00:00.000Z' },
  );
  assert.equal(kept.columns.productName, 'nom interne');
  assert.equal(kept.columns.consumptionValue, 'quantite vendue', 'Le cloud fait foi quand la ligne y est');
  assert.equal(m.keepLocallyNewerInventorySettings(cloud, local, {}, {}).columns.productName, undefined);

  // Date d'import : une ligne par mois, ISO UTC, même portée que inventoryPeriod (site + mois).
  const dated = { columns: {}, importedAt: { jan: '2027-01-10T08:30:00.000Z', dec: '2026-12-28T09:00:00.000Z' } };
  const datedRows = m.buildInventorySettingsRows(dated);
  assert.equal(datedRows.size, 2);
  assert.deepEqual(datedRows.get('inventoryImportedAt:jan'), { month: 'jan', at: '2027-01-10T08:30:00.000Z' });
  assert.deepEqual(m.reconstructInventorySettings(Object.fromEntries(datedRows)).importedAt, dated.importedAt);
  assert.deepEqual(m.reconstructInventorySettings({ 'inventoryImportedAt:feb': { month: 'feb', at: 'pas une date' } }).importedAt, {}, 'Une date invalide est ignorée');
  const keptDates = m.keepLocallyNewerInventorySettings(
    { columns: {}, importedAt: { dec: '2026-12-28T09:00:00.000Z' } },
    { columns: {}, importedAt: { jan: '2027-01-10T08:30:00.000Z', dec: '2026-12-01T00:00:00.000Z' } },
    { 'inventoryImportedAt:dec': {} },
    { 'inventoryImportedAt:jan': '2027-01-10T08:31:00.000Z' },
  );
  assert.equal(keptDates.importedAt.jan, '2027-01-10T08:30:00.000Z', 'Une date écrite ici et pas encore au cloud est conservée');
  assert.equal(keptDates.importedAt.dec, '2026-12-28T09:00:00.000Z', 'Le cloud fait foi quand la ligne y est');

  // Garde-fous de câblage : stockage par ligne, pas de blob global.
  const persistence = readFileSync(join(root, 'src/hooks/useAppStatePersistence.ts'), 'utf8');
  assert.match(persistence, /buildInventorySettingsRows\(inventorySettings\)/);
  assert.doesNotMatch(persistence, /persistAppState\('inventorySettings'/, 'Jamais de bloc global inventorySettings');
  assert.doesNotMatch(persistence, /ratioIgnoredLabel|IGNORED_LABEL/, 'Plus de libellés ignorés');
  const page = readFileSync(join(root, 'src/pages/RatiosPage.tsx'), 'utf8');
  assert.doesNotMatch(page, /ignoredLabels|ignoreImportLabel/, 'Plus de libellés ignorés dans la page');
  assert.match(page, /InventoryImportSettingsPanel/);

  console.log('Réglages inventaire OK : une ligne par rôle de colonne, reprise cloud sans perte.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
