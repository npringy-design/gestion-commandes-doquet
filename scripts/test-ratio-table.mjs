// Tableau « Tous les produits » et panneau de détail : une ligne par produit du fournisseur, lignes
// « À vérifier » = badge, recherche et filtre sans écriture, panneau unique pour cartes et lignes.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-table-'));
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');

const transpile = (fileName) => {
  const sourcePath = join(root, 'src', 'utils', `${fileName}.ts`);
  const { outputText } = ts.transpileModule(read('src', 'utils', `${fileName}.ts`), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, esModuleInterop: true, verbatimModuleSyntax: false },
  });
  writeFileSync(
    join(tempDir, `${fileName}.mjs`),
    outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'").replace("'../config/columnKeywords'", "'./columnKeywords.mjs'"),
    'utf8',
  );
};

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

try {
  writeFileSync(join(tempDir, 'spreadsheetImportWorker.mjs'), 'export const readSpreadsheetAsCsv = async () => "";\n', 'utf8');
  writeFileSync(
    join(tempDir, 'columnKeywords.mjs'),
    ts.transpileModule(read('src', 'config', 'columnKeywords.ts'), {
      fileName: join(root, 'src', 'config', 'columnKeywords.ts'),
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    'utf8',
  );
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching', 'ratioPageModel'].forEach(transpile);
  const matching = await import(pathToFileURL(join(tempDir, 'ratioImportMatching.mjs')).href);
  const model = await import(pathToFileURL(join(tempDir, 'ratioPageModel.mjs')).href);

  const month = 'sep';
  const months = ['jun', 'sep'];
  const csv = [
    'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock',
    'Beurre doux;4;Cuisine;au Kg',
    'Crème épaisse;2;Cuisine;au Kg',
    'Farine T55;9;Cuisine;au Kg',
    'Sel fin;1;Cuisine;au Kg',
  ].join('\n');
  const csvByMonth = { [month]: csv };
  const link = (status, alias, extra = {}) => ({ [month]: { status, alias, ...extra } });
  const make = (id, name, searchName, links, extra = {}) => ({
    id, name, searchName, supplierId: 's1', salesHistory: {}, ratioImportLinks: links, storageUnit: 'au Kg', ...extra,
  });
  const products = deepFreeze([
    make('p1', 'Beurre doux', 'Beurre doux', link('ok', 'Beurre doux', { manual: true })),
    make('p2', 'Crème épaisse', 'Crème épaisse', link('auto', 'Crème épaisse')),
    make('p3', 'Farine', 'Farine T55', link('toConfirm', 'Farine T55')),
    make('p4', 'Poivre', 'Poivre', link('noMovement', undefined, { manual: true })),
    make('p5', 'Sel', 'Sel fin', undefined && {}),
    make('p6', 'Vinaigre', 'Vinaigre', {}, { supplierId: 's2' }),
  ]);
  const supplier = products.filter(product => product.supplierId === 's1');
  const frozenIds = new Set();
  const isLegacyFrozen = product => frozenIds.has(product.id);
  const salesTextOf = product => `v-${product.id}`;
  const rowsOf = (list) => model.buildTableRows({ products: list, month, csv, isLegacyFrozen, salesTextOf });

  // Contrôle 1 : une ligne par produit du fournisseur (ni plus, ni moins, même ordre).
  const rows = rowsOf(supplier);
  assert.equal(rows.length, supplier.length, 'lignes du tableau = produits du fournisseur');
  assert.deepEqual(rows.map(row => row.productId), supplier.map(product => product.id), 'ordre de la page conservé');

  // Contrôle 2 : lignes « À vérifier » = badge (et Prêt = barre).
  const counts = model.countRatioStates(supplier, month, isLegacyFrozen);
  assert.equal(rows.filter(row => row.state === 'toReview').length, counts.toReview, 'À vérifier = badge');
  assert.equal(rows.filter(row => row.state === 'ready').length, counts.ready, 'Prêt = barre');
  assert.equal(model.filterTableRows(rows, '', 'toReview').length, counts.toReview);
  assert.equal(model.filterTableRows(rows, '', 'ready').length, counts.ready);
  assert.equal(model.filterTableRows(rows, '', 'all').length, rows.length, '« Tous » par défaut : toutes les lignes');
  assert.deepEqual(model.filterTableRows(rows, '', 'noMovement').map(row => row.productId), ['p4'], '« Pas vendu » posé par l’utilisateur');
  assert.equal(model.filterTableRows(rows, '', 'legacyFrozen').length, 0, 'aucun figé sans ancien mois figé');

  // Recherche : nom du produit ou nom du fichier, sans accents ni majuscules.
  assert.deepEqual(model.filterTableRows(rows, 'CREME', 'all').map(row => row.productId), ['p2']);
  assert.deepEqual(model.filterTableRows(rows, 'farine t55', 'all').map(row => row.productId), ['p3'], 'nom du fichier');
  assert.deepEqual(model.filterTableRows(rows, 'zzz', 'all'), []);
  assert.deepEqual(model.filterTableRows(model.filterTableRows(rows, 'e', 'ready'), 'beurre', 'ready').map(row => row.productId), ['p1']);

  // Colonnes : nom retenu, conversion lisible, ventes.
  const byId = Object.fromEntries(rows.map(row => [row.productId, row]));
  assert.equal(byId.p1.retainedName, 'Beurre doux');
  assert.equal(byId.p4.retainedName, '', 'pas vendu : aucun nom retenu');
  assert.equal(byId.p1.conversion, '');
  assert.equal(byId.p1.salesText, 'v-p1');
  const withConversion = rowsOf([{ ...supplier[0], storageUnit: 'pièce', importDivisor: 0.15 }])[0];
  assert.equal(withConversion.conversion, '1 pièce = 0,15 kg', 'conversion au format « 1 unité = valeur unité »');

  // Anciens mois figés : option et état « Figé » seulement pour eux, aucune nouvelle notion.
  frozenIds.add('p1');
  const frozenRows = rowsOf(supplier);
  assert.equal(frozenRows.find(row => row.productId === 'p1').state, 'legacyFrozen');
  assert.equal(model.filterTableRows(frozenRows, '', 'legacyFrozen').length, 1);
  assert.equal(frozenRows.filter(row => row.state === 'toReview').length, model.countRatioStates(supplier, month, isLegacyFrozen).toReview);
  frozenIds.clear();

  // Un geste (« Pas vendu ») met à jour ensemble la ligne, la carte, le badge et la barre.
  const cardsOf = (list) => model.buildReviewCards({
    products: list, allProducts: list, month, csvByMonth, months, isLegacyFrozen,
  });
  const before = { cards: cardsOf(supplier), counts: model.countRatioStates(supplier, month, isLegacyFrozen) };
  assert.equal(before.cards.length, before.counts.toReview, 'cartes = badge');
  const after = supplier.map(product => (product.id === 'p3' ? matching.markRatioNoMovement(product, month) : product));
  const afterCounts = model.countRatioStates(after, month, isLegacyFrozen);
  const afterRows = rowsOf(after);
  const afterCards = cardsOf(after);
  assert.equal(afterCounts.toReview, before.counts.toReview - 1, 'badge');
  assert.equal(afterCounts.ready, before.counts.ready + 1, 'barre');
  assert.equal(afterCards.length, afterCounts.toReview, 'carte disparue');
  assert.equal(afterRows.filter(row => row.state === 'toReview').length, afterCounts.toReview, 'ligne');
  assert.equal(afterRows.find(row => row.productId === 'p3').noMovement, true);
  assert.equal(afterRows.length, supplier.length);

  // --- Garde-fous de code ---
  const page = read('src', 'pages', 'RatiosPage.tsx');
  const table = read('src', 'components', 'RatiosTable.tsx');
  const panel = read('src', 'components', 'RatioProductPanel.tsx');
  const cardsPanel = read('src', 'components', 'RatiosReviewPanel.tsx');

  // Recherche et filtre : état local, non mémorisé, rien n'est écrit.
  assert.doesNotMatch(table, /localStorage|sessionStorage|state\.|setRatio|useAppState|app_state/, 'recherche et filtre : aucune mémorisation ni écriture');
  assert.match(table, /useState\(''\)/);
  assert.match(table, /useState<RatioTableFilter>\('all'\)/, '« Tous » par défaut');
  assert.match(table, /<select[\s\S]*?aria-label="Filtrer par état"/, 'un seul sélecteur');
  assert.match(table, /hasLegacyFrozen\s*\?\s*\['all', 'toReview', 'ready', 'noMovement', 'legacyFrozen'\]/, 'Figé seulement pour les anciens mois figés');
  assert.match(page, /<RatiosTable[\s\S]*?key=\{`\$\{safeRatioTab\}-\$\{monthKey\}`\}/, 'recherche et filtre repartent à zéro en changeant de fournisseur ou de mois');

  // Un seul panneau, ouvert depuis une carte ou une ligne ; il relit le produit en direct.
  assert.equal((page.match(/<RatioProductPanel/g) ?? []).length, 1, 'un seul panneau');
  assert.match(page, /onOpenProduct=\{setOpenProductId\}/, 'carte : ouvre le panneau');
  assert.match(page, /onOpen=\{setOpenProductId\}/, 'ligne : ouvre le même panneau');
  assert.match(page, /orderedProducts\.find\(product => product\.id === openProductId\)/, 'le produit est relu en direct (pas de copie figée)');
  assert.doesNotMatch(page, /useState<[^>]*Product[^>]*>\(/, 'aucune copie du produit en état');
  assert.match(cardsPanel, /onOpenProduct\(card\.productId\)/);

  // Ventes sur 12 mois : « Pas d'inventaire » pour un mois sans fichier, jamais 0.
  assert.match(page, /MONTHS_ORDER\.map\(\(key\) => \(\{[\s\S]*?state\.detailedInventory\[key\] \|\| Number\(stats\.mS\[key\]\?\.value \?\? 0\) > 0[\s\S]*?'Pas d\\'inventaire'/);
  assert.match(panel, /sales\.map/);

  // Panneau : noms reconnus, conversion, suppression hors trame avec confirmation, boutons de 44 px.
  ['Noms reconnus dans l\'import', 'Associer un nom', 'Retirer le nom', 'Supprimer ce produit', 'Confirmer la suppression', 'Ventes sur 12 mois'].forEach((text) => {
    assert.ok(panel.includes(text), `Panneau : ${text}`);
  });
  assert.match(panel, /offTemplate && canEdit/, 'suppression : produits hors trame seulement');
  assert.match(panel, /<RatioDivisorEditor/);
  assert.match(panel, /const buttonClass =\s*'min-h-\[44px\]/);
  assert.doesNotMatch(panel + table, /(?<![-\w])h-\[(?:[0-9]|[1-3][0-9]|4[0-3])px\]/, 'aucune hauteur fixe sous 44 px');
  assert.match(table, /min-h-\[44px\][\s\S]*?type="search"|type="search"[\s\S]*?min-h-\[44px\]/);
  // Le panneau n'écrit rien en s'ouvrant : seules les actions de ses boutons appellent l'état.
  assert.doesNotMatch(panel, /useAppState|state\./, 'le panneau ne touche pas l’état : il reçoit des actions');
  // Plus de liste provisoire.
  assert.doesNotMatch(page, /ProductRow|expanded/, 'liste provisoire retirée');

  // --- Rendu réel du panneau (serveur) : champ de conversion prérempli, mois sans fichier, largeurs ---
  const jsxTranspile = (dir, name) => {
    const sourcePath = join(root, 'src', dir, name);
    const { outputText } = ts.transpileModule(read('src', dir, name), {
      fileName: sourcePath,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: false },
    });
    writeFileSync(join(tempDir, name.replace(/\.tsx?$/, '.mjs')), outputText.replace(/from '(?:\.\.\/utils|\.)\/(\w+)'/g, "from './$1.mjs'"), 'utf8');
  };
  ['RatiosMappingPopover.tsx', 'RatioDivisorEditor.tsx', 'RatiosTable.tsx', 'RatioProductPanel.tsx'].forEach(name => jsxTranspile('components', name));
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const Panel = (await import(pathToFileURL(join(tempDir, 'RatioProductPanel.mjs')).href)).default;
  const noop = () => undefined;
  const panelHtml = renderToStaticMarkup(React.createElement(Panel, {
    product: { id: 'r', name: 'Ribs', searchName: 'Ribs de porc cuit', importDivisor: 1.818 },
    rowState: 'ready', noMovement: false, monthLabel: 'Septembre', monthHasInventory: true, canEdit: true, offTemplate: false, templateName: '', avgRatio: 0,
    sales: [{ month: 'jan', label: 'Janvier', text: 'Pas d\'inventaire' }, { month: 'sep', label: 'Septembre', text: '–' }],
    unitLabel: 'Conversion', importUnit: 'pièce', productUnit: 'kg', importNamesToLink: [],
    onClose: noop, onRename: noop, onAddAlias: noop, onRemoveAlias: noop, onSetDivisor: noop, onNoMovement: noop, onUnfreeze: noop, onDelete: noop,
  }));
  assert.match(panelHtml, /<input[^>]*aria-label="Conversion"[^>]*value="1,818"/, 'champ de conversion prérempli avec la valeur actuelle');
  assert.doesNotMatch(panelHtml, /placeholder="Ex/, 'aucun exemple en dur dans le champ');
  assert.match(panelHtml, /Janvier<\/span><span[^>]*>Pas d(?:'|&#x27;)inventaire/, 'mois sans fichier : Pas d’inventaire');
  assert.match(panelHtml, /Septembre<\/span><span[^>]*>–/, 'mois avec fichier sans vente reconnue : « – »');
  // Largeurs : aucune largeur fixe qui dépasse, aucun défilement horizontal.
  assert.match(panelHtml, /max-w-\[560px\][^"]*overflow-x-hidden/, 'panneau : borné, sans défilement horizontal');
  assert.match(table, /md:grid-cols-\[132px_minmax\(0,1\.3fr\)_minmax\(0,1fr\)_minmax\(0,160px\)_64px\]/, 'tableau : colonnes en grille qui se réduisent');
  assert.doesNotMatch(table, /w-\[(?:170|70)px\]/, 'plus de colonnes à largeur fixe qui débordent');

  // Fenêtres de choix de la trame : l'option sûre est mise en avant, l'option définitive est secondaire (rouge contour).
  const templatePage = read('src', 'pages', 'OrderTemplatePage.tsx');
  const choiceDialog = read('src', 'components', 'TemplateChoiceDialog.tsx');
  assert.match(choiceDialog, /primary: [^\n]*bg-\[#2F1D14\]/);
  assert.match(choiceDialog, /dangerOutline: [^\n]*border-\[#B5412D\] bg-white/);
  assert.doesNotMatch(choiceDialog, /danger:|neutral:/, 'plus de bouton définitif plein');
  assert.match(templatePage, /Vider seulement la trame, garder Calcul vente ratio', variant: 'primary'[\s\S]*?Vider la trame ET Calcul vente ratio \(définitif\)', variant: 'dangerOutline'/);
  assert.match(templatePage, /label: 'Supprimer seulement la ligne, garder le produit',\s*variant: 'primary'[\s\S]*?label: 'Supprimer la ligne ET le produit de Calcul vente ratio \(définitif\)',\s*variant: 'dangerOutline'/);
  assert.match(templatePage, /border-\[#2F1D14\] bg-\[#2F1D14\][^"]*"\s*>\s*Les garder et les remettre dans la trame[\s\S]*?Les retirer de Calcul vente ratio/, 'option sûre avant l’option définitive');
  assert.match(templatePage, /border-\[#B5412D\] bg-white[^"]*"\s*>\s*Les retirer de Calcul vente ratio/, '« Les retirer » : rouge contour');

  console.log('Tableau OK : une ligne par produit, À vérifier = badge, recherche/filtre sans écriture, même panneau depuis cartes et lignes.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
