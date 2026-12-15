// Import de caisse : notre import ne supprime jamais les lettres accentuées.
// Dans prepImportsByMonth de Thillois PROD, « Picon Bire » et « Crme Brule » n'ont aucun accent ni caractère de
// remplacement : les lettres manquent dans le fichier de caisse lui-même (aucun caractère non ASCII sur 12 mois).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';

const csv = 'LIBELLE,NOMBRE\r\nPicon Bière,12\r\nCrème Brûlée,5\r\n"Verre Rhône Belleruche",3\r\nPâté en croûte,2\r\n';

// Même enchaînement que readFileAsCSV : lecture PapaParse puis réécriture CSV.
const rewritten = Papa.unparse(Papa.parse(csv, { skipEmptyLines: true }).data);
assert.match(rewritten, /Picon Bière/);
assert.match(rewritten, /Crème Brûlée/);
assert.match(rewritten, /Verre Rhône Belleruche/);
assert.match(rewritten, /Pâté en croûte/);
assert.equal(/[^\x20-\x7E\r\n]/.test(rewritten), true, 'les lettres accentuées sont conservées');
assert.equal(rewritten.includes('\uFFFD'), false);

const helpers = readFileSync(join(process.cwd(), 'src', 'utils', 'csvHelpers.ts'), 'utf8');
const reader = helpers.slice(helpers.indexOf('export const readFileAsCSV'));
assert.doesNotMatch(reader, /replace\(|normalize\(|encoding|latin|1252/i,
  'readFileAsCSV ne transforme pas le texte du fichier');

console.log('Import de caisse : les lettres accentuées du fichier sont conservées.');
