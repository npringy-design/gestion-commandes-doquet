// Aucun texte mal encodé (« ParamÃ¨tres », « â€™ », caractère de remplacement) dans les sources de l'application.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', 'src', 'api', 'dashboard_cm', 'index.html'], { encoding: 'utf8' })
  .split('\n').filter((file) => /\.(tsx?|css|html)$/.test(file));
const suspicious = /\u00C3[\u0080-\u00BF]|\u00E2\u20AC|\uFFFD/;
const found = [];
files.forEach((file) => {
  readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
    if (suspicious.test(line)) found.push(`${file}:${index + 1}: ${line.trim().slice(0, 80)}`);
  });
});
assert.deepEqual(found, [], `Texte mal encodé détecté :\n${found.join('\n')}`);
console.log(`Encodage : ${files.length} fichiers sans texte mal encodé.`);
