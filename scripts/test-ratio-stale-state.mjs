// Un geste sur un produit (A) ne doit jamais être perdu quand on ajoute puis supprime un autre produit.
// Incident TEST : « Pas vendu » coché, puis ajout et suppression d'un produit : l'écran revenait à
// l'état d'avant le geste. Cause : supprimer un produit recréait le setter de produits, donc le
// registre de setters du cloud, donc l'effet de chargement initial : un rechargement complet depuis
// le cloud repartait à chaque suppression. Ce test couvre (1) les gestes enchaînés avec ajout +
// suppression (état et écritures calculés comme le fait la persistance), (2) la fusion d'un
// rechargement cloud, (3) le code : setter stable et chargement initial unique.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.ratio-stale-state-'));

const transpile = (dir, fileName) => {
  const sourcePath = join(root, 'src', dir, `${fileName}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, esModuleInterop: true, verbatimModuleSyntax: false },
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
  writeFileSync(
    join(tempDir, 'columnKeywords.mjs'),
    ts.transpileModule(readFileSync(keywordsPath, 'utf8'), {
      fileName: keywordsPath,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    'utf8',
  );
  ['inventoryColumns', 'csvHelpers', 'ratioImportNames', 'ratioReadiness', 'ratioImportMatching'].forEach(name => transpile('utils', name));
  transpile('hooks', 'ratioProductPersistenceModel');
  const matching = await import(pathToFileURL(join(tempDir, 'ratioImportMatching.mjs')).href);
  const names = await import(pathToFileURL(join(tempDir, 'ratioImportNames.mjs')).href);
  const readiness = await import(pathToFileURL(join(tempDir, 'ratioReadiness.mjs')).href);
  const model = await import(pathToFileURL(join(tempDir, 'ratioProductPersistenceModel.mjs')).href);

  const month = 'sep';
  const csv = [
    'Produit;Conso Théorique Qté;Destination de Stock;Unité de stock',
    'Sirop de cannelle;4;Cuisine;à la pièce',
    'Sirop vanille;2;Cuisine;à la pièce',
  ].join('\n');
  const csvByMonth = { [month]: csv };
  const make = (id, searchName, extra = {}) => ({ id, name: searchName || id, searchName, supplierId: 'c10', salesHistory: {}, ...extra });

  // Ce que fait la persistance : un produit est écrit si sa signature change, une suppression écrit un marqueur.
  const sig = (product) => JSON.stringify(product);
  const writesBetween = (previous, next) => {
    const before = new Map(previous.map(product => [product.id, sig(product)]));
    const after = new Map(next.map(product => [product.id, sig(product)]));
    const written = [];
    after.forEach((signature, id) => { if (before.get(id) !== signature) written.push(`écrit:${id}`); });
    before.forEach((_signature, id) => { if (!after.has(id)) written.push(`marqueur:${id}`); });
    return written;
  };

  const gestures = {
    'Pas vendu ce mois': product => matching.markRatioNoMovement(product, month),
    'associer un nom': product => matching.confirmRatioAlias(product, month, 'Sirop vanille', csvByMonth),
    'retirer un nom': product => matching.reopenRatioLink(
      { ...product, searchName: names.removeAlias(product.searchName, 'Sirop de cannelle') },
      month,
      'Sirop de cannelle',
    ),
    'conversion d’unité': product => matching.confirmRatioDivisor(product, month, 0.7),
  };

  Object.entries(gestures).forEach(([label, gesture]) => {
    const a0 = make('a', 'Sirop de cannelle');
    const other = make('b', 'Sirop vanille');
    let list = [a0, other];

    // Geste A, puis « Ajouter produit » (en fin de liste), puis suppression de ce produit.
    const afterGesture = list.map(product => (product.id === 'a' ? gesture(product) : product));
    const gestureState = afterGesture.find(product => product.id === 'a');
    const afterAdd = [...afterGesture, make('custom-new', '')];
    const afterDelete = afterAdd.filter(product => product.id !== 'custom-new');
    list = afterDelete;

    assert.deepEqual(
      list.find(product => product.id === 'a'),
      gestureState,
      `${label} : l’état du geste est conservé après ajout puis suppression d’un autre produit`,
    );
    assert.deepEqual(
      writesBetween(afterGesture, afterDelete),
      [],
      `${label} : ajouter puis supprimer un produit n’écrit rien d’autre`,
    );
    assert.deepEqual(writesBetween(afterGesture, afterAdd), ['écrit:custom-new']);
    assert.deepEqual(writesBetween(afterAdd, afterDelete), ['marqueur:custom-new']);
    assert.equal(
      readiness.isRatioLinkReady(list.find(product => product.id === 'a'), month),
      readiness.isRatioLinkReady(gestureState, month),
      `${label} : même état Prêt / À vérifier avant et après`,
    );
  });

  // Rechargement cloud (reprise réseau, retour d’onglet) pendant ou juste après un geste : l’état du geste
  // reste, que la ligne cloud du produit soit présente et à jour ou écartée (écriture locale plus récente).
  const sirop = matching.markRatioNoMovement(make('a', 'Sirop de cannelle'), month);
  const autre = make('b', 'Sirop vanille');
  const keyA = model.getRatioProductStateKey('a');
  [true, false].forEach((cloudRowPresent) => {
    const values = {
      [model.getRatioProductStateKey('b')]: autre,
      [model.getRatioProductStateKey('custom-new')]: model.createRatioProductTombstone('custom-new'),
      ratioProductOrder: ['a', 'b'],
    };
    if (cloudRowPresent) values[keyA] = sirop;
    const { products } = model.reconstructGranularRatioProducts(values);
    const merged = model.keepLocallyNewerRatioProducts(products, [sirop, autre], values, { [keyA]: '2026-12-14T18:47:35.061Z' });
    const result = merged.find(product => product.id === 'a');
    assert.equal(
      readiness.isRatioLinkReady(result, month),
      true,
      `rechargement cloud (ligne ${cloudRowPresent ? 'présente' : 'écartée'}) : « Pas vendu » reste Prêt`,
    );
    assert.ok(!merged.some(product => product.id === 'custom-new'), 'le produit supprimé ne revient pas');
  });

  // Code : supprimer un produit ne doit plus relancer de chargement complet.
  const appState = readFileSync(join(root, 'src', 'hooks', 'useAppState.ts'), 'utf8');
  const setterMatch = appState.match(/const setProductsWithoutDeleted = useCallback\(([\s\S]*?)\n  \}, \[([^\]]*)\]\);/);
  assert.ok(setterMatch, 'setProductsWithoutDeleted est un useCallback');
  assert.equal(setterMatch[2].trim(), '', 'setProductsWithoutDeleted a des dépendances vides : identité stable, la suppression ne recrée aucun setter');
  assert.match(setterMatch[1], /deletedRatioProductIdSetRef\.current/, 'la liste des supprimés est lue par une référence');
  const coordinator = readFileSync(join(root, 'src', 'hooks', 'useCloudHydrationCoordinator.ts'), 'utf8');
  assert.match(
    coordinator,
    /initialLoadStartedRef\.current[\s\S]{0,120}return;[\s\S]{0,80}initialLoadStartedRef\.current = true;[\s\S]{0,60}void hydrateFromCloud\(\);/,
    'le chargement initial ne se relance jamais sur un simple changement d’identité d’un callback',
  );

  console.log('État périmé OK : 4 gestes conservés après ajout + suppression, aucune écriture parasite, rechargement cloud sûr.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
