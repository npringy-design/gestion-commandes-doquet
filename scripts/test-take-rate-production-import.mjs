// Import de caisse (Paramètres) : les mois n'ont pas d'année, donc on demande avant de remplacer les ventes d'un mois
// déjà rempli, on signale un écart de plus de 10 % avec le CA HT saisi, et un mois figé est défigé à la confirmation.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-production-import-'));
const transpile = (name) => {
  const sourcePath = join(root, 'src', 'utils', `${name}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  writeFileSync(join(tempDir, `${name}.mjs`), outputText.replace(/from '(\.\/[A-Za-z]+)'/g, "from '$1.mjs'"), 'utf8');
};

const HEADER = 'NUM_GROUPE,CATEGORIE,PRODUIT_PARENT,NUM_PLU,LIBELLE,QUANTITE_OFFERT,PRIX_PLU,NOMBRE,COMPTE_SEUL,MONTANT,COMPTE_MENU,NOMBRE_SPE,POURCENTAGE_SPE,%_DE_CATEGORIE,%_TOTAL,#/1000';
const line = (label, price, nb, alone, amount, menu) =>
  `1,Categorie,,1,${label},"0,","${price}","${nb},","${alone},","${amount}","${menu},","0,",0,"1","1","1"`;
const fileOf = (amount, quantity) => [HEADER, line('Expresso', '2', quantity, quantity, String(amount).replace('.', ','), 0)].join('\r\n');

try {
  ['takeRateResultsModel', 'takeRateSalesParser', 'takeRateCashControl', 'takeRateProductionImportGuard'].forEach(transpile);
  const guard = await import(pathToFileURL(join(tempDir, 'takeRateProductionImportGuard.mjs')).href);
  const review = (overrides) => guard.reviewTakeRateProductionImport({
    existingContent: '', newContent: fileOf(100000, 5000), salesHt: 100000, monthFrozen: false, ...overrides,
  });

  // Mois vide, total cohérent : aucun message, l'import se fait comme avant.
  assert.equal(review({}).needsConfirmation, false);
  assert.equal(review({}).hasExistingSales, false);

  // Mois déjà rempli : question avec les totaux de l'ancien et du nouveau fichier.
  const filled = review({ existingContent: fileOf(90168, 4000) });
  assert.equal(filled.needsConfirmation, true);
  assert.equal(filled.hasExistingSales, true);
  assert.deepEqual(filled.oldTotals, { sales: 4000, amountHt: 90168 });
  assert.deepEqual(filled.newTotals, { sales: 5000, amountHt: 100000 });

  // Écart de plus de 10 % avec le CA HT saisi : avertissement, sans bloquer (la confirmation reste possible).
  const gap = review({ salesHt: 80000 });
  assert.equal(gap.needsConfirmation, true);
  assert.equal(gap.gapWarning.salesHt, 80000);
  assert.equal(Math.round(gap.gapWarning.gapPercent), 25);
  assert.equal(review({ salesHt: 91000 }).gapWarning, null, '9,9 % : pas d’avertissement');
  assert.equal(review({ salesHt: 91000 }).needsConfirmation, false);
  assert.equal(review({ salesHt: 0 }).gapWarning, null, 'CA HT non saisi : rien à comparer');
  assert.equal(review({ salesHt: undefined }).needsConfirmation, false);
  assert.equal(review({ newContent: 'LIBELLE,NOMBRE\nExpresso,10\n', salesHt: 1 }).gapWarning, null, 'fichier sans montant : pas de comparaison');
  assert.equal(review({ newContent: 'LIBELLE,NOMBRE\nExpresso,10\n' }).newTotals.amountHt, null);

  // Mois figé : confirmation demandée même si le mois est vide.
  assert.equal(review({ monthFrozen: true }).needsConfirmation, true);

  // Écran : rien n'est écrit avant la confirmation ; mois figé défigé à la confirmation ; contenu du fichier inchangé.
  const stats = readFileSync(join(root, 'src', 'pages', 'StatsPage.tsx'), 'utf8');
  const handleFile = stats.slice(stats.indexOf('const handleFile'), stats.indexOf('const removeInventoryForMonth'));
  assert.equal(handleFile.includes('setPrepImportsByMonth'), false, 'handleFile n’écrit pas la caisse directement');
  assert.match(handleFile, /reviewTakeRateProductionImport\(/);
  assert.match(handleFile, /commitProductionImport\(content, targetMonth/);
  assert.match(stats, /setPrepImportsByMonth\(\(prev\) => \(\{ \.\.\.prev, \[targetMonth\]: content \}\)\)/, 'le contenu importé est stocké tel quel');
  assert.match(stats, /contient déjà des ventes\. Les remplacer \?/);
  assert.match(stats, /persistFrozenMonths\(removeFrozenTakeRateMonth\(pending\.frozenMonths, pending\.targetMonth\)\)/);
  assert.match(stats, /la confirmation le défige et il utilise alors la carte actuelle/);
  assert.match(stats, /Annuler\s*<\/button>/);

  // Autres pages qui lisent ces ventes : aucun changement de calcul (elles n'utilisent pas ces modules).
  ['PrepSheetPage.tsx', 'PrepRatiosPage.tsx'].forEach(name => {
    const source = readFileSync(join(root, 'src', 'pages', name), 'utf8');
    assert.equal(/takeRateProductionImportGuard|takeRateSnapshot|takeRateFrozenCloud/.test(source), false, `${name} n’utilise pas la garde d’import`);
  });

  console.log('Import de caisse : mois rempli, mois figé et écart de plus de 10 % confirmés avant remplacement.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
