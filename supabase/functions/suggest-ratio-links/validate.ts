// Logique pure de la fonction suggest-ratio-links (sans API Deno) : validation de la
// requête, construction du prompt, nettoyage de la réponse du modèle et classement
// des erreurs. Testée par scripts/test-ai-ratio-suggestions.mjs.
//
// Sens de la recherche : on part de chaque produit de la trame « à revoir » et on cherche
// son libellé parmi ceux de l'inventaire (jamais l'inverse).

export const MAX_LABELS = 600;
export const MAX_PRODUCTS = 25;
const MAX_TEXT_LENGTH = 200;

export interface ProductInput {
  ref: string;
  name: string;
  expectedName: string;
  packaging: string;
}

export interface SuggestRequest {
  labels: string[];
  products: ProductInput[];
}

export interface Suggestion {
  productRef: string;
  label: string;
}

export type ParsedRequest =
  | { ok: true; value: SuggestRequest }
  | { ok: false; message: string };

const cleanText = (value: unknown): string => (
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH) : ''
);

export const parseRequest = (body: unknown): ParsedRequest => {
  if (!body || typeof body !== 'object') return { ok: false, message: 'Requête invalide.' };
  const { labels, products } = body as { labels?: unknown; products?: unknown };
  if (!Array.isArray(labels) || !Array.isArray(products)) {
    return { ok: false, message: 'Requête invalide : produits et libellés attendus.' };
  }

  const cleanLabels = Array.from(new Set(labels.map(cleanText).filter(Boolean)));
  if (cleanLabels.length === 0) return { ok: false, message: "Aucun libellé d'inventaire à parcourir." };
  if (cleanLabels.length > MAX_LABELS) {
    return { ok: false, message: `Trop de libellés (${MAX_LABELS} maximum par appel).` };
  }

  const seenRefs = new Set<string>();
  const cleanProducts: ProductInput[] = [];
  for (const item of products) {
    if (!item || typeof item !== 'object') continue;
    const { ref, name, expectedName, packaging } = item as Record<string, unknown>;
    const cleanRef = cleanText(ref);
    const cleanName = cleanText(name);
    if (!cleanRef || !cleanName || seenRefs.has(cleanRef)) continue;
    seenRefs.add(cleanRef);
    cleanProducts.push({
      ref: cleanRef,
      name: cleanName,
      expectedName: cleanText(expectedName),
      packaging: cleanText(packaging),
    });
  }
  if (cleanProducts.length === 0) return { ok: false, message: 'Aucun produit à revoir.' };
  if (cleanProducts.length > MAX_PRODUCTS) {
    return { ok: false, message: `Trop de produits (${MAX_PRODUCTS} maximum par appel).` };
  }

  return { ok: true, value: { labels: cleanLabels, products: cleanProducts } };
};

export const SYSTEM_PROMPT = [
  "Tu aides un restaurateur français. Pour chaque produit de sa trame de commande, tu cherches son libellé exact dans la liste des libellés de son export d'inventaire.",
  'Règles :',
  '- Réponds, pour chaque produit, par UN libellé de la liste ou par aucun. Ne propose jamais un libellé absent de la liste.',
  "- Refuse UNIQUEMENT quand une information du libellé CONTREDIT le produit : grammage ou contenance différents (25 cl ≠ 100 cl, 250 g ≠ 500 g), autre variante ou saveur (nature ≠ aromatisé, noisette ≠ cannelle, bio ≠ non bio), autre conditionnement (canette ≠ verre).",
  "- Une information ABSENTE du libellé (pas de grammage, pas de marque, pas de conditionnement) n'est PAS une contradiction : accepte si le reste désigne bien le même produit.",
  "- S'il y a plusieurs libellés possibles sans moyen de les départager, ou si le produit n'est pas clairement le même : aucun libellé.",
  "- Les abréviations bte, vp, vc, pet et le mot bouteille INDIQUENT le conditionnement : bte = canette/boîte, vp/vc = verre, pet = plastique. Elles comptent donc dans la comparaison (bte ≠ vp ≠ pet).",
  "- Ignore uniquement : carton, colis, sachet, les marques entre parenthèses et les codes.",
  "- N'invente rien : utilise exactement les références et les libellés fournis.",
  'Exemples :',
  '- Produit « Beurre doux plaque 250 g », libellé « Beurre doux » : OUI (le grammage est absent du libellé, ce n\'est pas une contradiction).',
  '- Produit « Beurre doux plaque 250 g », libellé « Beurre doux 500g » : NON (grammage contradictoire).',
  '- Produit « Sirop de cannelle 70 cl », libellé « Sirop noisette 70cl » : NON (autre saveur).',
  '- Produit « Coca cola VC bouteille 33 cl », libellé « Coca cola bte 33cl » : NON (canette ≠ verre).',
  "Réponds uniquement en appelant l'outil submit_suggestions, avec une entrée par produit pour lequel tu es certain ; les autres produits n'ont pas d'entrée.",
].join('\n');

