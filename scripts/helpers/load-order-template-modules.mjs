// Charge les modules TypeScript purs de la trame de commande dans un dossier temporaire.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export const loadOrderTemplateModules = async (names) => {
  const tempDir = mkdtempSync(join(tmpdir(), 'gestion-order-template-'));
  names.forEach((name) => {
    const utilFile = join(process.cwd(), 'src', 'utils', `${name}.ts`);
    // Une dépendance de configuration (src/config) est chargée à plat à côté des modules.
    const utilPath = existsSync(utilFile) ? utilFile : join(process.cwd(), 'src', 'config', `${name}.ts`);
    const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(utilPath, 'utf8'), {
      fileName: utilPath,
      reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
    });
    assert.equal(diagnostics.length, 0, diagnostics.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
    writeFileSync(join(tempDir, `${name}.mjs`), outputText.replace(/from '\.\.?\/(?:config\/)?(\w+)'/g, "from './$1.mjs'"), 'utf8');
  });
  const modules = {};
  for (const name of names) modules[name] = await import(pathToFileURL(join(tempDir, `${name}.mjs`)).href);
  return { modules, tempDir };
};
