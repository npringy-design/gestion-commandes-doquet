// =============================================================
// utils/orderTemplateProductMatching.ts
// Rapprochement des lignes d'un PDF de trame avec les produits d'un fournisseur.
// Module pur : aucune écriture, aucun nom de fournisseur ni de produit en dur.
//
// Niveaux d'une ligne du PDF :
//  - sure      : même code source qu'une ligne de trame, ou même texte nettoyé que le nom,
//                un alias ou un article de trame d'un seul produit ;
//  - probable  : mêmes mots significatifs, même contenance lue des deux côtés, un seul
//                candidat de ce niveau, produit non revendiqué par une autre ligne ;
//  - toConfirm : une proposition existe mais un doute subsiste (contenance absente d'un côté,
//                mots en plus, plusieurs candidats, produit revendiqué deux fois, ou aucun
//                rapprochement alors que des produits existants ne sont pas encore reliés) ;
//  - none      : aucun rapprochement.
// Jamais rapprochés : deux contenances lues et différentes, fût contre bouteille.
// =============================================================

import {
  buildImportVocabulary,
  cleanImportName,
  getNameGrammage,
  getNameSimilarity,
  getNameWords,
  parseAliases,
  type ImportVocabulary,
} from './ratioImportNames';

export interface ImportedTemplateLine {
  article: string;
  code?: string;
  storageUnit?: string;
  packagingUnit?: string;
}

export interface MatchProduct {
  id: string;
  name: string;
  searchName?: string;
}

export interface MatchTemplateRow {
  productId?: string;
  article: string;
  sourceCode?: string;
}

export interface MatchKnowledge {
  products: MatchProduct[];
  // Lignes de la trame enregistrée. Une ligne sans produit sert à reconnaître un PDF
  // (mode « reimport ») mais n'est jamais proposée comme candidat.
  rows: MatchTemplateRow[];
}

export type MatchLevel = 'sure' | 'probable' | 'toConfirm' | 'none';
export type MatchMode = 'first' | 'reimport';
export type FormatState = 'same' | 'unknown';

export type MatchReason =
  | 'code'
  | 'name'
  | 'format-unknown'
  | 'format-conflict'
  | 'extra-words'
  | 'several-candidates'
  | 'tie'
  | 'duplicate-claim'
  | 'unlinked-products-remain'
  | 'row-without-product';

export interface MatchCandidate {
  productId: string;
  // 1 : tous les mots significatifs du produit sont dans la ligne ; 2 : similarité avec le
  // vocabulaire du PDF ; 3 : un mot rare du PDF en commun ; 4 : repli « plus proche » (premier import).
  tier: 1 | 2 | 3 | 4;
  format: FormatState;
  score: number;
}

export interface LineMatch {
  lineIndex: number;
  level: MatchLevel;
  // Triés du meilleur au moins bon.
  candidates: MatchCandidate[];
  // Présélection : seulement si le meilleur candidat est strictement meilleur que le suivant.
  preselectedProductId?: string;
  reasons: MatchReason[];
}

export interface MatchResult {
  matches: LineMatch[];
  // Produits que ni une ligne « sure » ni une ligne « probable » ne relie.
  unlinkedProductIds: string[];
}

const BOTTLE_WORDS = new Set(['bouteille', 'bouteilles', 'bte', 'btl', 'pet', 'vc', 'vp', 'vr', 'canette', 'canettes']);
const KEG_WORDS = new Set(['fut', 'futs']);
const NEUTRAL_WORDS = new Set([
  'pot', 'carton', 'cartons', 'colis', 'piece', 'pieces', 'sachet', 'sachets', 'barquette', 'barquettes',
  'seau', 'poche', 'boite', 'bac', 'sac', 'x', 'kg', 'g', 'l', 'cl', 'ml',
]);
const STRONG_WORD_MAX_LINES = 2;
const STRONG_WORD_MIN_LENGTH = 4;
const SCORE_EPSILON = 1e-6;

const tokens = (value: string): string[] => cleanImportName(value).split(' ').filter(Boolean);

const significantWords = (value: string): string[] => Array.from(new Set(
  getNameWords(value).filter(word => !BOTTLE_WORDS.has(word) && !KEG_WORDS.has(word) && !NEUTRAL_WORDS.has(word)),
));

// Mots du libellé et mots voisins accolés (« fuze tea » ~ « fuzetea »).
const wordBag = (words: string[]): Set<string> => {
  const bag = new Set(words);
  for (let index = 0; index < words.length - 1; index += 1) bag.add(`${words[index]}${words[index + 1]}`);
  return bag;
};

interface NameFormat {
  grammage: string;
  keg: boolean;
  bottle: boolean;
}

// Un « L » seul après un mot de bouteille (« PET L ») se lit comme un litre.
const BARE_LITER_GRAMMAGE = '1000ml';

