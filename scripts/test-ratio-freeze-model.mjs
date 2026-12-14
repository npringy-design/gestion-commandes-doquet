import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourcePath = join(process.cwd(), 'src', 'utils', 'ratioFreezeModel.ts');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-ratio-freeze-'));

try {
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName: sourcePath,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: false,
    },
  });
  assert.equal(
    diagnostics.length,
    0,
    diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'),
  );

  const compiledPath = join(tempDir, 'ratioFreezeModel.mjs');
  writeFileSync(compiledPath, outputText.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"), 'utf8');
  ['ratioImportNames', 'ratioReadiness'].forEach((name) => {
    const path = join(process.cwd(), 'src', 'utils', `${name}.ts`);
    const compiled = ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path,
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
    }).outputText;
    writeFileSync(join(tempDir, `${name}.mjs`), compiled.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"), 'utf8');
  });
  const model = await import(pathToFileURL(compiledPath).href);
  const readiness = await import(pathToFileURL(join(tempDir, 'ratioReadiness.mjs')).href);

  const legacy = { oct: true };
  let suppliers = {};
  let products = {};

  assert.equal(
    model.isRatioSupplierMonthFrozen(legacy, suppliers, 'bof', 'oct'),
    true,
    'Un ancien mois figé doit rester figé avant migration fournisseur',
  );

  suppliers = model.setRatioSupplierMonthFreeze(suppliers, 'bof', 'oct', false);
  assert.equal(model.isRatioSupplierMonthFrozen(legacy, suppliers, 'bof', 'oct'), false);
  assert.equal(
    model.isRatioSupplierMonthFrozen(legacy, suppliers, 'viandes', 'oct'),
    true,
    'Défiger B.O.F. ne doit pas défiger Viandes',
  );

  suppliers = model.setRatioSupplierMonthFreeze(suppliers, 'bof', 'oct', true);
  products = model.setRatioProductMonthUnfrozen(products, 'produit-1', 'oct', true);
  assert.equal(
    model.isRatioProductMonthFrozen(legacy, suppliers, products, 'bof', 'produit-1', 'oct'),
    false,
    'Un produit explicitement défigé doit être ouvert',
  );
  assert.equal(
    model.isRatioProductMonthFrozen(legacy, suppliers, products, 'bof', 'produit-2', 'oct'),
    true,
    'Les autres produits du fournisseur doivent rester figés',
  );

  products = model.openNewRatioProductsForMonths(
    products,
    ['nouveau-carpaccio'],
    ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
  );
  assert.deepEqual(
    Object.keys(products['nouveau-carpaccio']),
    ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
    'Les douze mois du nouveau produit doivent être défigés individuellement',
  );
  assert.equal(
    model.isRatioProductMonthFrozen(legacy, suppliers, products, 'bof', 'nouveau-carpaccio', 'oct'),
    false,
    'Un nouveau produit doit être paramétrable sans défiger les produits existants',
  );
  assert.equal(
    model.isRatioProductMonthFrozen(legacy, suppliers, products, 'bof', 'produit-2', 'oct'),
    true,
    'L’ouverture automatique du nouveau produit ne doit pas défiger les autres produits',
  );

  products = model.clearRatioProductMonthOverrides(products, ['produit-1'], 'oct');
  assert.equal(
    model.isRatioProductMonthFrozen(legacy, suppliers, products, 'bof', 'produit-1', 'oct'),
    true,
    'Refiger le fournisseur doit supprimer l’exception produit',
  );

  // --- Modèle « Prêt » : protégé = ancien figé sans surcharge OU Prêt ---
  const ready = (status, flag, link = {}) => ({
    id: 'p',
    name: 'Produit',
    ratioImportLinks: { jan: { status, ...link } },
    ratioSnapshots: { jan: flag === undefined ? {} : { ready: flag } },
  });
  assert.equal(model.isRatioProductMonthReady(ready('ok', true, { alias: 'Libelle import' }), 'jan'), true);
  assert.equal(model.isRatioProductMonthReady(ready('auto', true, { alias: 'Libelle import' }), 'jan'), false, 'Renommage automatique : À vérifier');
  assert.equal(model.isRatioProductMonthReady(ready('noMovement', true, { manual: true }), 'jan'), true, 'Pas vendu coché = Prêt');
  assert.equal(model.isRatioProductMonthReady(ready('noMovement', true), 'jan'), false, 'Pas vendu posé par le système : À vérifier');
  assert.equal(model.isRatioProductMonthReady(ready('toConfirm', true), 'jan'), false, 'À vérifier : snapshot ignoré');
  assert.equal(model.isRatioProductMonthReady(ready('divisorToConfirm', true), 'jan'), false);
  assert.equal(model.isRatioProductMonthReady(ready('unlinked', true), 'jan'), false);
  assert.equal(model.isRatioProductMonthReady(ready('ok', undefined, { alias: 'A' }), 'jan'), false, 'Ancien snapshot sans marqueur : valeur non enregistrée');
  assert.equal(model.isRatioProductMonthReady(ready('ok', false, { alias: 'A' }), 'jan'), false);
  assert.equal(model.isRatioProductMonthReady({ id: 'p', ratioImportLinks: {}, ratioSnapshots: { jan: { ready: true } } }, 'jan'), false, 'Sans statut de liaison : pas Prêt');
  assert.equal(model.isRatioProductMonthReady({ id: 'p' }, 'jan'), false);
  assert.equal(model.isRatioProductMonthReady(ready('ok', true, { alias: 'A' }), 'feb'), false, 'Un mois ne protège pas un autre mois');

  // --- Règle « Prêt » (utils/ratioReadiness.ts) ---
  const linked = (extra = {}, link = { status: 'ok', alias: 'Libellé du fichier' }) => ({
    name: 'Crème fraîche 1 L',
    ratioImportLinks: { sep: link },
    ...extra,
  });
  assert.equal(readiness.isRatioLinkReady(linked(), 'sep'), true, 'ok, alias existant sans origine enregistrée : confirmé');
  assert.equal(readiness.isRatioLinkReady(linked({}, { status: 'ok', alias: 'creme fraiche 1l' }), 'sep'), true, 'Nom identique au nom attendu');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioOrigins: { aliases: { 'libelle du fichier': 'auto' } } }), 'sep'), false, 'Alias créé automatiquement : À vérifier');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioOrigins: { aliases: { 'creme fraiche 1 l': 'auto' } } }, { status: 'ok', alias: 'Crème fraîche 1 L' }), 'sep'), true, 'Nom identique : Prêt même si l’alias est marqué automatique');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioOrigins: { aliases: { 'libelle du fichier': 'user' } } }), 'sep'), true, 'Alias validé par un geste');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioImportLinks: { sep: { status: 'ok', alias: 'Libellé du fichier' }, aug: { status: 'auto', alias: 'Libellé du fichier' } } }), 'sep'), false, 'Ancienne trace automatique dans un autre mois : À vérifier');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioImportLinks: { sep: { status: 'ok', alias: 'Libellé du fichier' }, aug: { status: 'auto', alias: 'Libellé du fichier' } }, ratioOrigins: { aliases: { 'libelle du fichier': 'user' } } }), 'sep'), true, 'Un geste de l’utilisateur l’emporte sur l’ancienne trace');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioOrigins: { divisor: 'auto' } }), 'sep'), false, 'Conversion posée automatiquement : À vérifier');
  assert.equal(readiness.isRatioLinkReady(linked({ ratioOrigins: { divisor: 'user' } }), 'sep'), true, 'Conversion validée');
  assert.equal(readiness.isRatioLinkReady(linked({}, { status: 'divisorToConfirm', alias: 'A' }), 'sep'), false);
  assert.equal(readiness.isRatioLinkReady(linked({}, { status: 'toConfirm' }), 'sep'), false);
  assert.equal(readiness.isRatioLinkReady(linked({}, { status: 'noMovement', manual: true }), 'sep'), true);
  assert.equal(readiness.isRatioLinkReady(linked({}, { status: 'noMovement' }), 'sep'), false);
  assert.equal(readiness.isRatioLinkReady({ name: 'X' }, 'sep'), false, 'Sans liaison : pas Prêt');
  // Les anciens marqueurs sans validation ne comptent pas : marqueur ready + renommage automatique = pas Prêt.
  assert.equal(model.isRatioProductMonthReady({ name: 'X', ratioImportLinks: { sep: { status: 'auto', alias: 'Y' } }, ratioSnapshots: { sep: { ready: true } } }, 'sep'), false, 'Ancien marqueur ignoré');

  // Cas des données de TEST : fournisseur sans valeur explicite = ancien statut global (5 mois) ;
  // valeur explicite par fournisseur = prioritaire (seul vins/janvier est figé) ; anciens snapshots non Prêt.
  const testLegacy = { jan: true, feb: true, mar: true, apr: true, may: true, jun: false, jul: false };
  const testSuppliers = { vins: { jan: true, feb: false }, doquet: { jan: false, feb: false } };
  const protectedOf = (supplierId, product, month, unfrozen = {}) => model.isRatioProductMonthProtected(testLegacy, testSuppliers, unfrozen, supplierId, product, month);
  const stale = { id: 'x', ratioImportLinks: { feb: { status: 'ok' } }, ratioSnapshots: { feb: { salesValue: 0 } } };
  assert.equal(protectedOf('domafrais', { id: 'd' }, 'mar'), true, 'domafrais : ancien statut global');
  assert.equal(protectedOf('domafrais', { id: 'd' }, 'jun'), false);
  assert.equal(protectedOf('vins', { id: 'v' }, 'jan'), true);
  assert.equal(protectedOf('vins', stale, 'feb'), false, 'Snapshot d’un mois non figé : ignoré');
  assert.equal(protectedOf('doquet', stale, 'feb'), false);
  assert.equal(protectedOf('doquet', { ...ready('ok', true, { alias: 'A' }), id: 'q' }, 'jan'), true, 'Prêt protège un mois ouvert');
  assert.equal(protectedOf('vins', { id: 'v' }, 'jan', { v: { jan: true } }), false, 'Surcharge « défigé » du produit : non protégé');
  assert.equal(protectedOf('doquet', { id: 'orphan' }, 'jan', { orphan: { jan: true } }), false, 'Surcharge orpheline sans effet');

  // --- Marqueur Prêt : pose, retrait, et cohérence avec Figer / Défiger ---
  const sealed = { id: 's', name: 'S', ratioImportLinks: { jan: { status: 'ok', alias: 'A' } }, ratioSnapshots: { jan: { salesValue: 5, ready: true } } };
  const reopened = model.setRatioSnapshotReady(sealed, 'jan', false);
  assert.equal(model.isRatioProductMonthReady(reopened, 'jan'), false, 'Retrait du marqueur : le produit relit le CSV');
  assert.equal(reopened.ratioSnapshots.jan.salesValue, 5, 'Le snapshot n’est pas supprimé, il est ignoré');
  assert.equal(sealed.ratioSnapshots.jan.ready, true, 'Aucune mutation de l’objet d’origine');
  assert.equal(model.isRatioProductMonthReady(model.setRatioSnapshotReady(reopened, 'jan', true), 'jan'), true);
  assert.equal(model.setRatioSnapshotReady({ id: 'n' }, 'jan', false).id, 'n', 'Sans snapshot : rien à retirer');
  assert.equal(model.setRatioSnapshotReady(sealed, 'jan', true), sealed, 'Déjà Prêt : même objet');
  // Défiger un fournisseur ou un produit retire aussi le marqueur : jamais « défigé mais protégé ».
  const legacyOpen = { jan: false };
  assert.equal(
    model.isRatioProductMonthProtected(legacyOpen, {}, {}, 'bof', model.setRatioSnapshotReady(sealed, 'jan', false), 'jan'),
    false,
  );
  const hookSource = readFileSync(join(process.cwd(), 'src', 'hooks', 'useAppState.ts'), 'utf8');
  assert.match(hookSource, /if \(!next\) \{[\s\S]*?setRatioSnapshotReady\(p as ProductWithRatioSnapshots, m, false\)/, 'Défiger un fournisseur retire le marqueur Prêt');
  assert.match(hookSource, /if \(currentlyFrozen\) \{[\s\S]*?setRatioSnapshotReady\(p as ProductWithRatioSnapshots, m, false\)/, 'Défiger un produit retire le marqueur Prêt');
  // Le snapshot Prêt est écrit par la même fonction que le figeage : mêmes champs lus par la garde de commande.
  ['salesValue', 'ratio', 'searchName', 'isLinked'].forEach((field) => {
    assert.match(hookSource, new RegExp(`\\[month\\]: \\{[\\s\\S]*?${field}`), `Le snapshot écrit ${field}`);
  });
  assert.match(readFileSync(join(process.cwd(), 'src', 'components', 'OrderAnomalyGuard.tsx'), 'utf8'), /ratioSnapshots\[currentMonth\]\?\.isLinked/);

  // --- Réimport d'un mois déjà rempli : question avant toute écriture, « Non » n'écrit rien ---
  const statsSource = readFileSync(join(process.cwd(), 'src', 'pages', 'StatsPage.tsx'), 'utf8');
  assert.equal(
    (statsSource.match(/setDetailedInventory\(\(prev\) => \(\{ \.\.\.prev, \[targetMonth\]: content \}\)\)/g) ?? []).length,
    1,
    'Une seule écriture de l’inventaire, dans commitInventoryImport',
  );
  assert.match(statsSource, /const commitInventoryImport = \([\s\S]*?setDetailedInventory\(\(prev\) => \(\{ \.\.\.prev, \[targetMonth\]: content \}\)\)[\s\S]*?onInventoryImported\?\.\(targetMonth, content, replaced\)/);
  assert.match(statsSource, /if \(detailedInventory\[targetMonth\]\) \{[\s\S]*?setPendingReplace\(\{ content[\s\S]*?\} else \{\s*commitInventoryImport\(content, targetMonth, period \?\? null, periodMismatchWarning, false\)/, 'Mois rempli : question ; mois vide : import direct');
  assert.match(statsSource, /Remplacer les ventes de \{monthLabel\} \?/);
  assert.match(statsSource, /onClick=\{\(\) => setPendingReplace\(null\)\}\s*>\s*Non, garder l'inventaire actuel/, 'Non : ferme la question, aucune autre action');
  assert.equal((statsSource.match(/setPendingReplace\(null\)/g) ?? []).length, 2, 'Seuls Oui et Non ferment la question');
  assert.equal((hookSource.match(/importedAt: \{ \.\.\.prev\.importedAt/g) ?? []).length, 1, 'La date d’import n’est écrite que dans registerInventoryImport');
  assert.match(hookSource, /registerInventoryImport = useCallback\(\(month: string, csv: string, replaced = false\)[\s\S]*?importedAt: \{ \.\.\.prev\.importedAt, \[month\]: new Date\(\)\.toISOString\(\) \}/, 'Date en ISO UTC');
  assert.match(hookSource, /reconcileRatioMonth\(month, \{ csv, replace: replaced \}\)/);
  // Oui : seuls les produits Prêt sont recalculés ; libellé disparu = À vérifier, sauf « pas vendu ».
  assert.match(hookSource, /options\.replace\s*&& !isRatioProductMonthFrozen\(product\.id, String\(product\.supplierId \|\| 'doquet'\), month\)\s*&& isRatioLinkReady\(old, month\)/, 'Oui : seuls les produits Prêt (règle) et non figés sont recalculés');
  assert.doesNotMatch(hookSource, /isRatioLinkStatusReady/, 'Plus de Prêt déduit du seul statut de liaison');
  assert.match(hookSource, /if \(isRatioProductMonthFrozen\(product\.id, String\(product\.supplierId \|\| 'doquet'\), month\)\) frozen\+\+;\s*else if \(isRatioLinkReady\(product, month\)\) ready\+\+;/, 'La question compte les produits Prêt selon la règle, jamais les anciens marqueurs');
  assert.match(hookSource, /oldStatus === 'ok' \|\| oldStatus === 'auto'\)\s*&& !hasAliasInImport\(csvByMonth\[month\], product\.searchName\)/);
  assert.match(hookSource, /vanished \? reopenRatioLink\(product, month\) : product/);

  console.log('Figement vente OK : migration, fournisseur isolé et douze mois du nouveau produit ouverts.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
