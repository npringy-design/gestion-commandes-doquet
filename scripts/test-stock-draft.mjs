// Saisie du stock en colisage : séquences complètes frappe, pause > 600 ms, enregistrement, sortie.
// Le total ne dépend que du brouillon figé à l'entrée : jamais compté deux fois, identique que la saisie
// soit enregistrée une ou dix fois, insensible à une synchronisation reçue pendant la frappe.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(root, '.stock-draft-'));
try {
  const sourcePath = join(root, 'src', 'utils', 'stockDraftModel.ts');
  writeFileSync(join(tempDir, 'stockDraftModel.mjs'), ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath, compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const m = await import(pathToFileURL(join(tempDir, 'stockDraftModel.mjs')).href);

  // Mini page : mêmes fonctions et mêmes règles que SupplierOrderPage (même logique téléphone et PC).
  const makePage = (stock, packaging) => {
    const page = { stock, packaging, drafts: m.EMPTY_STOCK_DRAFTS, written: undefined, saves: [], timerPending: false };
    const product = () => ({
      id: 'p', packaging: page.packaging,
      stock: page.written === undefined ? page.stock : (page.written === '' ? '' : Number(page.written)),
    });
    page.write = () => {   // enregistrement différé, sortie, masquage de page, rechargement
      page.timerPending = false;
      m.collectStockDraftWrites(page.drafts, [product()]).forEach(({ value }) => {
        page.written = value;
        page.stock = value === '' ? '' : Number(value);   // la valeur revient dans l'état
        page.saves.push(value);
      });
    };
    page.focus = () => { if (!m.hasStockDraft(page.drafts, 'p')) page.drafts = m.beginStockDraft(page.drafts, product()); };
    page.type = (field, raw) => {
      if (!m.hasStockDraft(page.drafts, 'p')) page.drafts = m.beginStockDraft(page.drafts, product());
      page.drafts = m.changeStockDraft(page.drafts, 'p', field, raw);
      page.timerPending = true;
    };
    page.pause = () => { if (page.timerPending) page.write(); };            // pause de plus de 600 ms
    page.exit = () => { if (m.hasStockDraft(page.drafts, 'p')) { page.write(); page.drafts = m.endStockDraft(page.drafts, 'p'); } };
    page.sync = (value) => { page.stock = value; page.written = undefined; };  // valeur reçue d'un autre appareil
    page.shown = (field) => {
      const key = m.stockDraftKey('p', field);
      if (key in page.drafts.values) return page.drafts.values[key];
      if (page.stock === '' || page.stock === undefined) return '';
      const split = m.splitStock(page.stock, page.packaging);
      return String(field === 'cases' ? split.stockCases : split.stockPieces);
    };
    return page;
  };
  const exits = {
    Entrée: (page) => page.exit(), Tab: (page) => page.exit(), clic: (page) => page.exit(),
    masquage: (page) => page.write(), rechargement: (page) => page.write(),
  };

  Object.entries(exits).forEach(([name, exit]) => {
    // Colis de 1 : 58 pièces = 58, Col. n'affiche pas 58 pendant la frappe, pas de double comptage à la sortie.
    let page = makePage('', 1);
    page.focus(); page.type('pieces', '58'); page.pause();
    assert.equal(page.stock, 58, `colis de 1, après la pause (${name})`);
    assert.equal(page.shown('cases'), '', 'la conversion ne s’affiche pas pendant la frappe');
    exit(page);
    assert.equal(page.stock, 58, `colis de 1, sortie par ${name} : 58 et pas 116`);
    assert.deepEqual([...new Set(page.saves)], ['58']);

    // Colis de 6 : 8 pièces = 8 ; Col. 1 / Pcs. 2 seulement à la sortie.
    page = makePage('', 6);
    page.focus(); page.type('pieces', '8'); page.pause(); exit(page);
    assert.equal(page.stock, 8, `colis de 6, sortie par ${name} : 8 et pas 14`);
    if (name === 'Entrée' || name === 'Tab' || name === 'clic') {
      assert.equal(page.shown('cases'), '1');
      assert.equal(page.shown('pieces'), '2');
    }

    // 2 colis puis 8 pièces = 20.
    page = makePage('', 6);
    page.focus(); page.type('cases', '2'); page.pause(); page.exit();
    assert.equal(page.stock, 12);
    page.focus(); page.type('pieces', '8'); page.pause(); exit(page);
    assert.equal(page.stock, 20, `2 colis puis 8 pièces (${name})`);
  });

  // Frappe lente « 5 » puis « 8 » = 58, enregistrée entre les deux.
  let page = makePage('', 1);
  page.focus(); page.type('pieces', '5'); page.pause();
  assert.equal(page.stock, 5);
  page.type('pieces', '58'); page.pause();
  assert.equal(page.stock, 58, 'frappe lente');
  page.exit();
  assert.equal(page.stock, 58);

  // Enregistrer dix fois la même saisie : même total.
  page = makePage('', 6);
  page.focus(); page.type('pieces', '8');
  for (let i = 0; i < 10; i += 1) page.write();
  page.exit();
  assert.equal(page.stock, 8);
  assert.deepEqual([...new Set(page.saves)], ['8'], 'une seule valeur enregistrée, jamais un total qui grandit');

  // Retour dans la même case puis sortie sans rien changer : total identique, aucune écriture.
  page = makePage('', 6);
  page.focus(); page.type('pieces', '8'); page.pause(); page.exit();
  const savesBefore = page.saves.length;
  page.focus(); page.exit();
  assert.equal(page.stock, 8);
  assert.equal(page.saves.length, savesBefore, 'aucune écriture sans changement');
  page.focus(); page.type('pieces', '2'); page.exit();   // Pcs. 2 (affiché après conversion) retapé : 1 colis + 2 pièces = 8
  assert.equal(page.stock, 8);

  // Synchronisation reçue pendant la frappe : la saisie n'est ni écrasée ni ajoutée à la valeur reçue.
  page = makePage('', 6);
  page.focus(); page.type('pieces', '8'); page.pause();
  page.sync(100);                                   // un autre appareil écrit 100
  assert.equal(page.shown('pieces'), '8', 'la case en cours de frappe n’est pas écrasée');
  page.type('pieces', '85'); page.pause(); page.exit();
  assert.equal(page.stock, 85, 'le total vient du brouillon, pas de la valeur reçue');

  // Tout effacer = vide ; 0 tapé = 0 ; stock existant.
  page = makePage('', 6);
  page.focus(); page.type('pieces', '8'); page.pause(); page.exit();
  page.focus(); page.type('cases', ''); page.type('pieces', ''); page.pause(); page.exit();
  assert.equal(page.stock, '', 'Col. et Pcs. effacés : stock vide');
  page.focus(); page.type('pieces', '0'); page.pause(); page.exit();
  assert.equal(page.stock, 0, '0 tapé reste 0');
  page = makePage(10, 5);                            // 2 colis + 0 pièce
  page.focus(); page.type('cases', ''); page.pause(); page.exit();
  assert.equal(page.stock, '', 'Col. effacée avec un Pcs. de 0 non tapé : vide');
  page = makePage(13, 5);                            // 2 colis + 3 pièces
  page.focus(); page.type('cases', ''); page.exit();
  assert.equal(page.stock, 3, 'Pcs. non nul conservé');
  page = makePage(10, 5);
  page.focus(); page.type('cases', ''); page.type('pieces', '0'); page.exit();
  assert.equal(page.stock, 0, '0 tapé en Pcs. reste 0');

  // Câblage de la page (PC et téléphone utilisent la même fonction de saisie).
  const pageSource = read('src', 'pages', 'SupplierOrderPage.tsx');
  assert.equal((pageSource.match(/renderStockFieldInput\(p, '(?:cases|pieces)'/g) || []).length, 6, 'PC et téléphone : même saisie');
  assert.match(pageSource, /beginStockDraft\(prev, product\)/);
  assert.match(pageSource, /window\.setTimeout\(writePendingStockDrafts, STOCK_DRAFT_DELAY_MS\)/);
  assert.match(pageSource, /visibilitychange/);
  assert.match(pageSource, /pagehide/);
  assert.match(pageSource, /flushReliablePendingSaves\(\)/);
  assert.match(pageSource, /onFocus=\{\(\) => startStockDraft\(p\.id\)\}/);
  assert.match(pageSource, /onBlur=\{\(\) => commitStockDraft\(p\.id\)\}/);
  assert.match(pageSource, /key in stockDrafts\.values/, 'le brouillon prime à l’affichage');
  assert.ok(m.STOCK_DRAFT_DELAY_MS >= 300 && m.STOCK_DRAFT_DELAY_MS <= 1500);
  assert.doesNotMatch(read('src', 'utils', 'supabase.ts'), /flushAllPendingSaves|upsertOrderLineStateDebounced/);
  console.log('Stock en colisage : total jamais compté deux fois, sorties et synchronisation couvertes.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
