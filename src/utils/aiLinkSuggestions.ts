// =============================================================
// utils/aiLinkSuggestions.ts
// Aide IA au rapprochement (test réservé à un compte) : pour chaque produit « à revoir », cherche
// son libellé parmi ceux de l'inventaire (jamais l'inverse). Prépare les lots envoyés à
// l'Edge Function suggest-ratio-links et lit ses réponses. Aucune liaison n'est
// faite ici : l'application d'une suggestion passe par le clic de l'utilisateur et
// par le même chemin que « C'est celui-ci » (ajout du libellé à searchName).
// =============================================================

import { supabase } from '../lib/supabaseClient';

export const AI_SUGGEST_FUNCTION = 'suggest-ratio-links';
export const AI_BATCH_SIZE = 25;
export const AI_MAX_LABELS = 600;
const AI_CALL_TIMEOUT_MS = 55_000;

export interface AiProductInput {
  ref: string;
  name: string;
  expectedName: string;
  packaging: string;
}

// Le serveur ne renvoie que les correspondances certaines (confiance haute).
export interface AiSuggestion {
  productRef: string;
  label: string;
}

export class AiSuggestionError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// Porte d'entrée côté interface : l'identifiant n'est pas un secret (le serveur reste
// l'autorité et répond 403 aux autres comptes). Non défini = fonctionnalité éteinte.
export const isAiTestUser = (userId: string | undefined): boolean => {
  const allowed = (import.meta.env.VITE_AI_TEST_USER_ID as string | undefined)?.trim();
  return Boolean(allowed && userId && allowed === userId);
};

export const splitIntoBatches = <T,>(items: T[], size: number = AI_BATCH_SIZE): T[][] => {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) batches.push(items.slice(index, index + size));
  return batches;
};

// Références locales (P1, P2…) : aucun identifiant interne ne quitte l'application.
export const buildAiProducts = (
  products: Array<{ id: string; name: string; expectedName: string; packagingUnit?: string; packaging?: number }>,
): { aiProducts: AiProductInput[]; idByRef: Map<string, string> } => {
  const idByRef = new Map<string, string>();
  const aiProducts = products.map((product, index) => {
    const ref = `P${index + 1}`;
    idByRef.set(ref, product.id);
    const packaging = product.packagingUnit?.trim()
      || (Number(product.packaging) > 1 ? `conditionnement x ${product.packaging}` : '');
    return { ref, name: product.name, expectedName: product.expectedName, packaging };
  });
  return { aiProducts, idByRef };
};

const readFailureMessage = async (error: unknown): Promise<AiSuggestionError> => {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const payload = await context.clone().json() as { error?: { code?: string; message?: string } };
      if (payload.error?.message) {
        return new AiSuggestionError(payload.error.code ?? 'upstream', payload.error.message);
      }
    } catch {
      // Corps illisible : message générique ci-dessous.
    }
    if (context.status === 403) return new AiSuggestionError('forbidden', 'Fonction réservée au compte de test.');
  }
  return new AiSuggestionError(
    'network',
    "Impossible de joindre le service d'IA. La liaison manuelle reste disponible.",
  );
};

const invokeWithTimeout = async (body: unknown) => {
  if (!supabase) throw new AiSuggestionError('network', 'Supabase n\'est pas configuré.');
  const client = supabase;
  const call = client.functions.invoke(AI_SUGGEST_FUNCTION, { body });
  const timeout = new Promise<never>((_, reject) => {
    window.setTimeout(
      () => reject(new AiSuggestionError('timeout', "Le service d'IA n'a pas répondu à temps. La liaison manuelle reste disponible.")),
      AI_CALL_TIMEOUT_MS,
    );
  });
  return Promise.race([call, timeout]);
};

// Sonde sans appel Anthropic : vrai seulement pour le compte autorisé côté serveur.
export const checkAiSuggestionsAllowed = async (): Promise<boolean> => {
  try {
    const { data, error } = await invokeWithTimeout({ action: 'whoami' });
    return !error && (data as { allowed?: boolean } | null)?.allowed === true;
  } catch {
    return false;
  }
};

export const requestAiSuggestions = async (
  products: AiProductInput[],
  labels: string[],
): Promise<AiSuggestion[]> => {
  if (labels.length > AI_MAX_LABELS) {
    throw new AiSuggestionError(
      'too_many_labels',
      `L'inventaire contient trop de libellés pour l'IA (${labels.length}, maximum ${AI_MAX_LABELS}). La liaison manuelle reste disponible.`,
    );
  }
  const all: AiSuggestion[] = [];
  // Lots de 25 produits maximum, chacun avec la liste complète des libellés, l'un après l'autre.
  for (const batch of splitIntoBatches(products)) {
    const { data, error } = await invokeWithTimeout({ products: batch, labels });
    if (error) throw await readFailureMessage(error);
    const suggestions = (data as { suggestions?: AiSuggestion[] } | null)?.suggestions;
    if (!Array.isArray(suggestions)) {
      throw new AiSuggestionError('invalid_response', "La réponse de l'IA n'a pas pu être lue. La liaison manuelle reste disponible.");
    }
    all.push(...suggestions);
  }
  return all;
};