const readFormat = (value: string): NameFormat => {
  const list = tokens(value);
  const explicit = getNameGrammage(value);
  const bareLiter = explicit === '' && list.some((token, index) => token === 'l' && index > 0 && BOTTLE_WORDS.has(list[index - 1]));
  return {
    grammage: bareLiter ? BARE_LITER_GRAMMAGE : explicit,
    keg: list.some(token => KEG_WORDS.has(token)),
    bottle: list.some(token => BOTTLE_WORDS.has(token)),
  };
};

interface ProductFormat extends NameFormat {
  // Le nom et un alias donnent des contenances différentes : le nom prime, la ligne reste à confirmer.
  conflict: boolean;
}

// Format d'un produit : le nom prime ; sans contenance dans le nom, celle des alias si tous s'accordent.
const readProductFormat = (product: MatchProduct): ProductFormat => {
  const nameFormat = readFormat(product.name);
  const aliasFormats = parseAliases(product.searchName).map(readFormat);
  const aliasGrammages = Array.from(new Set(aliasFormats.map(format => format.grammage).filter(Boolean)));
  const aliasKeg = aliasFormats.some(format => format.keg);
  const aliasBottle = aliasFormats.some(format => format.bottle);
  const nameHasPackaging = nameFormat.keg || nameFormat.bottle;
  if (nameFormat.grammage) {
    return {
      grammage: nameFormat.grammage,
      keg: nameHasPackaging ? nameFormat.keg : aliasKeg && !aliasBottle,
      bottle: nameHasPackaging ? nameFormat.bottle : aliasBottle && !aliasKeg,
      conflict: aliasGrammages.some(grammage => grammage !== nameFormat.grammage),
    };
  }
  return {
    grammage: aliasGrammages.length === 1 ? aliasGrammages[0] : '',
    keg: nameHasPackaging ? nameFormat.keg : aliasKeg && !aliasBottle,
    bottle: nameHasPackaging ? nameFormat.bottle : aliasBottle && !aliasKeg,
    conflict: aliasGrammages.length > 1,
  };
};

type FormatVerdict = 'different' | FormatState;

const compareFormats = (line: NameFormat, product: ProductFormat): FormatVerdict => {
  if (line.grammage && product.grammage && line.grammage !== product.grammage) return 'different';
  if ((line.keg && product.bottle && !product.keg) || (product.keg && line.bottle && !line.keg)) return 'different';
  // Même contenance lue des deux côtés ; « fût » d'un seul côté laisse le doute (à confirmer).
  const bothRead = line.grammage !== '' && product.grammage !== '';
  return bothRead && line.keg === product.keg ? 'same' : 'unknown';
};

interface NameEntry {
  text: string;
  key: string;
  words: string[];
  kind: 'name' | 'alias' | 'row';
  productId?: string;
  code?: string;
}

// Mots d'un libellé du produit, recollés quand le PDF les écrit accolés (« fuze tea » / « fuzetea »).
const joinWordsFoundIn = (words: string[], other: Set<string>): string[] => {
  const result: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const joined = index + 1 < words.length ? `${words[index]}${words[index + 1]}` : '';
    if (joined !== '' && other.has(joined)) { result.push(joined); index += 1; } else result.push(words[index]);
  }
  return result;
};

const productTexts = (product: MatchProduct): string[] => [product.name, ...parseAliases(product.searchName)];

const buildEntries = (knowledge: MatchKnowledge, includeProductless: boolean): NameEntry[] => {
  const knownIds = new Set(knowledge.products.map(product => product.id));
  const entries: NameEntry[] = [];
  knowledge.products.forEach(product => {
    productTexts(product).forEach((text, index) => {
      entries.push({ text, key: cleanImportName(text), words: significantWords(text), kind: index === 0 ? 'name' : 'alias', productId: product.id });
    });
  });
  knowledge.rows.forEach(row => {
    const linked = row.productId !== undefined && knownIds.has(row.productId);
    if (!linked && (!includeProductless || row.productId !== undefined)) return;
    entries.push({
      text: row.article,
      key: cleanImportName(row.article),
      words: significantWords(row.article),
      kind: 'row',
      productId: linked ? row.productId : undefined,
      code: row.sourceCode?.trim() || undefined,
    });
  });
  return entries;
};

const rankKey = (candidate: MatchCandidate): [number, number, number] => [
  candidate.tier,
  candidate.format === 'same' ? 0 : 1,
  -candidate.score,
];

const compareRank = (left: MatchCandidate, right: MatchCandidate): number => {
  const a = rankKey(left);
  const b = rankKey(right);
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return Math.abs(a[2] - b[2]) < SCORE_EPSILON ? 0 : a[2] - b[2];
};

