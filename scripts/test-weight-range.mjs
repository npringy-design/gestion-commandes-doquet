// Poids lus dans un libellé : une fourchette n'est jamais lue comme une seule borne ; seul le poids
// annoncé après « pièce » est retenu ; sans lui, aucun poids n'est proposé. Règle générique.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.weight-range-'));
try {
  const path = join(root, 'src', 'utils', 'ratioImportNames.ts');
  writeFileSync(join(tempDir, 'ratioImportNames.mjs'), ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const { readWeightsInKg: read } = await import(pathToFileURL(join(tempDir, 'ratioImportNames.mjs')).href);

  // Fourchette + poids après « pièce » : ce poids seul.
  assert.deepEqual(read('Magret de canard cru (env. 250/350g) pièce 275 g ROUGIE'), [0.275]);
  assert.deepEqual(read('Poulet (env. 1/1.2 kg) pièce 1.1 kg'), [1.1]);
  assert.deepEqual(read('Filet 150/200 g pièces de 175 g'), [0.175]);
  // Fourchette sans poids après « pièce » : rien (jamais une seule borne).
  assert.deepEqual(read('Concombre droit 400/500g pièces'), []);
  assert.deepEqual(read('Saumon pavé 150/170g carton 5 Kg DIRECT OCEAN'), []);
  assert.deepEqual(read('Cube de colin 25/30g colis 5 Kg'), []);
  assert.deepEqual(read('Filet 150/200 g pièce 175 g pièce 180 g'), [], 'deux poids annoncés après pièce : ambigu');
  // Sans fourchette : lecture inchangée.
  assert.deepEqual(read('seau 2.75 Kg'), [2.75]);
  assert.deepEqual(read('pièce 150 G'), [0.15]);
  assert.deepEqual(read('Fish kids env 40g carton 7.5 Kg'), [0.04, 7.5]);
  assert.deepEqual(read('Tortilla blé 30cm/91g env. sachet'), [0.091], '30cm/91g n’est pas une fourchette de poids');
  assert.deepEqual(read(undefined), []);
  const source = readFileSync(path, 'utf8');
  assert.doesNotMatch(source, /magret|saumon|concombre|rougie/i, 'aucun nom de produit dans le code');
  console.log('Poids : fourchette ignorée sauf poids annoncé après « pièce ».');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
