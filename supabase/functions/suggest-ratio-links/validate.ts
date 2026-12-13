// Logique pure de la fonction suggest-ratio-links (sans API Deno) : validation de la
// requête, construction du prompt, nettoyage de la réponse du modèle et classement
// des erreurs. Testée par scripts/test-ai-ratio-suggestions.mjs.

export const MAX_LABELS = 100;
export const MAX_PRODUCTS = 300;
const MAX_TEXT_LENGTH = 200;

export interface ProductInput {
  ref: string;
  name: string;
  packaging: string;
}

export interface SuggestRequest {
  labels: string[];
  products: ProductInput[];
}

export type Confidence = 'high' | 'medium' | 'low';

export interface Suggestion {
  label: string;
  productRef: string;
  confidence: Confidence;
  divisor: number | null;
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
    return { ok: false, message: 'Requête invalide : libellés et produits attendus.' };
  }

  const cleanLabels = Array.from(new Set(labels.map(cleanText).filter(Boolean)));
  if (cleanLabels.length === 0) return { ok: false, message: 'Aucun libellé à traiter.' };
  if (cleanLabels.length > MAX_LABELS) {
    return { ok: false, message: `Trop de libellés (${MAX_LABELS} maximum par appel).` };
  }

  const seenRefs = new Set<string>();
  const cleanProducts: ProductInput[] = [];
  for (const item of products) {
    if (!item || typeof item !== 'object') continue;
    const { ref, name, packaging } = item as Record<string, unknown>;
    const cleanRef = cleanText(ref);
    const cleanName = cleanText(name);
    if (!cleanRef || !cleanName || seenRefs.has(cleanRef)) continue;
    seenRefs.add(cleanRef);
    cleanProducts.push({ ref: cleanRef, name: cleanName, packaging: cleanText(packaging) });
  }
  if (cleanProducts.length === 0) return { ok: false, message: 'Aucun produit de trame à comparer.' };
  if (cleanProducts.length > MAX_PRODUCTS) {
    return { ok: false, message: `Trop de produits (${MAX_PRODUCTS} maximum).` };
  }

  return { ok: true, value: { labels: cleanLabels, products: cleanProducts } };
};

export const SYSTEM_PROMPT = [
  "Tu aides un restaurateur français à relier des libellés d'un export d'inventaire à des produits de sa trame de commande.",
  "Pour chaque libellé, propose AU PLUS un produit de la liste, ou aucun si tu n'es pas raisonnablement sûr.",
  'Règles :',
  "- Ne propose jamais un produit dont la contenance ou le grammage diffère clairement (25 cl ≠ 100 cl, 1 kg ≠ 500 g).",
  '- Ignore les mots d\'emballage (bouteille, bte, pet, vp, carton, colis, sachet…), les marques entre parenthèses et les codes.',
  '- confidence : "high" si le même produit sans doute possible, "medium" si probable, "low" si incertain.',
  '- divisor : poids en kilogrammes d\'UNE unité (ex : 150 g → 0.15), uniquement si le nom ou le conditionnement du produit l\'indique clairement ; sinon null.',
  '- N\'invente aucun libellé ni aucune référence : utilise exactement ceux fournis.',
  "Réponds uniquement en appelant l'outil submit_suggestions.",
].join('\n');

export const buildUserPrompt = ({ labels, products }: SuggestRequest): string => [
  'Libellés de l\'inventaire à relier :',
  ...labels.map((label, index) => `L${index + 1}. ${label}`),
  '',
  'Produits de la trame (référence | nom | conditionnement d\'achat) :',
  ...products.map((product) => `${product.ref} | ${product.name} | ${product.packaging || '—'}`),
].join('\n');

export const SUGGESTIONS_TOOL = {
  name: 'submit_suggestions',
  description: 'Renvoie les rapprochements proposés entre libellés d\'inventaire et produits.',
  input_schema: {
    type: 'object',
    properties: {
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Libellé exact fourni, sans le préfixe Ln.' },
            product_ref: { type: 'string', description: 'Référence exacte du produit proposé.' },
            confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
            divisor: { type: ['number', 'null'], description: 'Poids en kg d\'une unité, sinon null.' },
          },
          required: ['label', 'product_ref', 'confidence'],
        },
      },
    },
    required: ['suggestions'],
  },
} as const;

const CONFIDENCES: ReadonlySet<string> = new Set(['high', 'medium', 'low']);

// Garde uniquement les propositions cohérentes avec la requête : libellé et produit
// connus, une seule proposition par libellé, diviseur plausible.
export const sanitizeSuggestions = (raw: unknown, request: SuggestRequest): Suggestion[] => {
  if (!Array.isArray(raw)) return [];
  const labels = new Set(request.labels);
  const refs = new Set(request.products.map((product) => product.ref));
  const seen = new Set<string>();
  const result: Suggestion[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { label, product_ref: productRef, confidence, divisor } = item as Record<string, unknown>;
    if (typeof label !== 'string' || typeof productRef !== 'string') continue;
    if (!labels.has(label) || !refs.has(productRef) || seen.has(label)) continue;
    if (typeof confidence !== 'string' || !CONFIDENCES.has(confidence)) continue;
    const numericDivisor = typeof divisor === 'number' && Number.isFinite(divisor) && divisor > 0 && divisor <= 50
      ? divisor
      : null;
    seen.add(label);
    result.push({ label, productRef, confidence: confidence as Confidence, divisor: numericDivisor });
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