const jaccard = (left: string[], right: string[]): number => {
  const union = new Set([...left, ...right]);
  if (union.size === 0) return 0;
  const shared = left.filter(word => right.includes(word)).length;
  return shared / union.size;
};

export const matchImportLines = (
  lines: ImportedTemplateLine[],
  knowledge: MatchKnowledge,
  options: { mode: MatchMode },
): MatchResult => {
  const includeProductless = options.mode === 'reimport';
  const entries = buildEntries(knowledge, includeProductless);
  const productsById = new Map(knowledge.products.map(product => [product.id, product]));
  const productFormats = new Map(knowledge.products.map(product => [product.id, readProductFormat(product)]));
  const vocabulary: ImportVocabulary = buildImportVocabulary(lines.map(line => line.article));
  const lineWordCounts = new Map<string, number>();
  lines.forEach(line => {
    new Set(significantWords(line.article)).forEach(word => lineWordCounts.set(word, (lineWordCounts.get(word) ?? 0) + 1));
  });

  const formatOf = (line: NameFormat, productId: string): FormatVerdict => {
    const format = productFormats.get(productId);
    return format ? compareFormats(line, format) : 'unknown';
  };

  const matches: LineMatch[] = lines.map((line, lineIndex) => {
    const base: LineMatch = { lineIndex, level: 'none', candidates: [], reasons: [] };
    const article = line.article.trim();
    if (!article) return base;
    const lineFormat = readFormat(article);
    const lineKey = cleanImportName(article);
    const lineCode = line.code?.trim() || '';
    const lineWords = significantWords(article);
    const lineBag = wordBag(lineWords);

    // 1. Sûr : code source ou texte identique.
    const sureEntries = entries.filter(entry => (
      (lineCode !== '' && entry.code === lineCode) || (entry.key !== '' && entry.key === lineKey)
    ));
    const sureProductIds = new Set<string>();
    let sureWithoutProduct = false;
    let sureByCode = false;
    sureEntries.forEach(entry => {
      if (entry.productId === undefined) { sureWithoutProduct = true; return; }
      const verdict = formatOf(lineFormat, entry.productId);
      if (verdict === 'different') return;
      sureProductIds.add(entry.productId);
      if (lineCode !== '' && entry.code === lineCode) sureByCode = true;
    });
    if (sureProductIds.size === 1 && !sureWithoutProduct) {
      const [productId] = Array.from(sureProductIds);
      const conflict = productFormats.get(productId)?.conflict === true;
      const nameKey = cleanImportName(productsById.get(productId)?.name ?? '');
      const viaName = sureEntries.some(entry => entry.productId === productId && (entry.kind !== 'alias' || entry.key === nameKey));
      // Nom et alias de contenances différentes : le nom prime et la ligne reste à confirmer,
      // sauf quand le code source ou le nom lui-même désigne le produit.
      if (!conflict || sureByCode || viaName) {
        return {
          ...base,
          level: 'sure',
          candidates: [{ productId, tier: 1, format: 'same', score: 1 }],
          preselectedProductId: productId,
          reasons: [sureByCode ? 'code' : 'name'],
        };
      }
      return {
        ...base,
        level: 'toConfirm',
        candidates: [{ productId, tier: 1, format: 'unknown', score: 1 }],
        preselectedProductId: productId,
        reasons: ['format-conflict'],
      };
    }
    if (sureProductIds.size === 0 && sureWithoutProduct) {
      return { ...base, level: 'sure', reasons: ['row-without-product', sureByCode ? 'code' : 'name'] };
    }

    // 2. Candidats.
    const found = new Map<string, MatchCandidate>();
    knowledge.products.forEach(product => {
      const verdict = formatOf(lineFormat, product.id);
      if (verdict === 'different') return;
      const texts = productTexts(product);
      let tier: MatchCandidate['tier'] | null = null;
      let score = 0;
      let equalSets = false;
      for (const text of texts) {
        const rawWords = significantWords(text);
        const words = joinWordsFoundIn(rawWords, lineBag);
        if (words.length === 0 || !words.every(word => lineBag.has(word))) continue;
        const value = jaccard(rawWords, lineWords);
        if (tier !== 1 || value > score) { tier = 1; score = value; }
        if (rawWords.length === lineWords.length && value === 1) equalSets = true;
      }
      if (tier === null) {
        const similarity = Math.max(0, ...texts.map(text => getNameSimilarity(article, text, { importVocabulary: vocabulary })));
        if (similarity > 0) { tier = 2; score = similarity; }
      }
      if (tier === null) {
        const strong = lineWords.filter(word => (
          word.length >= STRONG_WORD_MIN_LENGTH
          && !/\d/.test(word)
          && (lineWordCounts.get(word) ?? 0) <= STRONG_WORD_MAX_LINES
          && texts.some(text => significantWords(text).includes(word))
        ));
        if (strong.length > 0) { tier = 3; score = strong.length; }
      }
      if (tier === null) return;
      const state: FormatState = verdict === 'same' ? 'same' : 'unknown';
      found.set(product.id, { productId: product.id, tier, format: state, score: equalSets ? score + 1 : score });
    });
    const candidates = Array.from(found.values()).sort(compareRank);

    if (candidates.length === 0) return base;

    const [first, second] = candidates;
    const tie = second !== undefined && compareRank(first, second) === 0;
    // Présélection : seulement un candidat dont tous les mots sont retrouvés, jamais en cas d'égalité.
    const preselectedProductId = tie || first.tier !== 1 ? undefined : first.productId;
    const reasons: MatchReason[] = [];
    if (candidates.length > 1) reasons.push('several-candidates');
    if (tie) reasons.push('tie');
    const productFormat = productFormats.get(first.productId);
    if (first.format !== 'same') reasons.push('format-unknown');
    if (productFormat?.conflict) reasons.push('format-conflict');
    const equal = first.tier === 1 && first.score > 1;
    if (!equal) reasons.push('extra-words');

    const probable = !tie && equal && first.format === 'same' && productFormat?.conflict !== true;
    return {
      ...base,
      level: probable ? 'probable' : 'toConfirm',
      candidates,
      preselectedProductId,
      reasons,
    };
  });

  // Article déjà lu plus haut dans le PDF : la première occurrence garde sa proposition, la suivante demande
  // une réponse et ne dispute pas le produit à la première.
  const seenArticles = new Set<string>();
  matches.forEach(match => {
    const key = (lines[match.lineIndex]?.article ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!key) return;
    if (!seenArticles.has(key)) { seenArticles.add(key); return; }
    if (!match.preselectedProductId) return;
    match.level = 'toConfirm';
    match.preselectedProductId = undefined;
    if (!match.reasons.includes('duplicate-claim')) match.reasons.push('duplicate-claim');
  });

  // 3. Un produit revendiqué par deux lignes : une ligne « sûre » ou la seule revendication strictement la plus
  // forte garde sa proposition ; sinon toutes passent en « à confirmer », sans présélection.
  const strength = (match: LineMatch): number => {
    if (match.level === 'sure') return 100;
    return match.candidates.find(candidate => candidate.productId === match.preselectedProductId)?.score ?? 0;
  };
  const claims = new Map<string, number[]>();
  matches.forEach(match => {
    if (match.preselectedProductId) {
      claims.set(match.preselectedProductId, [...(claims.get(match.preselectedProductId) ?? []), match.lineIndex]);
    }
  });
  claims.forEach(indexes => {
    if (indexes.length < 2) return;
    const best = Math.max(...indexes.map(index => strength(matches[index])));
    const strongest = indexes.filter(index => Math.abs(strength(matches[index]) - best) < SCORE_EPSILON);
    indexes.forEach(index => {
      if (strongest.length === 1 && strongest[0] === index) return;
      const match = matches[index];
      match.level = 'toConfirm';
      match.preselectedProductId = undefined;
      if (!match.reasons.includes('duplicate-claim')) match.reasons.push('duplicate-claim');
    });
  });

  const linked = new Set<string>();
  matches.forEach(match => {
    if ((match.level === 'sure' || match.level === 'probable') && match.preselectedProductId) linked.add(match.preselectedProductId);
  });
  const unlinkedProductIds = knowledge.products.map(product => product.id).filter(id => !linked.has(id));

  // 4. Premier import : jamais de création silencieuse tant que des produits existants ne sont pas reliés.
  if (options.mode === 'first' && unlinkedProductIds.length > 0) {
    const unlinked = unlinkedProductIds
      .map(id => productsById.get(id))
      .filter((product): product is MatchProduct => product !== undefined);
    matches.forEach(match => {
      if (match.level !== 'none') return;
      const article = lines[match.lineIndex]?.article.trim() ?? '';
      if (!article) return;
      const lineFormat = readFormat(article);
      const closest = unlinked
        .filter(product => formatOf(lineFormat, product.id) !== 'different')
        .map(product => ({
          product,
          score: Math.max(0, ...productTexts(product).map(text => getNameSimilarity(article, text, { importVocabulary: vocabulary, ignoreGrammage: true }))),
        }))
        .filter(item => item.score > 0)
        .sort((left, right) => right.score - left.score)
        .slice(0, 3);
      match.level = 'toConfirm';
      match.candidates = closest.map(item => ({ productId: item.product.id, tier: 4, format: 'unknown', score: item.score }));
      match.reasons = ['unlinked-products-remain'];
    });
  }

  return { matches, unlinkedProductIds };
};
