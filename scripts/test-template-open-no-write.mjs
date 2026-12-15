// Ouvrir une trame n'écrit rien en base : les lignes relues sont déclarées en lecture seule, et la
// sauvegarde automatique, le démontage et le changement d'onglet n'écrivent qu'après un vrai changement.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readOrderTemplateSources } from './helpers/order-template-sources.mjs';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(root, '.template-open-'));
try {
  const path = join(root, 'src', 'utils', 'appStateWriteGuard.ts');
  writeFileSync(join(tempDir, 'guard.mjs'), ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const guard = await import(pathToFileURL(join(tempDir, 'guard.mjs')).href);

  guard.declareReadOnlyAppStateValue('orderTemplateRows', '[{"a":1}]');
  assert.equal(guard.consumeReadOnlyAppStateValue('orderTemplateRows', '[{"a":2}]'), false, 'une autre valeur (vraie modification) reste enregistrée');
  assert.equal(guard.consumeReadOnlyAppStateValue('orderTemplatesBySupplier', '[{"a":1}]'), false, 'autre clé : jamais ignorée');
  assert.equal(guard.consumeReadOnlyAppStateValue('orderTemplateRows', '[{"a":1}]'), true, 'la valeur relue n’est pas écrite');
  assert.equal(guard.consumeReadOnlyAppStateValue('orderTemplateRows', '[{"a":1}]'), false, 'déclaration consommée une seule fois : la même valeur ressaisie plus tard s’enregistre');

  const persistence = read('src', 'hooks', 'useAppStatePersistence.ts');
  const consumeAt = persistence.indexOf('consumeReadOnlyAppStateValue(key, signature)');
  assert.ok(consumeAt > 0 && consumeAt < persistence.indexOf('scheduleReliableAppStateSave('), 'la garde précède toute écriture');

  const page = readOrderTemplateSources(root);
  assert.equal((page.match(/declareTemplateRowsReadOnly\(resolvedRows\)/g) || []).length, 2, 'ouverture et changement d’onglet déclarent les lignes relues');
  assert.match(page, /Rien n'a changé depuis l'ouverture/);
  assert.match(page, /if \(selectedSupplierId && isTemplateDirty\(\)\)/, 'le changement d’onglet n’écrit que si la trame a changé');
  assert.match(page, /baselineSignatureRef\.current === null \|\| stableStringify\(rows\) === baselineSignatureRef\.current\)\) return;/, 'le démontage n’écrit que si la trame a changé');
  console.log('Trame : ouvrir ou quitter sans modification n’écrit rien.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
