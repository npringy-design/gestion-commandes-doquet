// =============================================================
// utils/ratioImportNames.ts
// Nettoyage et comparaison des libellés produits de l'import inventaire.
// Module pur (aucune dépendance) partagé par la lecture CSV et par le
// rapprochement automatique de Calcul vente ratio.
// =============================================================

export const ALIAS_SEPARATOR = ' || ';

const GRAMMAGE_PATTERN = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|cl|l)(?![a-z0-9])/g;
const GRAMMAGE_TOKEN_PATTERN = /^\d+(?:\.\d+)?(?:g|ml)$/;

const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'a', 'd', 'l']);

const stripAccents = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// Ramène un grammage à une unité de base : g pour les poids, ml pour les volumes.
const toCanonicalGrammage = (rawValue: string, unit: string): string => {
  const value = parseFloat(rawValue.replace(',', '.'));
  if (!Number.isFinite(value)) return '';
  const factor: Record<string, number> = { kg: 1000, gr: 1, g: 1, l: 1000, cl: 10, ml: 1 };
  const baseUnit = unit === 'kg' || unit === 'gr' || unit === 'g' ? 'g' : 'ml';
  return `${Math.round(value * factor[unit] * 1000) / 1000}${baseUnit}`;
};

// Nettoyage commun : minuscules, sans accents, sans « -p », « hippo », « (surg) »,
// « *** » ni codes d'opération (OP1112, AH26). Le grammage est conservé sous
// une forme canonique (« 100 g » et « 100g » donnent « 100g »).
export const cleanImportName = (value: string): string => {
  const withoutNoise = stripAccents(String(value || ''))
    .replace(/\(\s*surg\s*\)/g, ' ')
    .replace(/\*{3}/g, ' ')
    .replace(/\b(?:op|ah)\d+\b/g, ' ')
    .replace(/\bhippo\b/g, ' ')
    .replace(/(^|\s)-p(?=\s|$)/g, ' ');

  return withoutNoise
    .replace(GRAMMAGE_PATTERN, (_match, amount: string, unit: string) => ` ${toCanonicalGrammage(amount, unit)} `)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const cleanedTokens = (value: string): string[] =>
  cleanImportName(value).split(' ').filter(Boolean);

// Grammage de référence d'un libellé (vide s'il n'en contient pas).
export const getNameGrammage = (value: string): string =>
  Array.from(new Set(cleanedTokens(value).filter((token) => GRAMMAGE_TOKEN_PATTERN.test(token))))
    .sort()
    .join(',');

// Contenances lues dans un libellé, avec le mot d'emballage qui les précède (« 300 g, carton 5 kg »).
const PACKAGING_BEFORE_GRAMMAGE = '(?:carton|colis|paquet|sachet|sac|boite|bac|seau|barquette|poche|pot|bouteille|fut|lot)';
const readContents = (value: string) => {
  const pattern = new RegExp(`(?:(${PACKAGING_BEFORE_GRAMMAGE})\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(kg|gr|g|ml|cl|l)(?![a-z0-9])`, 'g');
  const items = Array.from(stripAccents(String(value || '')).matchAll(pattern)).map((match) => ({
    canonical: toCanonicalGrammage(match[2], match[3]),
    label: `${match[1] ? `${match[1]} ` : ''}${match[2].replace('.', ',')} ${match[3] === 'gr' ? 'g' : match[3]}`,
  }));
  return items.filter((item, index) => items.findIndex(other => other.label === item.label) === index);
};

// Contenance courte d'un libellé, lisible sur une ligne (« 50 cl », « 300 g, carton 5 kg »). Vide sans valeur lisible.
export const getNameContents = (value: string): string => readContents(value).map((item) => item.label).join(', ');

// Différence lisible entre les contenances de deux libellés : toutes les valeurs de chacun
// (« carton 5 kg ≠ 300 g, carton 5 kg »). Rien si l'un des deux n'a pas de valeur lisible
// ou si les contenances sont équivalentes (« 50 cl » et « 500 ml »).
export const describeGrammageDifference = (referenceName: string, otherName: string): string | undefined => {
  const reference = readContents(referenceName);
  const other = readContents(otherName);
  if (reference.length === 0 || other.length === 0) return undefined;
  const referenceKeys = new Set(reference.map((item) => item.canonical));
  const otherKeys = new Set(other.map((item) => item.canonical));
  const sameValues = referenceKeys.size === otherKeys.size && Array.from(referenceKeys).every((key) => otherKeys.has(key));
  if (sameValues) return undefined;
  return `${reference.map((item) => item.label).join(', ')} ≠ ${other.map((item) => item.label).join(', ')}`;
};

// Mots significatifs du libellé nettoyé, grammage exclu.
export const getNameWords = (value: string): string[] =>
  cleanedTokens(value).filter((token) => !GRAMMAGE_TOKEN_PATTERN.test(token) && !STOP_WORDS.has(token));

export type CandidateMatch = 'same' | 'grammageDiffers' | 'none';

// Mots d'emballage et de format, sans valeur pour reconnaître un produit.
const GENERIC_WORDS = new Set([
  'bouteille', 'bouteilles', 'bte', 'btl', 'pet', 'vp', 'vc', 'vr', 'fut', 'canette',
  'pot', 'carton', 'cartons', 'colis', 'piece', 'pieces', 'sachet', 'sachets',
  'barquette', 'barquettes', 'seau', 'poche', 'boite', 'bac', 'sac', 'x', 'kg', 'g', 'l', 'cl',
]);

// Mots significatifs : sans grammage, mots vides ni mots d'emballage, sans doublon.
const significantWords = (value: string): string[] =>
  Array.from(new Set(getNameWords(value).filter((word) => !GENERIC_WORDS.has(word))));

// Mots du libellé + concaténations de mots voisins (« fuze tea » ~ « fuzetea »).
const wordBag = (words: string[]): Set<string> => {
  const bag = new Set(words);
  for (let i = 0; i < words.length - 1; i += 1) bag.add(words[i] + words[i + 1]);
  return bag;
};

// Tous les mots significatifs du nom le plus court figurent dans le plus long.
export const compareImportNames = (aliasName: string, candidateName: string): CandidateMatch => {
  const aliasWords = significantWords(aliasName);
  const candidateWords = significantWords(candidateName);
  if (aliasWords.length === 0 || candidateWords.length === 0) return 'none';

  const [shorter, longer] = aliasWords.length <= candidateWords.length
    ? [aliasWords, candidateWords]
    : [candidateWords, aliasWords];
  const longerBag = wordBag(longer);
  if (!shorter.every((word) => longerBag.has(word))) return 'none';

  return getNameGrammage(aliasName) === getNameGrammage(candidateName) ? 'same' : 'grammageDiffers';
};

// Marques : mots écrits en majuscules dans le libellé d'origine (GRANINI, TEISSEIRE).
const getBrandWords = (value: string): Set<string> => new Set(
  String(value || '')
    .split(/\s+/)
    .filter((token) => /^[A-ZÀ-Ý0-9'’-]{3,}$/.test(token) && /[A-ZÀ-Ý]/.test(token))
    .map(cleanImportName)
    .filter(Boolean),
);

export const MIN_SIMILARITY = 0.6;
export const MIN_SHARED_WORDS = 2;
const BRAND_BONUS = 0.5;

// Score de proposition pour une première liaison (0 = écarté). Nombre de mots
// significatifs communs, plus un bonus par marque commune. Un grammage connu des
// deux côtés et différent écarte le candidat ; un grammage absent d'un côté (ou
// une unité sans chiffre comme « PET L ») ne l'écarte pas. Ne déclenche jamais
// de liaison automatique.
const strictSimilarity = (aName: string, bName: string, ignoreGrammage: boolean): number => {
  const grammageA = getNameGrammage(aName);
  const grammageB = getNameGrammage(bName);
  if (!ignoreGrammage && grammageA && grammageB && grammageA !== grammageB) return 0;

  const a = significantWords(aName);
  const b = significantWords(bName);
  if (a.length === 0 || b.length === 0) return 0;

  const bagA = wordBag(a);
  const bagB = wordBag(b);
  const sharedFromA = a.filter((word) => bagB.has(word));
  const sharedFromB = b.filter((word) => bagA.has(word));
  const shared = sharedFromA.length >= sharedFromB.length ? sharedFromA : sharedFromB;

  if (shared.length < Math.min(MIN_SHARED_WORDS, a.length, b.length)) return 0;
  if (shared.length / Math.min(a.length, b.length) < MIN_SIMILARITY) return 0;

  const brands = new Set([...getBrandWords(aName), ...getBrandWords(bName)]);
  const brandBonus = shared.filter((word) => brands.has(word)).length * BRAND_BONUS;
  return shared.length + brandBonus;
};

// Vocabulaire de l'import en cours : chaque mot (et mot voisin accolé) des libellés, avec le
// nombre de libellés qui le contiennent.
export type ImportVocabulary = Map<string, number>;

export const buildImportVocabulary = (names: string[]): ImportVocabulary => {
  const vocabulary: ImportVocabulary = new Map();
  names.forEach((name) => {
    wordBag(significantWords(name)).forEach((word) => vocabulary.set(word, (vocabulary.get(word) ?? 0) + 1));
  });
  return vocabulary;
};

// Un mot est « fort » s'il n'apparaît que dans très peu de libellés de l'import (il identifie
// alors le produit, contrairement à « fromage » ou « crème »). Propriété de l'import, pas une liste.
const RARE_WORD_MAX_LABELS = 2;

// Même seuil que strictSimilarity, mais seuls comptent les mots du produit de la trame
// présents dans au moins un libellé de l'import : un mot absent de tout l'import (marque,
// mot de forme…) ne pénalise pas le score. Aucune liste de marques ni de mots de forme.
// Chiffres et pourcentages restent toujours comparés ; un grammage différent reste éliminatoire.
// Le minimum de mots partagés se calcule sur les mots d'origine du produit : un produit réduit
// à un seul mot restant ne ressemble donc pas à n'importe quel libellé.
const relaxedSimilarity = (
  aName: string,
  bName: string,
  ignoreGrammage: boolean,
  vocabulary: ImportVocabulary,
): number => {
  const grammageA = getNameGrammage(aName);
  const grammageB = getNameGrammage(bName);
  if (!ignoreGrammage && grammageA && grammageB && grammageA !== grammageB) return 0;

  const originalA = significantWords(aName);
  const b = significantWords(bName);
  if (originalA.length === 0 || b.length === 0) return 0;
  const a = originalA.filter((word) => /\d/.test(word) || vocabulary.has(word));
  if (a.length === 0) return 0;

  const bagA = wordBag(a);
  const bagB = wordBag(b);
  const sharedFromA = a.filter((word) => bagB.has(word));
  const sharedFromB = b.filter((word) => bagA.has(word));
  const shared = sharedFromA.length >= sharedFromB.length ? sharedFromA : sharedFromB;
  if (shared.length < Math.min(MIN_SHARED_WORDS, originalA.length, b.length)) return 0;
  // Repérage de l'unique candidat « grammage différent » : partager un mot fort de l'import suffit.
  const sharesStrongWord = ignoreGrammage
    && shared.some((word) => !/\d/.test(word) && (vocabulary.get(word) ?? 0) <= RARE_WORD_MAX_LABELS);
  if (!sharesStrongWord && shared.length / Math.min(a.length, b.length) < MIN_SIMILARITY) return 0;

  const brands = new Set([...getBrandWords(aName), ...getBrandWords(bName)]);
  return shared.length + shared.filter((word) => brands.has(word)).length * BRAND_BONUS;
};

export interface SimilarityOptions {
  // Repli réservé aux noms proches de l'import : si le calcul strict échoue, le calcul
  // limité au vocabulaire de l'import (buildImportVocabulary) est tenté. Ne retire jamais
  // une proposition du calcul strict.
  importVocabulary?: ImportVocabulary;
  // Ne tient pas compte d'un grammage différent (sert à repérer l'unique candidat « grammage différent »).
  ignoreGrammage?: boolean;
}

export const getNameSimilarity = (
  aName: string,
  bName: string,
  options: SimilarityOptions = {},
): number => {
  const ignoreGrammage = options.ignoreGrammage === true;
  const strict = strictSimilarity(aName, bName, ignoreGrammage);
  if (strict > 0 || !options.importVocabulary) return strict;
  return relaxedSimilarity(aName, bName, ignoreGrammage, options.importVocabulary);
};

export const parseAliases = (searchName: string | undefined): string[] =>
  String(searchName || '')
    .split('||')
    .map((alias) => alias.trim())
    .filter(Boolean);

export const getAliasKeys = (searchName: string | undefined): Set<string> =>
  new Set(parseAliases(searchName).map(cleanImportName).filter(Boolean));

export const hasAlias = (searchName: string | undefined, alias: string): boolean =>
  getAliasKeys(searchName).has(cleanImportName(alias));

export const addAlias = (searchName: string | undefined, alias: string): string => {
  const trimmed = alias.trim();
  if (!trimmed || hasAlias(searchName, trimmed)) return String(searchName || '');
  return [...parseAliases(searchName), trimmed].join(ALIAS_SEPARATOR);
};

export const removeAlias = (searchName: string | undefined, alias: string): string => {
  const key = cleanImportName(alias);
  return parseAliases(searchName)
    .filter((existing) => cleanImportName(existing) !== key)
    .join(ALIAS_SEPARATOR);
};

const toKg = (amount: string, unit: string): number => {
  const value = parseFloat(amount.replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round((unit === 'kg' ? value : value / 1000) * 10000) / 10000;
};

// Poids en kg lus dans un libellé (« seau 2.75 Kg », « pièce 150 G » → 0,15).
// Fourchette (« 250/350g », « 400/500g ») : jamais lue comme une seule borne. Le seul poids retenu est
// celui annoncé après « pièce » (« env. 250/350g pièce 275 g » → 0,275) ; sans lui, aucun poids n'est lu.
export const readWeightsInKg = (value: string | undefined): number[] => {
  const text = stripAccents(String(value || ''));
  if (/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?\s*(?:kg|gr|g)(?![a-z0-9])/.test(text)) {
    const announced = new Set<number>();
    for (const match of text.matchAll(/pieces?\s+(?:de\s+)?(\d+(?:[.,]\d+)?)\s*(kg|gr|g)(?![a-z0-9])/g)) {
      const kg = toKg(match[1], match[2]);
      if (kg > 0) announced.add(kg);
    }
    return announced.size === 1 ? Array.from(announced) : [];
  }
  const weights: number[] = [];
  for (const match of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|gr|g)(?![a-z0-9])/g)) {
    const kg = toKg(match[1], match[2]);
    if (kg > 0) weights.push(kg);
  }
  return weights;
};

// Volumes en litres lus dans un libellé (« bouteille 70 cl » → 0,7, « bidon 1 L » → 1).
export const readVolumesInLiters = (value: string | undefined): number[] => {
  const text = stripAccents(String(value || ''));
  const volumes: number[] = [];
  for (const match of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)(?![a-z0-9])/g)) {
    const amount = parseFloat(match[1].replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const factor = match[2] === 'l' ? 1 : match[2] === 'cl' ? 0.01 : 0.001;
    volumes.push(Math.round(amount * factor * 10000) / 10000);
  }
  return volumes;
};

// Unité comparable : minuscules, sans accents ni article (« au Kg » et « Kg » sont la même unité,
// « à l'unité » et « à l unité » aussi). Deux unités sont « les mêmes » si ce texte est identique.
export const normalizeUnitName = (value: string | undefined): string => stripAccents(String(value || ''))
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .replace(/^(?:au|a la|a l|par|a)\s+/, '')
  .trim();

export type UnitKind = 'mass' | 'volume' | 'count';

// Nature d'une unité : poids, volume, ou compte (pièce, bouteille, carton, bac…).
export const getUnitKind = (normalizedUnit: string): UnitKind => {
  if (/^(?:kg|kilo|kilos|kilogramme|kilogrammes|g|gr|gramme|grammes)$/.test(normalizedUnit)) return 'mass';
  if (/^(?:l|litre|litres|cl|ml)$/.test(normalizedUnit)) return 'volume';
  return 'count';
};
