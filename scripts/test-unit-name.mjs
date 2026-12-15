// Comparaison d'unités : casse, accents et préfixes (« au », « à la », « à l' », « par », « à ») ignorés.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.unit-name-'));
try {
  const sourcePath = join(root, 'src', 'utils', 'ratioImportNames.ts');
  writeFileSync(join(tempDir, 'ratioImportNames.mjs'), ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const { normalizeUnitName } = await import(pathToFileURL(join(tempDir, 'ratioImportNames.mjs')).href);

  const same = (a, b) => assert.equal(normalizeUnitName(a), normalizeUnitName(b), `« ${a} » doit valoir « ${b} »`);
  same('A boîte', 'boite');
  same('à boîte', 'Boîte');
  same('A boîte', 'à la boîte');
  same('au Kg', 'kg');
  same('au Kg au Kg', 'au kg au kg');
  same('à l\'unité', 'unité');
  same('à l unité', 'unite');
  same('Pièce', 'pièce');
  same('au l', 'l');
  same('par colis', 'colis');
  assert.notEqual(normalizeUnitName('boîte'), normalizeUnitName('kg'));
  assert.equal(normalizeUnitName('a'), 'a', 'une unité réduite à « a » n’est pas vidée');
  assert.equal(normalizeUnitName(undefined), '');
  console.log('Unités : « A boîte » et variantes comparées comme « boîte ».');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
