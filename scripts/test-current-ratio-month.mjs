import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-current-month-'));

try {
  const path = join(root, 'src', 'utils', 'currentRatioMonth.ts');
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tempDir, 'currentRatioMonth.mjs'), outputText, 'utf8');
  const m = await import(pathToFileURL(join(tempDir, 'currentRatioMonth.mjs')).href);

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const resolve = (withInventory, importedAt = {}, periodTo = {}) => m.resolveCurrentRatioMonth({
    months: MONTHS,
    hasInventory: (month) => withInventory.includes(month),
    importedAt,
    periodTo,
  });

  // Aucune date nulle part : rien n'est déduit.
  assert.equal(resolve(['dec', 'jan']), undefined, 'Sans aucune date ni période, aucun mois par défaut');
  assert.equal(resolve([]), undefined);

  // Changement d'année : décembre importé avant janvier, puis janvier devient le mois en cours.
  assert.equal(resolve(['dec'], { dec: '2026-12-28T09:00:00.000Z' }), 'dec');
  assert.equal(
    resolve(['jan', 'dec'], { dec: '2026-12-28T09:00:00.000Z', jan: '2027-01-10T08:30:00.000Z' }),
    'jan',
    'Janvier importé après décembre est le mois en cours, malgré l’ordre janvier → décembre',
  );
  assert.equal(
    resolve(['jan', 'dec'], { dec: '2027-01-02T00:00:00.000Z', jan: '2026-12-30T00:00:00.000Z' }),
    'dec',
    'La date d’import décide, pas la position du mois dans l’année',
  );

  // Mois sans date d'import : fin de période du fichier ; sinon le plus ancien.
  assert.equal(resolve(['dec', 'jan'], { jan: '2027-01-10T08:30:00.000Z' }, { dec: '31/12/2026' }), 'jan');
  assert.equal(resolve(['dec', 'jan'], {}, { dec: '31/12/2026', jan: '31/01/2027' }), 'jan');
  assert.equal(resolve(['dec', 'jan'], { dec: '2026-12-28T09:00:00.000Z' }), 'dec', 'Un mois sans date compte comme le plus ancien');
  assert.equal(resolve(['mar'], {}, { mar: '31/02/2027' }), undefined, 'Une période invalide n’est pas une date');
  assert.equal(m.parseFrenchDateUtc('05/01/2027'), Date.UTC(2027, 0, 5));

  // Un mois dont l'inventaire a été supprimé ne peut pas être le mois en cours.
  assert.equal(resolve(['dec'], { dec: '2026-12-28T09:00:00.000Z', jan: '2027-01-10T08:30:00.000Z' }), 'dec');

  // Égalité exacte entre les deux plus récents : aucune déduction.
  assert.equal(resolve(['jan', 'feb'], { jan: '2027-01-10T08:30:00.000Z', feb: '2027-01-10T08:30:00.000Z' }), undefined);

  // Câblage : les commandes n'utilisent plus le mois de travail, et affichent la consigne sans mois.
  const guard = readFileSync(join(root, 'src', 'components', 'OrderAnomalyGuard.tsx'), 'utf8');
  assert.match(guard, /state\.currentRatioMonth/);
  assert.doesNotMatch(guard, /state\.importTargetMonth/);
  assert.match(readFileSync(join(root, 'src', 'pages', 'SupplierOrderPage.tsx'), 'utf8'), /Choisissez le mois en cours/);

  console.log('Mois en cours OK : date d’import, changement d’année, mois sans date et absence de déduction.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
