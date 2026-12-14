// Lot 6.2 : « Annuler » remet exactement l'état d'avant (écran et sauvegarde), « Fournisseur suivant »,
// proposition mise en avant pour Entrée (jamais une action définitive), en-tête fixe et bandeau.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-gestures-'));
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const transpile = (dir, fileName) => {
  const sourcePath = join(root, 'src', dir, `${fileName}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  writeFileSync(
    join(tempDir, `${fileName}.mjs`),
    outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'").replace("'../config/columnKeywords'", "'./columnKeywords.mjs'"),
    'utf8',
  );
};

try {
  writeFileSync(join(tempDir, 'spreadsheetImportWorker.mjs'), 'export const readSpreadsheetAsCsv = async () => "";\n', 'utf8');
  const keywordsPath = join(root, 'src', 'config', 'columnKeywords.ts');
  writeFileSync(join(tempDir, 'columnKeywords.mjs'), ts.transpileModule(readFileSync(keywordsPath, 'utf8'), {
    fileName: keywordsPath, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching', 'ratioPageModel', 'ratioReviewGestures'].forEach(name => transpile('utils', name));
  const persistencePath = join(root, 'src', 'hooks', 'ratioProductPersistenceModel.ts');
  writeFileSync(join(tempDir, 'ratioProductPersistenceModel.mjs'), ts.transpileModule(readFileSync(persistencePath, 'utf8'), {
    fileName: persistencePath, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const cleanKey = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const load = (name) => import(pathToFileURL(join(tempDir, `${name}.mjs`)).href);
  const matching = await load('ratioImportMatching');
  const model = await load('ratioPageModel');
  const gestures = await load('ratioReviewGestures');
  const persistence = await load('ratioProductPersistenceModel');

  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const csv = [
    'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock',
    'Pain losange 40g;50;Cuisine;à la pièce',
    'Crème fleurette;2;Cuisine;au kg',
    'Vinaigre blanc;3;Cuisine;à la pièce',
  ].join('\n');
  const month = 'sep';
  const csvByMonth = { [month]: csv };
  const withLinks = (link) => Object.fromEntries(months.map(item => [item, link]));
  const make = (id, searchName, extra = {}) => ({ id, name: `Produit ${id}`, searchName, supplierId: 'c10', salesHistory: {}, ...extra });
  const initial = [
    make('proposal', 'Pain losange 45g', { ratioImportLinks: withLinks({ status: 'toConfirm' }) }),
    make('system', 'Vinaigre', { ratioImportLinks: withLinks({ status: 'noMovement' }) }),
    make('conversion', 'Crème fleurette', {
      ratioImportLinks: withLinks({ status: 'divisorToConfirm', alias: 'Crème fleurette' }),
      ratioOrigins: { aliases: { 'creme fleurette': 'user' } },
      importDivisor: '',
    }),
  ];
  const cardsFor = (list) => model.buildReviewCards({
    products: list, allProducts: list, month, csvByMonth, months, isLegacyFrozen: () => false,
  });
  // Ce que la sauvegarde écrit pour un produit : sa ligne (clé et contenu), comme avant le geste.
  const rowOf = (product) => JSON.stringify([persistence.getRatioProductStateKey(product.id), product]);

  const gesturesToTest = [
    ['proposal', 'alias', (product) => matching.confirmRatioAlias(product, month, 'Pain losange 40g', csvByMonth), 'Pain losange 40g'],
    ['system', 'noMovement', (product) => matching.markRatioNoMovement(product, month), undefined],
    ['conversion', 'divisor', (product) => matching.confirmRatioDivisor(product, month, 0.5), undefined],
  ];
  gesturesToTest.forEach(([productId, kind, apply, importName]) => {
    const cardsBefore = JSON.stringify(cardsFor(initial));
    const rowBefore = rowOf(initial.find(product => product.id === productId));
    const snapshot = initial.find(product => product.id === productId);
    const after = initial.map(product => (product.id === productId ? apply(product) : product));
    assert.ok(!cardsFor(after).some(card => card.productId === productId), `${kind} : la carte disparaît après le geste`);
    const entry = gestures.createUndoEntry(1, snapshot, gestures.buildUndoMessage(snapshot.name, kind, importName));
    const restored = gestures.restoreProductFromUndo(after, entry);
    assert.equal(JSON.stringify(cardsFor(restored)), cardsBefore, `${kind} : écran identique (mêmes cartes, même ordre)`);
    assert.equal(rowOf(restored.find(product => product.id === productId)), rowBefore, `${kind} : ligne enregistrée identique`);
    assert.deepEqual(restored, initial, `${kind} : tous les produits identiques à l'état d'avant`);
    assert.equal(restored.find(product => product.id === productId), snapshot, `${kind} : la copie d'avant est remise telle quelle`);
  });

  assert.equal(gestures.UNDO_DELAY_MS, 8000);
  assert.equal(gestures.buildUndoMessage('Pain losange', 'alias', 'Pain losange 40g'), 'Pain losange relié à Pain losange 40g');

  // « Fournisseur suivant » : prochain onglet (en repartant du début) qui a encore des produits à vérifier.
  const tabs = [
    { id: 'a', label: 'A', toReview: 0 },
    { id: 'b', label: 'B', toReview: 2 },
    { id: 'c', label: 'C', toReview: 0 },
    { id: 'd', label: 'D', toReview: 1 },
  ];
  assert.equal(gestures.getNextSupplierToReview(tabs, 'b')?.id, 'd', 'saute les fournisseurs terminés');
  assert.equal(gestures.getNextSupplierToReview(tabs, 'd')?.id, 'b', 'repart du début');
  assert.equal(gestures.getNextSupplierToReview(tabs, 'a')?.id, 'b');
  assert.equal(gestures.getNextSupplierToReview(tabs.map(tab => ({ ...tab, toReview: 0 })), 'a'), undefined, 'plus rien nulle part : pas de bouton');
  assert.equal(gestures.getNextSupplierToReview([{ id: 'a', label: 'A', toReview: 3 }], 'a'), undefined, 'un seul fournisseur');

  // Entrée : proposition mise en avant = première proposition libre ; jamais une conversion ni « Pas vendu ».
  const cards = Object.fromEntries(cardsFor(initial).map(card => [card.productId, card]));
  assert.equal(gestures.getBestCandidate(cards.conversion), undefined, 'pas de raccourci pour une conversion');
  assert.equal(gestures.getBestCandidate({ ...cards.proposal, candidates: [{ name: 'X', grammageDiffers: false, claimedBy: 'Autre' }] }), undefined, 'un nom déjà relié n’est pas mis en avant');
  assert.equal(gestures.getBestCandidate({ ...cards.proposal, candidates: [{ name: 'X', grammageDiffers: false, claimedBy: 'Autre', claimedSameSupplier: true }] }), undefined);
  assert.equal(gestures.getBestCandidate({ ...cards.proposal, candidates: [] }), undefined);
  // Proposition douteuse : écart de grammage ⇒ jamais mise en avant, donc Entrée ne fait rien sur cette carte.
  const doubtful = { ...cards.proposal, candidates: [{ name: 'Ail en mini tablette paquet 500 g MAGDA', grammageDiffers: true, grammageDetail: '200 g ≠ 500 g' }] };
  assert.equal(gestures.getBestCandidate(doubtful), undefined, 'grammage différent : ni vert ni Entrée');
  assert.equal(gestures.getBestCandidate({ ...doubtful, candidates: [{ ...doubtful.candidates[0], grammageDiffers: false }] })?.name, doubtful.candidates[0].name, 'sans écart : mise en avant');
  // « Choix précédent » (nom retiré à la main) : jamais mis en avant, même sans écart de grammage.
  assert.equal(gestures.getBestCandidate({ ...cards.proposal, candidates: [{ name: 'Pain losange 45g', grammageDiffers: false, tag: 'previous' }] }), undefined, 'choix précédent : contour, pas d’Entrée');
  // Le choix précédent d'une vraie carte passe la vérification de grammage (cas Ail en mini tablette).
  const ailCsv = ['Produit;Conso Théorique Qté;Destination de Stock;Unité de stock', 'Ail en mini tablette (surg) -p Hippo;4;Cuisine;à la pièce'].join('\n');
  const ailProduct = make('ail', 'Ail en mini tablette paquet 200 g MAGDA', {
    ratioImportLinks: withLinks({ status: 'toConfirm', alias: 'Ail en mini tablette (surg) -p Hippo' }),
  });
  const ailCard = model.buildReviewCards({
    products: [ailProduct], allProducts: [ailProduct], month, csvByMonth: { [month]: ailCsv }, months, isLegacyFrozen: () => false,
  })[0];
  const previous = ailCard.candidates.find(candidate => candidate.tag === 'previous');
  assert.ok(previous, 'le choix précédent reste proposé');
  assert.equal(ailCard.candidates[0], previous, 'et reste proposé en premier');
  assert.equal(gestures.getBestCandidate(ailCard), undefined, 'jamais mis en avant');
  assert.equal(previous.grammageDiffers, true, 'écart de grammage détecté sur le choix précédent');
  assert.equal(cards.proposal.candidates[0].grammageDiffers, true, 'le jeu de test propose un nom de grammage différent');
  assert.equal(gestures.getBestCandidate(cards.proposal), undefined, 'grammage différent : jamais mis en avant');
  assert.equal(gestures.getBestCandidate({ ...cards.proposal, candidates: [{ name: 'Pain losange 45g', grammageDiffers: false }] })?.name, 'Pain losange 45g', 'proposition sûre : mise en avant');

  // Lot « Valider les N propositions sûres » : N compte uniquement les lignes sûres (un même nom une seule fois),
  // et un seul « Annuler » défait tout le lot, écran et ligne enregistrée.
  const batchCsv = [
    'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock',
    'Moutarde forte;1;Cuisine;à la pièce',
    'Sel fin;5;Cuisine;au kg',
    'Beurre doux;4;Cuisine;à la pièce',
    'Pain losange 40g;50;Cuisine;à la pièce',
  ].join('\n');
  const batchCsvByMonth = { [month]: batchCsv };
  const autoProduct = (id, alias) => make(id, alias, {
    ratioImportLinks: { [month]: { status: 'auto', alias } },
    ratioOrigins: { aliases: { [cleanKey(alias)]: 'auto' } },
  });
  const batchProducts = [
    autoProduct('safe1', 'Moutarde forte'),
    autoProduct('safe2', 'Beurre doux'),
    // Nom sûr, mais la validation laisse une conversion à confirmer : la ligne reste à vérifier, donc n'est pas comptée.
    { ...autoProduct('needsConversion', 'Sel fin'), importDivisor: '', storageUnit: 'pièce' },
    autoProduct('safeSameName', 'Moutarde forte'),
    make('doubtful', 'Pain losange 45g', { ratioImportLinks: withLinks({ status: 'toConfirm' }) }),
    make('conv', 'Crème fleurette', {
      ratioImportLinks: withLinks({ status: 'divisorToConfirm', alias: 'Crème fleurette' }),
      ratioOrigins: { aliases: { 'creme fleurette': 'user' } },
      importDivisor: '',
    }),
  ];
  const batchCards = () => model.buildReviewCards({
    products: batchProducts, allProducts: batchProducts, month, csvByMonth: batchCsvByMonth, months, isLegacyFrozen: () => false,
  });
  const readiness = await load('ratioReadiness');
  const willBecomeReady = (productId, name) => {
    const product = batchProducts.find(item => item.id === productId);
    return readiness.isRatioLinkReady(matching.confirmRatioAlias(product, month, name, batchCsvByMonth), month);
  };
  assert.equal(gestures.getSafeProposals(batchCards()).length, 3, 'sans la vérification, la ligne à conversion serait comptée');
  const safe = gestures.getSafeProposals(batchCards(), willBecomeReady);
  assert.deepEqual(safe.map(item => item.productId), ['safe1', 'safe2'], 'N = produits qui passeront Prêt : ni douteuse, ni conversion, ni nom en double');
  assert.deepEqual(gestures.getSafeProposals(batchCards().filter(card => card.productId === 'doubtful' || card.productId === 'conv')), [], 'aucune ligne sûre : N = 0, bouton masqué');
  const befores = safe.map(item => batchProducts.find(product => product.id === item.productId));
  const batchAfter = batchProducts.map((product) => {
    const item = safe.find(entry => entry.productId === product.id);
    return item ? matching.confirmRatioAlias(product, month, item.name, batchCsvByMonth) : product;
  });
  const cardsAfterBatch = model.buildReviewCards({ products: batchAfter, allProducts: batchAfter, month, csvByMonth: batchCsvByMonth, months, isLegacyFrozen: () => false });
  assert.equal(cardsAfterBatch.filter(card => safe.some(item => item.productId === card.productId)).length, 0, 'le lot valide toutes les lignes comptées');
  assert.equal(batchCards().length - cardsAfterBatch.length, safe.length, 'le compteur À vérifier baisse exactement de N');
  const undoBatch = gestures.createBatchUndo(2, befores, gestures.buildBatchMessage(befores.length));
  assert.equal(undoBatch.message, '2 propositions validées');
  const batchRestored = gestures.restoreProductsFromUndo(batchAfter, undoBatch.befores);
  assert.deepEqual(batchRestored, batchProducts, 'Annuler défait tout le lot : tous les produits identiques');
  assert.equal(JSON.stringify(batchCards()), JSON.stringify(model.buildReviewCards({
    products: batchRestored, allProducts: batchRestored, month, csvByMonth: batchCsvByMonth, months, isLegacyFrozen: () => false,
  })), 'écran identique après annulation du lot');
  assert.deepEqual(batchRestored.map(rowOf), batchProducts.map(rowOf), 'lignes enregistrées identiques après annulation du lot');

  // Déplacement d'un nom entre deux produits du même fournisseur, puis Annuler : les deux produits reviennent à l'identique.
  const names = await load('ratioImportNames');
  const reopen = (product, name) => matching.reopenRatioLink({ ...product, searchName: names.removeAlias(product.searchName, name) }, month, name);
  const moveCsv = ['Produit;Conso Théorique Qté;Destination de Stock;Unité de stock', 'Moutarde forte;1;Cuisine;à la pièce', 'Moutarde ancienne;2;Cuisine;à la pièce'].join('\n');
  const moveCsvByMonth = { [month]: moveCsv };
  const holder = make('holder', 'Moutarde forte', { ratioImportLinks: withLinks({ status: 'ok', alias: 'Moutarde forte' }), ratioOrigins: { aliases: { 'moutarde forte': 'user' } } });
  const taker = make('taker', 'Moutarde forte de Dijon', { ratioImportLinks: withLinks({ status: 'toConfirm' }) });
  const otherSupplier = make('other', 'Autre', { supplierId: 'autre' });
  const moveInitial = [holder, taker, otherSupplier];
  const takerCards = () => model.buildReviewCards({ products: moveInitial.filter(item => item.supplierId === 'c10'), allProducts: moveInitial, month, csvByMonth: moveCsvByMonth, months, isLegacyFrozen: () => false });
  const claimedCandidate = takerCards().find(card => card.productId === 'taker')?.candidates.find(candidate => candidate.name === 'Moutarde forte');
  assert.equal(claimedCandidate?.claimedById, 'holder', 'le nom est proposé comme déjà relié, avec son détenteur');
  assert.equal(claimedCandidate?.claimedSameSupplier, true, 'même fournisseur : confirmation avant déplacement');
  const moved = gestures.moveAliasBetweenProducts(moveInitial, 'holder', 'taker', item => reopen(item, 'Moutarde forte'), item => matching.confirmRatioAlias(item, month, 'Moutarde forte', moveCsvByMonth));
  assert.equal(moved[2], otherSupplier, 'les autres produits ne changent pas');
  assert.ok(readiness.isRatioLinkReady(moved[1], month), 'le nouveau produit relie le nom et passe Prêt');
  assert.ok(!readiness.isRatioLinkReady(moved[0], month), 'l’ancien détenteur repasse à vérifier');
  assert.ok(!names.getAliasKeys(moved[0].searchName).has(names.cleanImportName('Moutarde forte')), 'le nom est retiré de l’ancien détenteur');
  assert.ok(model.buildReviewCards({ products: moved.filter(item => item.supplierId === 'c10'), allProducts: moved, month, csvByMonth: moveCsvByMonth, months, isLegacyFrozen: () => false }).some(card => card.productId === 'holder'), 'l’ancien détenteur réapparaît dans le bloc');
  const moveUndo = gestures.createBatchUndo(3, [holder, taker], 'Moutarde forte de Dijon relié à Moutarde forte');
  const moveRestored = gestures.restoreProductsFromUndo(moved, moveUndo.befores);
  assert.deepEqual(moveRestored, moveInitial, 'Annuler rétablit les deux produits à l’identique');
  assert.deepEqual(moveRestored.map(rowOf), moveInitial.map(rowOf), 'lignes enregistrées identiques après Annuler');
  // Objet complet de chaque produit, champ par champ et dans le même ordre des clés (pas seulement les champs métier).
  moveInitial.forEach((product, index) => {
    assert.equal(JSON.stringify(moveRestored[index]), JSON.stringify(product), `produit ${product.id} : objet complet identique après Annuler`);
    assert.deepEqual(Object.keys(moveRestored[index]), Object.keys(product), `produit ${product.id} : mêmes champs`);
  });
  // Les copies d'avant sont les copies ENREGISTRÉES : jamais la copie fusionnée avec les lignes de commande.
  assert.match(read('src', 'hooks', 'useAppState.ts'), /const rawProductsRef = useRef\(visibleProducts\)/, 'copies brutes');
  assert.doesNotMatch(read('src', 'pages', 'RatiosPage.tsx'), /const before = products\.find|map\(id => products\.find|map\(proposal => products\.find/, 'Annuler ne capture plus la copie fusionnée');
  assert.equal((read('src', 'pages', 'RatiosPage.tsx').match(/state\.captureRatioProducts\(/g) ?? []).length, 3, 'geste simple, lot et déplacement capturent la copie enregistrée');
  assert.equal(JSON.stringify(takerCards()), JSON.stringify(model.buildReviewCards({ products: moveRestored.filter(item => item.supplierId === 'c10'), allProducts: moveRestored, month, csvByMonth: moveCsvByMonth, months, isLegacyFrozen: () => false })), 'écran identique après Annuler');

  // Branchement : bandeau Annuler, en-tête fixe, bloc « Tout est prêt », Entrée sans action définitive.
  const page = read('src', 'pages', 'RatiosPage.tsx');
  const panel = read('src', 'components', 'RatiosReviewPanel.tsx');
  assert.match(page, /runCardGesture\(productId, 'alias'/);
  assert.match(page, /runCardGesture\(productId, 'noMovement'/);
  assert.match(page, /runCardGesture\(productId, 'divisor'/);
  assert.match(page, /state\.restoreRatioProducts\(undoEntry\.befores\)/);
  assert.match(page, /onConfirmBatch=\{runBatchConfirm\}/);
  assert.match(page, />\s*Annuler\s*</);
  assert.doesNotMatch(page, /sticky|stickyNavRef|scrollPaddingTop|ResizeObserver/, 'plus d’en-tête fixe ni de réserve de défilement : le bloc défile avec la page');
  assert.match(panel, /Tout est prêt pour \{supplierLabel\}/);
  assert.match(panel, /Fournisseur suivant : \{nextSupplier\.label\}/);
  assert.match(panel, /event\.key !== 'Enter'/);
  assert.doesNotMatch(panel, /onNoMovement\(firstSafeCard|onSetDivisor\(firstSafeCard/, 'Entrée ne déclenche jamais d’action définitive');
  assert.doesNotMatch(panel, /Voir les|VISIBLE_CARDS/, 'toutes les lignes sont affichées');
  assert.match(page, /getSafeProposals\(reviewCards, \(productId, name\)/, 'N est calculé sur ce qui passera vraiment Prêt');
  // « Changer » : la ligne se déplie sur place (aucune bulle flottante, aucune fenêtre), une seule à la fois.
  assert.doesNotMatch(panel, /RatiosMappingPopover|top-full|position: 'fixed'|createPortal|role="menu"/, 'plus de liste flottante');
  assert.doesNotMatch(panel, /mousedown|pointerdown/, 'un clic ailleurs ne ferme rien');
  assert.match(panel, /const \[expandedId, setExpandedId\] = useState<string \| null>\(null\)/, 'une seule ligne dépliée à la fois');
  assert.match(panel, /expanded \? 'Fermer' : label/, '« Changer » devient « Fermer »');
  assert.match(panel, /event\.key === 'Escape'/, 'Échap ferme');
  assert.match(panel, /expanded \? 'bg-\[#F6E7CC\]'/, 'ligne dépliée visible');
  assert.match(panel, /renderSearch\(card, 'Rechercher un autre nom du fichier'\)/, 'recherche : vrai champ de saisie dans la case dépliée');
  assert.match(panel, /pl-9/, 'icône loupe à gauche du champ');
  assert.match(panel, /Pas vendu ce mois\n/, '« Pas vendu ce mois » en petit bouton secondaire');
  assert.doesNotMatch(panel, /rounded-xl border border-\[#D8AE77\] bg-\[#FFFDF8\]">/, 'pas de cadre dans un cadre');
  assert.match(panel, /const listBoxClass = 'overflow-hidden rounded-xl border border-\[#C9B8A3\] bg-white'/, 'liste : fond blanc, contour fin, coins arrondis');
  assert.match(panel, /const rowClass = 'flex min-h-\[40px\] w-full/, 'lignes de la liste : 40 px, pleine largeur');
  assert.match(panel, /cursor-pointer/, 'curseur main');
  assert.match(panel, /· proposé/, 'ligne 1 : la proposition actuelle suivie de « · proposé »');
  assert.match(panel, /title=\{claimed \? `Déjà relié à \$\{candidate\.claimedBy\}` : undefined\}/, 'nom déjà relié : info-bulle seulement');
  assert.doesNotMatch(panel, /· déjà relié à/, 'pas de texte « déjà relié » dans la liste');
  assert.match(panel, /const asksToMove = claimed && candidate\.claimedSameSupplier === true;/, 'même fournisseur : confirmation de déplacement');
  assert.match(panel, /Le déplacer ici \?/, 'confirmation dans la ligne');
  assert.match(panel, /claimed \? 'text-\[#8B7B6B\]'/, 'nom déjà relié grisé mais cliquable');
  assert.doesNotMatch(panel, /disabled=\{!canEdit \|\| blocked\}/, 'plus de ligne non cliquable');
  assert.match(page, /onMoveAlias=\{runMoveGesture\}/);
  assert.match(panel, /xStarts - yStarts/, 'résultats : noms qui commencent par le texte tapé en premier');
  // Finitions 6.10 : défilement sous l'en-tête fixe et alignement des lignes sur la même ligne de base.
  assert.match(panel, /scrollIntoView\(\{ block: 'nearest'/, 'une ligne ouverte se place sous l’en-tête');
  assert.match(panel, /md:items-start/, 'À vérifier : trois colonnes alignées en haut');
  assert.match(panel, /pt-\[10px\][^"]*leading-5|leading-5[^"]*pt-\[10px\]/, 'À vérifier : première ligne à la même position (10 px + 20 px de ligne = centre d’un bouton de 40 px), quelle que soit la hauteur du nom');
  assert.doesNotMatch(panel, /flex min-h-\[40px\] items-center(?! gap)/, 'À vérifier : plus de centrage sur la hauteur de la ligne');
  assert.match(read('src', 'components', 'RatiosTable.tsx'), /md:items-start/, 'Tous les produits : même alignement en haut');
  assert.match(read('src', 'components', 'RatiosTable.tsx'), /pt-\[10px\]/, 'Tous les produits : première ligne à la même position');
  assert.doesNotMatch(read('src', 'components', 'RatiosTable.tsx'), /min-h-\[40px\][^"]*(items-center|justify-center)/, 'Tous les produits : plus de centrage sur la hauteur de la ligne');
  assert.doesNotMatch(panel, /Valider quand même|Choisir un nom|Peut-être pas vendu/, 'un seul bouton « Valider », plus d’étape « Choisir un nom »');
  assert.match(panel, /Aucun nom trouvé/);
  assert.match(panel, /Rechercher un nom du fichier/, 'ligne sans proposition : champ de recherche direct');
  assert.match(panel, /className=\{`\$\{primaryButtonClass\} \$\{SLOT\}`\}\n\s*>\n\s*Valider\n/, 'toute proposition : même bouton plein « Valider », emplacement fixe');
  assert.match(panel, /Valider les \{safeProposals\.length\} proposition/, 'bouton d’en-tête du lot');
  assert.match(panel, /safeProposals\.length > 0/, 'bouton d’en-tête masqué quand il n’y a aucune proposition sûre');
  assert.match(read('src', 'components', 'RatioProductPanel.tsx'), /event\.key === 'Escape'\) onClose\(\)/, 'Échap ferme le panneau');
  assert.match(page, /keyboardEnabled=\{!openProduct\}/, 'Entrée inactive quand le panneau est ouvert');

  console.log('Gestes ratio OK : Annuler (écran et ligne enregistrée identiques), Fournisseur suivant, Entrée sans action définitive.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
