import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import { parseMarginCatalogFromWorkbook } from '../src/utils/takeRateMarginParser.js';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-analysis-'));
const transpile = name => {
  const output = ts.transpileModule(readFileSync(join(root, 'src', 'utils', `${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace("'./takeRateResultsModel'", "'./takeRateResultsModel.mjs'")
    .replace("from 'papaparse'", "from 'papaparse'");
  writeFileSync(join(tempDir, `${name}.mjs`), output, 'utf8');
};

try {
  transpile('takeRateResultsModel');
  transpile('takeRateAnalysisModel');
  const model = await import(pathToFileURL(join(tempDir, 'takeRateAnalysisModel.mjs')).href);

  // Colonnes facultatives du classeur de marge.
  const parse = table => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(table), 'Produits');
    return parseMarginCatalogFromWorkbook(workbook, XLSX);
  };
  const [full, noVat] = parse([
    ['Produit', 'Sous-famille', 'Famille', 'Catégorie', 'TVA', 'CR HT', 'PV TTC'],
    ['Kir', 'Kirs', 'Apéritif', 'Apéritifs', '20 %', 0.22, 4.9],
    ['Frites', '', 'Food', '', 5.5, 1, 4],
  ]);
  assert.deepEqual([full.section, full.category, full.subFamily, full.vatRate], ['Apéritif', 'Apéritifs', 'Kirs', 20]);
  assert.deepEqual([noVat.section, noVat.category, noVat.subFamily, noVat.vatRate], ['Food', undefined, undefined, undefined]);
  const [plain] = parse([['Produit', 'Famille', 'CR HT', 'PV TTC'], ['Kir', 'Apéritif', 0.22, 4.9]]);
  assert.equal('category' in plain || 'subFamily' in plain || 'vatRate' in plain, false, 'sans les colonnes, import inchangé');

  // Ventes « Compte seul » et exclusions.
  const csv = [
    'CATEGORIE,LIBELLE,PRIX_PLU,NOMBRE,COMPTE_SEUL',
    'Apéritifs,Kir,4.08,120,97',
    'Apéritifs,Kir,0,5,5',
    'Eaux,San Pellegrino 1 L,4,3,3',
    'Plats,Entrecôte 300 L,20,2,2',
    'Plats Enfant,Nuggets,5,2,2',
    'Desserts,Mousse au Chocolat M,3,2,2',
    'Glaces,Coupe 1 Boule,2,2,2',
  ].join('\n');
  assert.deepEqual([...model.readTakeRateAloneSales(csv)], [['kir', 97], ['san pellegrino 1 l', 3]]);
  assert.equal(model.readTakeRateAloneSales('LIBELLE,NOMBRE\nKir,3'), null);

  // Taux, moyenne simple, évolution en points, marges et profils.
  const rows = [
    { label: 'Kir', family: 'Apéritif', category: 'Apéritifs', subFamily: 'Kirs', linkedImports: ['Kir'], costHt: '0,22', sellPriceHt: '4,90', vatRate: '20' },
    { label: 'Ricard', family: 'Apéritif', category: 'Apéritifs', linkedImports: ['Ricard'], costHt: '1', sellPriceHt: '4' },
  ];
  const result = model.buildTakeRateAnalysis({
    rows,
    months: [
      { key: 'sep', covers: 1000, sales: new Map([['kir', 80], ['ricard', 20]]) },
      { key: 'oct', covers: 500, sales: new Map([['kir', 60]]) },
    ],
  });
  const [category] = result.categories;
  assert.deepEqual(category.rates, [10, 12]);
  assert.equal(category.average, 11);
  assert.equal(category.evolution, 2);
  assert.deepEqual(category.families.map(family => family.name), ['', 'Kirs']);
  const kir = result.products.find(product => product.name === 'Kir');
  const unit = 4.9 / 1.2 - 0.22;
  assert.ok(Math.abs(kir.margin.unit - unit) < 1e-9);
  assert.equal(kir.profile, 'star');
  assert.equal(result.products.find(product => product.name === 'Ricard').profile, 'unknown', 'sans TVA : marge inconnue');
  assert.ok(Math.abs(result.totalMargin.total - unit * 140) < 1e-9);
  assert.ok(Math.abs(result.totalMargin.perCover - (unit * 140) / 1500) < 1e-9);
  assert.ok(Math.abs(result.totalMargin.highShare - 140 / 160) < 1e-9);
  const noCovers = model.buildTakeRateAnalysis({ rows, months: [{ key: 'sep', covers: 0, sales: new Map([['kir', 8]]) }] });
  assert.deepEqual(noCovers.total.rates, [null], 'taux vide tant que les couverts ne sont pas saisis');
  assert.equal(model.buildTakeRateAnalysis({ rows, months: [{ key: 'sep', covers: 10, sales: new Map([['kir', 8]]) }], excludedCategories: ['Apéritifs'] }).products.length, 0);

  console.log('Tests analyse du taux de prise : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
