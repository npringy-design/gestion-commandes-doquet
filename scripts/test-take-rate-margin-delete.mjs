// Taux de prise : « Supprimer import marge » demande confirmation et affiche « Base marge supprimée. » ;
// le gel d'un mois ne passe que par le bandeau « Figer les mois » (plus de doublon inutilisé).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(process.cwd(), 'src', 'pages', 'TakeRatePage.tsx'), 'utf8').replace(/\r\n/g, '\n');
const start = page.indexOf('const handleDeleteMarginImport = () => {');
assert.ok(start > 0, 'handleDeleteMarginImport existe');
const body = page.slice(start, page.indexOf('const handleImportMarginFile', start));
const confirmAt = body.indexOf('window.confirm(');
const firstWipe = body.indexOf('setBaseRows([])');
assert.ok(confirmAt >= 0, 'confirmation avant suppression');
assert.ok(confirmAt < firstWipe, 'la confirmation précède tout effacement');
assert.match(body, /\) return;/, 'refus de la confirmation = aucune suppression');
assert.match(body, /showImportMessage\('Base marge supprimée\.'\)/);
assert.match(page, /\{importMessage && \(/, 'le message est affiché à l’écran');
assert.match(page, /'alert' : 'status'/);
assert.doesNotMatch(page, /toggleFreezeSelectedMonth/, 'doublon du bandeau Figer les mois retiré');
assert.match(page, /Figer les mois du taux de prise/);
// Lisibilité : la zone d'en-tête est sombre, les messages (succès et erreurs d'import) ont leur propre fond clair.
assert.match(page, /importMessageIsError \? 'bg-\[#FDE7E2\] text-\[#8A2414\]' : 'bg-\[#FFF7EA\] text-\[#2F1D14\]'/);
assert.doesNotMatch(page, /text-\[#7A4B25\]">\{importMessage\}/, 'plus de texte brun sur fond brun');
assert.match(page, /n’est pas corrompu\.',\n\s+\), true\)/, 'les erreurs d’import sont marquées comme erreurs');
console.log('Taux de prise : suppression de l’import marge confirmée et annoncée.');