export const buildUserPrompt = ({ labels, products }: SuggestRequest): string => [
  "Produits de la trame à retrouver (référence | nom | nom attendu | conditionnement d'achat) :",
  ...products.map((product) => (
    `${product.ref} | ${product.name} | ${product.expectedName || '—'} | ${product.packaging || '—'}`
  )),
  '',
  "Libellés de l'inventaire (un par ligne) :",
  ...labels,
].join('\n');

export const SUGGESTIONS_TOOL = {
  name: 'submit_suggestions',
  description: "Renvoie, pour chaque produit certain, le libellé d'inventaire correspondant.",
  input_schema: {
    type: 'object',
    properties: {
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            product_ref: { type: 'string', description: 'Référence exacte du produit.' },
            label: { type: 'string', description: "Libellé exact de la liste d'inventaire." },
          },
          required: ['product_ref', 'label'],
        },
      },
    },
    required: ['suggestions'],
  },
} as const;

// Ne garde que les propositions cohérentes avec la requête : produit et libellé connus
// à l'identique, une seule proposition par produit. Le modèle ne renvoie que les cas
// certains (confiance haute) ; tout le reste est « aucun libellé trouvé ».
export const sanitizeSuggestions = (raw: unknown, request: SuggestRequest): Suggestion[] => {
  if (!Array.isArray(raw)) return [];
  const labels = new Set(request.labels);
  const refs = new Set(request.products.map((product) => product.ref));
  const seen = new Set<string>();
  const result: Suggestion[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { product_ref: productRef, label } = item as Record<string, unknown>;
    if (typeof label !== 'string' || typeof productRef !== 'string') continue;
    if (!labels.has(label) || !refs.has(productRef) || seen.has(productRef)) continue;
    seen.add(productRef);
    result.push({ productRef, label });
  }
  return result;
};

export type FailureCode = 'credits' | 'rate_limit' | 'timeout' | 'upstream' | 'invalid_response';

export const FAILURE_MESSAGES: Record<FailureCode, string> = {
  credits: "Crédits Anthropic épuisés ou facturation indisponible : les suggestions IA sont suspendues. La liaison manuelle reste disponible.",
  rate_limit: "Le service d'IA est saturé. Réessayez dans une minute. La liaison manuelle reste disponible.",
  timeout: "Le service d'IA n'a pas répondu à temps. Réessayez plus tard. La liaison manuelle reste disponible.",
  upstream: "Le service d'IA a renvoyé une erreur. Réessayez plus tard. La liaison manuelle reste disponible.",
  invalid_response: "La réponse de l'IA n'a pas pu être lue. Réessayez. La liaison manuelle reste disponible.",
};

export const classifyAnthropicFailure = (status: number, bodyText: string): FailureCode => {
  const text = bodyText.toLowerCase();
  if (status === 402 || text.includes('credit balance') || text.includes('billing')) return 'credits';
  if (status === 429 || status === 529) return 'rate_limit';
  return 'upstream';
};
