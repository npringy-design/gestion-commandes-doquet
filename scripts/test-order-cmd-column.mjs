// Commande fournisseur (bureau) : « À Cmd. » est collée à droite, juste à gauche de « Qté réelle » ;
// aucun calcul n'est touché et les lignes téléphone (lg:hidden) ne changent pas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(process.cwd(), 'src', 'pages', 'SupplierOrderPage.tsx'), 'utf8').replace(/\r\n/g, '\n');
assert.match(page, /const REAL_ORDER_COLUMN_WIDTH = 88;/);
const stickyRight = (page.match(/position: 'sticky', right: REAL_ORDER_COLUMN_WIDTH/g) || []).length;
assert.equal(stickyRight, 2, 'en-tête et cellules « À Cmd. » collés à droite, à côté de « Qté réelle »');
const qteSticky = (page.match(/position: 'sticky', right: 0, zIndex: (?:10|20), width: REAL_ORDER_COLUMN_WIDTH, minWidth: REAL_ORDER_COLUMN_WIDTH/g) || []).length;
assert.equal(qteSticky, 2, '« Qté réelle » garde une largeur fixe égale au décalage de « À Cmd. »');
const headerAt = page.indexOf('À Cmd.\n');
assert.ok(page.lastIndexOf('hidden lg:table-cell', headerAt) > page.lastIndexOf('<th', headerAt) - 200, 'l’en-tête reste réservé au bureau');
// Les colonnes téléphone (5 colonnes égales) ne sont pas touchées.
assert.match(page, /<col style=\{\{ width: '20%' \}\} \/>/);
// Aucun calcul modifié : la valeur affichée reste toOrder.
assert.match(page, /\{toOrder\}\n\s+<\/div>\n\s+<\/td>/);
console.log('Commande fournisseur : « À Cmd. » collée à droite, téléphone inchangé.');
