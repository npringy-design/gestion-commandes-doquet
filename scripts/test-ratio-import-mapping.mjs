import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const ratioPageSource = readFileSync(join(root, 'src', 'pages', 'RatiosPage.tsx'), 'utf8');
const tempDir = mkdtempSync(join(root, '.ratio-import-mapping-'));

const transpile = (fileName) => {
  const sourcePath = join(root, 'src', 'utils', `${fileName}.ts`);
  const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      verbatimModuleSyntax: false,
    },
  });
  assert.equal(
    diagnostics.length,
    0,
    diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'),
  );
  writeFileSync(
    join(tempDir, `${fileName}.mjs`),
    outputText
      .replace(/from '\.\/(\w+)'/g, "from './$1.mjs'")
      .replace("'../config/columnKeywords'", "'./columnKeywords.mjs'"),
    'utf8',
  );
};

try {
  writeFileSync(
    join(tempDir, 'spreadsheetImportWorker.mjs'),
    'export const readSpreadsheetAsCsv = async () => "";\n',
    'utf8',
  );
  const keywordsPath = join(root, 'src', 'config', 'columnKeywords.ts');
  writeFileSync(
    join(tempDir, 'columnKeywords.mjs'),
    ts.transpileModule(readFileSync(keywordsPath, 'utf8'), {
      fileName: keywordsPath,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    'utf8',
  );
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching'].forEach(transpile);
  assert.doesNotMatch(
    readFileSync(join(root, 'src', 'utils', 'csvHelpers.ts'), 'utf8'),
    /'conso theorique|'destination de stock'|'periode du'/,
    'Les mots-clés de l’inventaire ne doivent plus être écrits en dur : ils vivent dans src/config/columnKeywords.ts',
  );

  const load = (name) => import(pathToFileURL(join(tempDir, `${name}.mjs`)).href);
  const { getImportedValueForProduct } = await load('csvHelpers');
  const names = await load('ratioImportNames');
  const matching = await load('ratioImportMatching');
  const readiness = await load('ratioReadiness');

  const NO_APPROX = { approximateFallback: false };
  const ratioValue = (csv, searchName, divisor) =>
    getImportedValueForProduct(csv, searchName, divisor, undefined, undefined, NO_APPROX);

  // --- Liaison exacte ---------------------------------------------------
  const inventoryCsv = [
    'Produit;Conso Théorique Qté',
    'Steak haché façon bouchère 15% VBF pièce 100 g;30,2',
    'Steak haché façon bouchère 20% pièce 140 G;108,64',
    'Steak Haché rond 20% VBF 210 G;64,47',
  ].join('\n');

  assert.equal(
    ratioValue(inventoryCsv, 'Steak haché façon bouchère 15% VBF pièce 100 g'),
    30.2,
    'Une liaison exacte doit lire uniquement la ligne sélectionnée, sans additionner les variantes proches',
  );
  assert.equal(
    ratioValue(inventoryCsv, 'Steak haché façon bouchère 15% VBF pièce 100 g', 0.1),
    302,
    'Le diviseur KG vers unités doit rester appliqué après la lecture',
  );

  const zeroValueCsv = ['Produit;Conso Théorique Qté', 'Campari bitter 100cl;0'].join('\n');
  assert.equal(
    ratioValue(zeroValueCsv, 'Campari bitter 100cl'),
    0,
    'Une ligne trouvée avec une quantité à zéro doit rester distincte d’une absence de liaison',
  );

  const parenthesizedVariantsCsv = [
    'Produit;Conso Théorique Qté',
    'Mix fromager (10 pièces);12',
    'Mix fromager (20 pièces);5',
  ].join('\n');
  assert.equal(
    ratioValue(parenthesizedVariantsCsv, 'Mix fromager (10 pièces)'),
    12,
    'Le contenu des parenthèses doit rester distinct dans une liaison exacte',
  );

  // --- Recherche approchée supprimée côté ratio -------------------------
  const approximateCsv = ['Produit;Conso Théorique Qté', 'Sauce caramel au beurre salé;4,5'].join('\n');
  assert.equal(
    ratioValue(approximateCsv, 'Sauce caramel beurre'),
    null,
    'Calcul vente ratio ne doit plus faire de recherche approchée silencieuse',
  );
  assert.equal(
    getImportedValueForProduct(approximateCsv, 'Sauce caramel beurre'),
    4.5,
    'Les pages production conservent leur repli approché par défaut',
  );

  // --- Alias et nettoyage -----------------------------------------------
  const renamedCsv = [
    'Produit;Conso Théorique Qté',
    'Beurre doux;10',
    'Beurre doux 250g;4',
    'Frites Hippo (surg) ***;7',
    'Entrecôte pièce 300 g OP1112;3',
  ].join('\n');
  assert.equal(
    ratioValue(renamedCsv, 'Beurre doux || Beurre doux 250g'),
    14,
    'Tous les alias d’un produit doivent être additionnés',
  );
  assert.equal(
    ratioValue(renamedCsv, 'Beurre doux || beurre  DOUX'),
    10,
    'Une ligne qui correspond à deux alias ne doit être comptée qu’une fois',
  );
  assert.equal(
    ratioValue(renamedCsv, 'Frites -p'),
    7,
    'Le nettoyage doit ignorer -p, hippo, (surg) et ***',
  );
  assert.equal(
    ratioValue(renamedCsv, 'Entrecote pièce 300g'),
    3,
    'Le grammage 300 g / 300g et les codes d’opération ne doivent pas bloquer la liaison',
  );
  assert.equal(names.getNameGrammage('Pain losange 45g'), '45g');
  assert.equal(names.getNameGrammage('Huile 1 L'), '1000ml');
  assert.equal(names.compareImportNames('Pain losange 45g', 'Pain losange 40g'), 'grammageDiffers');
  assert.equal(names.compareImportNames('Entrecôte VBF pièce 300g', 'Entrecôte pièce 300g'), 'same');
  assert.equal(names.compareImportNames('Beurre doux', 'Crème fraîche'), 'none');
  assert.ok(names.getNameSimilarity('Fuze Tea pêche VC bouteille 25 cl', 'Fuzetea Pêche 25cl') > 0, 'Fuze tea / Fuzetea doit être proposé');
  assert.ok(names.getNameSimilarity('Jus de pomme ABC bouteille 100 cl GRANINI', 'Jus pomme Granini VP bouteille 100cl') > 0);
  assert.equal(names.getNameSimilarity('Jus de pomme ABC bouteille 100 cl GRANINI', 'Jus pomme Granini VP bouteille 25cl'), 0, '100 cl et 25 cl sont deux produits');
  assert.equal(names.getNameSimilarity('Jus de pomme ABC bouteille 100 cl GRANINI', 'Jus orange pur jus 1L GRANINI'), 0, 'Deux mots communs sur quatre ne suffisent pas');
  assert.equal(names.getNameSimilarity('Bière blonde Brooklyn IPA', 'Crème fraîche épaisse'), 0);
  assert.equal(names.addAlias('Beurre doux', 'beurre DOUX'), 'Beurre doux', 'Un alias déjà présent n’est pas dupliqué');
  assert.equal(names.removeAlias('A || B', 'a'), 'B');
  assert.deepEqual(names.readWeightsInKg('seau 2.75 Kg'), [2.75]);
  assert.deepEqual(names.readWeightsInKg('pièce 150 G'), [0.15]);

  // --- Rapprochement automatique ----------------------------------------
  const header = 'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock';
  const aprilCsv = [
    header,
    'Entrecôte VBF pièce 300g;5;Cuisine;à la pièce',
    'Pain losange 45g;40;Cuisine;à la pièce',
    'Beurre doux;3;Cuisine;à la pièce',
    'Moutarde;2;Cuisine;à la pièce',
  ].join('\n');
  const mayCsv = [
    header,
    'Entrecôte pièce 300g;8;Cuisine;à la pièce',
    'Pain losange 40g;50;Cuisine;à la pièce',
    'Beurre doux;4;Cuisine;à la pièce',
    'Mayonnaise seau 2.75 Kg;2;Cuisine;au Kg',
    'Poche confit 1.6 Kg;1;Cuisine;au Kg',
    'Sauce divers;1;Cuisine;au Kg',
    'Moutarde rouge;1;Bar;à la pièce',
    'Moutarde forte;1;Cuisine;à la pièce',
  ].join('\n');

  const makeProduct = (id, searchName, extra = {}) => ({
    id,
    name: searchName,
    searchName,
    supplierId: 'doquet',
    salesHistory: { apr: 5 },
    ...extra,
  });
  const products = [
    makeProduct('entrecote', 'Entrecôte VBF pièce 300g'),
    makeProduct('pain', 'Pain losange 45g'),
    makeProduct('beurre', 'Beurre doux'),
    makeProduct('mayo', 'Mayonnaise pot', {
      name: 'Mayonnaise',
      searchName: 'Mayonnaise',
      storageUnit: 'carton',
      packagingUnit: 'seau 2.75 Kg',
    }),
    makeProduct('confit', 'Poche confit', {
      storageUnit: 'carton',
      packagingUnit: 'carton x 4',
      name: 'Confit poche 1.6 Kg',
    }),
    makeProduct('divisor-kept', 'Mayonnaise seau', {
      storageUnit: 'carton',
      packagingUnit: 'seau 2.75 Kg',
      importDivisor: 5,
    }),
    makeProduct('conflict', 'Sauce divers', {
      storageUnit: 'carton',
      packagingUnit: 'sac 1 Kg ou 2 Kg',
    }),
    makeProduct('vanished', 'Poivre noir moulu'),
    makeProduct('never', 'Safran', { salesHistory: {} }),
    makeProduct('moutarde', 'Moutarde', { salesHistory: { apr: 2 } }),
    makeProduct('frozen', 'Pain frozen 45g'),
  ];
  const reconciled = matching.reconcileRatioProducts(products, {
    month: 'may',
    csvByMonth: { apr: aprilCsv, may: mayCsv },
    isProductOpen: product => product.id !== 'frozen',
  });
  const byId = Object.fromEntries(reconciled.map(product => [product.id, product]));

  assert.equal(byId.beurre.ratioImportLinks.may.status, 'ok', 'Un alias présent dans l’import reste lié');
  assert.equal(byId.beurre.searchName, 'Beurre doux');
  assert.equal(byId.entrecote.ratioImportLinks.may.status, 'auto', 'Un seul candidat de même grammage est lié automatiquement');
  assert.equal(byId.entrecote.ratioOrigins.aliases['entrecote pieces 300g'] ?? byId.entrecote.ratioOrigins.aliases['entrecote piece 300g'], 'auto', 'Un alias créé automatiquement porte son origine');
  assert.equal(readiness.isRatioLinkReady(byId.entrecote, 'may'), false, 'Liaison automatique : À vérifier, jamais Prêt à l’import');
  assert.equal(readiness.isRatioLinkReady(byId.beurre, 'may'), true, 'Alias existant présent dans le fichier : Prêt dès l’import');
  assert.equal(
    byId.entrecote.searchName,
    'Entrecôte VBF pièce 300g || Entrecôte pièce 300g',
    'L’alias retenu s’ajoute à l’ancien nom',
  );
  assert.equal(
    ratioValue(mayCsv, byId.entrecote.searchName),
    8,
    'La vente du mois suit l’alias ajouté automatiquement',
  );
  assert.equal(byId.pain.ratioImportLinks.may.status, 'toConfirm', 'Un grammage différent n’est jamais lié automatiquement');
  assert.equal(byId.pain.searchName, 'Pain losange 45g', 'Aucun alias n’est ajouté avant confirmation');
  assert.equal(byId.vanished.ratioImportLinks.may.status, 'noMovement', 'Sans candidat, un produit connu passe en aucun mouvement');
  assert.equal(
    byId.never.ratioImportLinks.may.status,
    'toConfirm',
    'Sans historique ni candidat, le produit entre quand même dans la revue (jamais non lié en silence)',
  );
  assert.equal(byId.frozen.ratioImportLinks, undefined, 'Un produit figé n’est pas touché');
  assert.equal(byId.moutarde.ratioImportLinks.may.status, 'auto', 'La destination de stock connue écarte les candidats d’un autre rayon');
  assert.equal(byId.moutarde.searchName, 'Moutarde || Moutarde forte');

  // Noms proches : proposés à confirmer, jamais liés automatiquement
  const softCsv = [
    header,
    'Fuzetea Pêche 25cl;177;Réserve Soft;bouteille',
    'Jus pomme Granini VP bouteille 100cl;44;Réserve Soft;bouteille',
    'Crème fraîche;3;Cuisine;à la pièce',
  ].join('\n');
  const allProposals = (candidates) => [...candidates.same, ...candidates.near, ...candidates.similar];
  const soft = matching.reconcileRatioProducts(
    [
      makeProduct('fuze', 'Fuze Tea pêche VC bouteille 25 cl', { salesHistory: {} }),
      makeProduct('pomme', 'Jus de pomme ABC bouteille 100 cl GRANINI', { salesHistory: {} }),
      makeProduct('brooklyn', 'Bière blonde Brooklyn Defender IPA bouteille 33 cl', { salesHistory: {} }),
    ],
    { month: 'may', csvByMonth: { may: softCsv }, isProductOpen: () => true },
  );
  assert.equal(soft[0].ratioImportLinks.may.status, 'toConfirm', 'Un nom proche est proposé à confirmer');
  assert.equal(soft[0].searchName, 'Fuze Tea pêche VC bouteille 25 cl', 'Aucun alias n’est ajouté sans validation');
  assert.equal(soft[1].ratioImportLinks.may.status, 'toConfirm');
  assert.equal(soft[2].ratioImportLinks.may.status, 'toConfirm', 'Sans aucun nom proche, le produit entre dans la revue');
  assert.deepEqual(allProposals(matching.getImportCandidates(soft[2], 'may', soft, { may: softCsv })), []);

  // Première liaison trame → inventaire (site hippo_thillois, onglet C10, janvier)
  const janCsv = [
    header,
    'Nectar ananas bouteille 100 cl;4;Réserve Soft;bouteille',
    'Jus orange nectar 100cl;6;Réserve Soft;bouteille',
    'Jus pomme 100cl PET;9;Réserve Soft;bouteille',
    'Jus pomme Granini VP bouteille 25cl;44;Réserve Soft;bouteille',
    'Purée de fruits de la passion TEISSEIRE;2;Réserve Soft;bouteille',
    'Fuzetea Pêche 25cl;177;Réserve Soft;bouteille',
    'Fuze tea the vert citron vert menthe VC 25 cl;19;Réserve Soft;bouteille',
    'Crème fraîche épaisse;3;Cuisine;à la pièce',
  ].join('\n');
  const trame = [
    ['Nectar ananas Granini PET L', 'Nectar ananas bouteille 100 cl'],
    ['Nectar orange Granini PET bouteille 1 L', 'Jus orange nectar 100cl'],
    ['Jus de pomme ABC bouteille 100 cl GRANINI', 'Jus pomme 100cl PET'],
    ['Purée de Passion bouteille 100 cl TEISSEIRE', 'Purée de fruits de la passion TEISSEIRE'],
    ['Fuze Tea pêche VC bouteille 25 cl', 'Fuzetea Pêche 25cl'],
  ];
  const trameProducts = trame.map(([searchName], index) =>
    makeProduct(`trame-${index}`, searchName, { supplierId: 'c10', salesHistory: {} }));
  const firstLink = matching.reconcileRatioProducts(trameProducts, {
    month: 'jan',
    csvByMonth: { jan: janCsv },
    isProductOpen: () => true,
  });
  firstLink.forEach((product, index) => {
    const [searchName, expected] = trame[index];
    assert.equal(product.ratioImportLinks.jan.status, 'toConfirm', `${searchName} doit entrer dans la revue`);
    assert.equal(product.searchName, searchName, `${searchName} ne doit jamais être lié automatiquement`);
    const proposed = matching.getImportCandidates(product, 'jan', firstLink, { jan: janCsv });
    const proposals = allProposals(proposed);
    assert.equal(proposals[0], expected, `${searchName} doit proposer « ${expected} » en premier`);
    assert.ok(proposed.similar.length <= 3);
  });
  assert.ok(
    names.getNameSimilarity('Nectar orange Granini PET bouteille 1 L', 'Jus orange nectar 50cl') === 0,
    'Un grammage différent élimine le candidat',
  );
  assert.ok(
    names.getNameSimilarity('Nectar ananas Granini PET L', 'Nectar ananas bouteille 100 cl') > 0,
    'Une unité sans chiffre (PET L) n’élimine pas le candidat',
  );

  // « Aucun mouvement » réservé aux produits déjà liés un mois précédent
  const unseen = matching.reconcileRatioProducts(
    [
      makeProduct('known', 'Poivre noir moulu', { salesHistory: {} , ratioImportLinks: { jan: { status: 'ok', alias: 'Poivre noir moulu' } } }),
      makeProduct('fresh', 'Poivre blanc entier', { salesHistory: {} }),
    ],
    { month: 'feb', csvByMonth: { feb: janCsv }, isProductOpen: () => true },
  );
  assert.equal(unseen[0].ratioImportLinks.feb.status, 'noMovement');
  assert.equal(unseen[1].ratioImportLinks.feb.status, 'toConfirm');

  // Reprise : un ancien statut « non lié » ou « aucun mouvement » automatique est recalculé,
  // un choix de l'utilisateur est conservé
  const stale = matching.reconcileRatioProducts(
    [
      makeProduct('s1', 'Fuze Tea pêche VC bouteille 25 cl', { salesHistory: {}, ratioImportLinks: { jan: { status: 'unlinked' } } }),
      makeProduct('s2', 'Fuze Tea pêche VC bouteille 25 cl bis', { salesHistory: {}, ratioImportLinks: { jan: { status: 'noMovement', manual: true } } }),
    ],
    { month: 'jan', csvByMonth: { jan: janCsv }, isProductOpen: () => true, onlyMissing: true },
  );
  assert.equal(stale[0].ratioImportLinks.jan.status, 'toConfirm', 'Un ancien statut non lié est recalculé');
  assert.equal(stale[1].ratioImportLinks.jan.status, 'noMovement', 'Un choix explicite est conservé');
  assert.deepEqual(
    allProposals(matching.getImportCandidates(soft[0], 'may', soft, { may: softCsv })),
    ['Fuzetea Pêche 25cl'],
  );

  // Diviseur automatique (règle 7)
  const mayoCsvProducts = matching.reconcileRatioProducts(
    [makeProduct('mayo2', 'Mayonnaise seau 2.75 Kg', {
      name: 'Mayonnaise',
      storageUnit: 'carton',
      packagingUnit: 'seau 2.75 Kg',
    })],
    { month: 'may', csvByMonth: { may: mayCsv }, isProductOpen: () => true },
  );
  assert.equal(mayoCsvProducts[0].importDivisor, 2.75, 'Le poids du conditionnement devient le diviseur');
  assert.equal(mayoCsvProducts[0].ratioOrigins.divisor, 'auto', 'Un diviseur déduit du poids n’est pas validé');
  assert.equal(readiness.isRatioLinkReady(mayoCsvProducts[0], 'may'), false, 'Conversion non validée : À vérifier');
  assert.equal(
    matching.reconcileRatioProducts(
      [products.find(product => product.id === 'divisor-kept')],
      { month: 'may', csvByMonth: { may: mayCsv }, isProductOpen: () => true },
    )[0].importDivisor,
    5,
    'Un diviseur déjà saisi n’est jamais écrasé',
  );
  const conflicting = matching.reconcileRatioProducts(
    [products.find(product => product.id === 'conflict')],
    { month: 'may', csvByMonth: { may: mayCsv }, isProductOpen: () => true },
  )[0];
  assert.equal(conflicting.ratioImportLinks.may.status, 'divisorToConfirm', 'Deux poids contradictoires vont dans « à confirmer »');
  assert.equal(conflicting.importDivisor, undefined);
  const fromName = matching.reconcileRatioProducts(
    [makeProduct('piece', 'Poche confit 1.6 Kg', {
      name: 'Confit poche pièce 150 G',
      storageUnit: 'carton',
      packagingUnit: 'carton x 4',
    })],
    { month: 'may', csvByMonth: { may: mayCsv }, isProductOpen: () => true },
  )[0];
  assert.equal(fromName.importDivisor, 0.15, 'Le poids se lit dans le nom à défaut du conditionnement');

  // Deux produits visant le même candidat : jamais de liaison automatique
  const twins = matching.reconcileRatioProducts(
    [makeProduct('t1', 'Entrecôte VBF pièce 300g'), makeProduct('t2', 'Entrecôte pièce 300g grillée')],
    {
      month: 'may',
      csvByMonth: { may: [header, 'Entrecôte pièce 300g grillée VBF;8;Cuisine;à la pièce'].join('\n') },
      isProductOpen: () => true,
    },
  );
  assert.deepEqual(
    twins.map(product => product.ratioImportLinks.may.status),
    ['toConfirm', 'toConfirm'],
    'Un candidat revendiqué par deux produits doit être confirmé à la main',
  );

  // Marqueur : seuls les produits sans statut sont traités
  const second = matching.reconcileRatioProducts(reconciled, {
    month: 'may',
    csvByMonth: { apr: aprilCsv, may: mayCsv },
    isProductOpen: product => product.id !== 'frozen',
    onlyMissing: true,
  });
  assert.equal(second, reconciled, 'Un mois déjà rapproché ne doit pas être relancé à chaque affichage');

  // Actions manuelles
  const confirmed = matching.confirmRatioAlias(byId.pain, 'may', 'Pain losange 40g', { may: mayCsv });
  assert.equal(confirmed.searchName, 'Pain losange 45g || Pain losange 40g', 'La confirmation ajoute un alias, l’historique est conservé');
  assert.equal(confirmed.ratioImportLinks.may.status, 'ok');
  assert.equal(matching.markRatioNoMovement(byId.pain, 'may').ratioImportLinks.may.status, 'noMovement');
  assert.equal(matching.confirmRatioDivisor(conflicting, 'may', 1.5).importDivisor, 1.5);
  assert.equal(matching.confirmRatioDivisor(conflicting, 'may', 1.5).ratioOrigins.divisor, 'user', 'Diviseur validé par l’utilisateur');
  assert.equal(readiness.isRatioLinkReady(confirmed, 'may'), true, '« C’est celui-ci » : alias validé, Prêt');
  assert.equal(confirmed.ratioOrigins.aliases['pain losange 40g'], 'user');
  assert.equal(readiness.isRatioLinkReady(matching.markRatioNoMovement(byId.pain, 'may'), 'may'), true, '« Pas vendu » coché : Prêt');
  assert.equal(readiness.isRatioLinkReady(matching.reopenRatioLink(confirmed, 'may'), 'may'), false);
  assert.equal(matching.clearRatioLink(confirmed, 'may').ratioImportLinks.may, undefined);

  // --- Garde-fous de la page --------------------------------------------
  assert.match(
    ratioPageSource,
    /type LinkState = 'linked' \| 'linkedZero' \| 'unlinked';/,
    'Calcul vente ratio doit conserver trois états de liaison distincts',
  );
  assert.match(
    ratioPageSource,
    /linkedZero:\s*\{[\s\S]*?border-l-\[#7C3AED\][\s\S]*?bg-\[#F5F0FF\][\s\S]*?bg-\[#7C3AED\]/,
    'L’état lié à zéro doit utiliser la palette violette sur la carte et le bouton',
  );
  assert.match(
    ratioPageSource,
    /if \(liveImportedValue === null\) \{[\s\S]*?'noMovement'[\s\S]*?return isNoMovement \? 'linkedZero' : 'unlinked';\s*\}\s*return Number\(liveImportedValue\) === 0 \? 'linkedZero' : 'linked';/,
    'null reste non lié, sauf « aucun mouvement » (violet) ; la valeur zéro est liée',
  );
  assert.match(
    ratioPageSource,
    /\) !== 'unlinked',/,
    'Le filtre et les compteurs doivent considérer le violet comme un produit lié',
  );
  assert.equal(
    (ratioPageSource.match(/getImportedValueForProduct\(/g) ?? []).length,
    (ratioPageSource.match(/approximateFallback: false/g) ?? []).length,
    'Chaque lecture de la page ratio doit désactiver la recherche approchée',
  );

  // --- En-tête cherché dans les premières lignes + colonne choisie par l'utilisateur ---
  const withTitleRows = [
    'Export inventaire théorique;;',
    'Site Hippo;;',
    ';;',
    'Libellé article;Conso Théorique Qté;Destination de Stock',
    'Steak haché rond 20% VBF 210 G;64,47;Cuisine',
  ].join('\n');
  assert.equal(ratioValue(withTitleRows, 'Steak haché rond 20% VBF 210 G'), 64.47,
    'L’en-tête n’est plus supposé en ligne 1');
  const columns = await load('inventoryColumns');
  const csvHelpers = await load('csvHelpers');
  assert.equal(csvHelpers.inspectInventoryCsv(withTitleRows).layout.headerRowIndex, 3);
  assert.deepEqual(csvHelpers.inspectInventoryCsv(withTitleRows).layout.missing, []);

  const unknownColumns = ['Nom interne;Quantité vendue', 'Steak;12'].join('\n');
  assert.deepEqual(
    csvHelpers.inspectInventoryCsv(unknownColumns).layout.missing,
    ['productName', 'consumptionValue'],
    'Colonnes introuvables : l’utilisateur doit les désigner (pas de lecture à zéro silencieuse)',
  );
  assert.equal(ratioValue(unknownColumns, 'Steak'), null);
  columns.setActiveInventoryColumnChoices({
    productName: columns.normalizeColumnText('Nom interne'),
    consumptionValue: columns.normalizeColumnText('Quantité vendue'),
  });
  assert.deepEqual(csvHelpers.inspectInventoryCsv(unknownColumns).layout.missing, []);
  assert.equal(ratioValue(unknownColumns, 'Steak'), 12, 'Le choix mémorisé est appliqué');
  columns.setActiveInventoryColumnChoices({});

  // --- Réimport : un produit Prêt dont le libellé a disparu repasse À vérifier (alias conservé) ---
  const reopened = matching.reopenRatioLink(
    { id: 'x', name: 'x', searchName: 'Steak', ratioImportLinks: { jan: { status: 'ok', alias: 'Steak' }, feb: { status: 'ok' } } },
    'jan',
  );
  assert.deepEqual(reopened.ratioImportLinks.jan, { status: 'toConfirm', alias: 'Steak' });
  assert.equal(reopened.ratioImportLinks.feb.status, 'ok', 'Les autres mois ne bougent pas');
  assert.equal(reopened.searchName, 'Steak');

  // --- Index du CSV (lecture de chaque mois) : mêmes résultats que la lecture d'origine ---
  const indexCsv = [
    'Libellé;Conso Théorique Qté;Destination de Stock',
    'Steak haché 150g;10,4;Cuisine',
    'Steak haché 150g;2,3;Bar',
    'Frites -p;7;Cuisine',
    'Frites surgelées hippo;5;Cuisine',
    'Pain 45g;3;Cuisine',
  ].join('\n');
  const exactValue = (search, divisor) => getImportedValueForProduct(indexCsv, search, divisor); // chemin d'origine (repli actif)
  ['Steak haché 150g', 'Pain 45g', 'Frites -p'].forEach((search) => {
    assert.equal(ratioValue(indexCsv, search), exactValue(search), `${search} : index et lecture d'origine identiques`);
    assert.equal(ratioValue(indexCsv, search, 4), exactValue(search, 4), `${search} : diviseur identique`);
  });
  assert.equal(ratioValue(indexCsv, 'Steak haché 150g'), 12.7, 'Deux lignes du même libellé sont additionnées');
  assert.equal(ratioValue(indexCsv, 'Frites -p || Frites surgelées hippo'), exactValue('Frites -p || Frites surgelées hippo'), 'Plusieurs alias : même résultat');
  assert.equal(ratioValue(indexCsv, 'Produit absent'), null);
  assert.equal(ratioValue(undefined, 'Pain 45g'), null);
  // Le cache tient compte des colonnes choisies et ne mélange pas deux fichiers.
  const renamedColumns = indexCsv.replace('Libellé;Conso Théorique Qté', 'Nom interne;Quantité vendue');
  assert.equal(ratioValue(renamedColumns, 'Pain 45g'), null);
  columns.setActiveInventoryColumnChoices({ productName: columns.normalizeColumnText('Nom interne'), consumptionValue: columns.normalizeColumnText('Quantité vendue') });
  assert.equal(ratioValue(renamedColumns, 'Pain 45g'), 3, 'Un choix de colonne invalide le cache');
  columns.setActiveInventoryColumnChoices({});
  assert.equal(ratioValue(renamedColumns, 'Pain 45g'), null);
  assert.equal(ratioValue(indexCsv, 'Pain 45g'), 3);

  // --- Noms proches : seuls comptent les mots du produit présents dans l'import ---
  const creme = 'Crème fraîche brique 100 cl BOURG- FLEURI';
  const cremeImport = 'Crème fraîche épaisse 30%';
  const vocabulary = names.buildImportVocabulary([cremeImport, 'Reblochon de savoie lait cru AOP 45% 450g', 'Sirop menthe 1 L']);
  assert.equal(names.getNameSimilarity(creme, cremeImport), 0, 'Sans repli, le calcul strict est inchangé');
  assert.ok(
    names.getNameSimilarity(creme, cremeImport, { importVocabulary: vocabulary }) > 0,
    'Des mots absents de tout l’import (marque, forme) ne pénalisent plus le score',
  );
  assert.equal(
    names.getNameSimilarity(creme, 'Crème fraîche épaisse 30% 25cl', { importVocabulary: vocabulary }),
    0,
    'Un grammage différent reste éliminatoire (25 cl ≠ 100 cl)',
  );
  assert.equal(
    names.getNameSimilarity('Sirop menthe 1 L', 'Crème fraîche 30%', { importVocabulary: vocabulary }),
    0,
    'Des produits sans mot commun ne sont jamais proposés',
  );
  assert.equal(
    names.getNameSimilarity('Fromage rare MARQUEX', 'Crème fraîche 30%', { importVocabulary: names.buildImportVocabulary(['Crème fraîche 30%']) }),
    0,
    'Un produit réduit à un seul mot restant ne ressemble pas à n’importe quel libellé (2 mots partagés minimum)',
  );
  assert.ok(
    names.getNameSimilarity('Crème fraîche 30% brique 1 L', 'Crème fraîche 30%', { importVocabulary: vocabulary })
      >= names.getNameSimilarity('Crème fraîche 30% brique 1 L', 'Crème fraîche 30%'),
    'Le repli ne dégrade jamais une proposition du calcul strict',
  );
  const ratioNamesSource = readFileSync(join(root, 'src', 'utils', 'ratioImportNames.ts'), 'utf8');
  assert.doesNotMatch(ratioNamesSource, /FORM_WORDS|formWords|NAME_MATCHING_KEYWORDS/, 'Aucune liste de mots de forme ni de marques');
  assert.doesNotMatch(readFileSync(join(root, 'src', 'config', 'columnKeywords.ts'), 'utf8'), /formWords/);

  const fromageCsv = [
    'Produit;Conso Théorique Qté;Destination de Stock',
    'Reblochon de savoie lait cru AOP 45% 450g;4;BOF',
    'Parmesan rape (Parmigiano Reggiano);1;BOF',
    'Crème fraîche épaisse 30%;5;BOF',
    // Les mots « fromage », « mini », « france », « frais » existent ailleurs dans un vrai import :
    // ils ne sont donc pas écartés du seuil, et seul « reblochon » reste un mot fort.
    'Fromage blanc nature 1 kg;2;BOF',
    'Mini burger pain 40g;3;BOF',
    'Poulet France label rouge;3;BOF',
    'Produits frais divers;1;BOF',
  ].join('\n');
  const formeProducts = [
    makeProduct('rebl', 'Fromage reblochon 45% mini pièce 500 g FRANCE FRAIS', { ratioImportLinks: { jan: { status: 'toConfirm' } } }),
    makeProduct('grana', 'Grana Padano 28% AOP 9 mois pièce 1 Kg AMBROSI', { ratioImportLinks: { jan: { status: 'toConfirm' } } }),
    makeProduct('creme', creme, { ratioImportLinks: { jan: { status: 'toConfirm' } } }),
  ];
  const candidatesOf = (product) => matching.getImportCandidates(product, 'jan', formeProducts, { jan: fromageCsv });
  assert.deepEqual(candidatesOf(formeProducts[0]).similar, ['Reblochon de savoie lait cru AOP 45% 450g'],
    'Le seul candidat au grammage différent est proposé');
  assert.notEqual(
    names.getNameGrammage(formeProducts[0].searchName),
    names.getNameGrammage('Reblochon de savoie lait cru AOP 45% 450g'),
    'La carte affiche donc le badge « Grammage différent »',
  );
  assert.deepEqual(candidatesOf(formeProducts[0]).same, []);
  assert.deepEqual(candidatesOf(formeProducts[1]), { same: [], near: [], similar: [] }, 'Grana : aucun libellé dans l’import');
  assert.deepEqual(candidatesOf(formeProducts[2]).similar, ['Crème fraîche épaisse 30%']);
  // Deux candidats au grammage différent : aucun n'est proposé (pas le seul).
  const twoCsv = [fromageCsv, 'Reblochon fermier 45% 400g;1;BOF'].join('\n');
  assert.deepEqual(
    matching.getImportCandidates(formeProducts[0], 'jan', formeProducts, { jan: twoCsv }).similar,
    [],
    'Plusieurs candidats au grammage différent : rien n’est proposé',
  );
  const afterReconcile = matching.reconcileRatioProducts(formeProducts, {
    month: 'jan', csvByMonth: { jan: fromageCsv }, isProductOpen: () => true,
  });
  afterReconcile.forEach((product, index) => {
    assert.equal(product.searchName, formeProducts[index].searchName, 'Jamais de liaison automatique');
  });

  console.log('Vente ratio OK : alias, nettoyage, rapprochement automatique, diviseur et absence de recherche approchée.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
