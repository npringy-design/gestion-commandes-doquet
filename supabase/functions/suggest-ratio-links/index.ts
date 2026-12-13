// Edge Function suggest-ratio-links (TEST) : aide IA au rapprochement. Pour chaque produit « à revoir »
// de la trame, cherche son libellé dans l'inventaire (jamais l'inverse), dans Calcul vente ratio.
//
// - JWT vérifié auprès de Supabase Auth ; 401 sans session valide.
// - 403 pour tout utilisateur différent de AI_TEST_USER_ID (secret).
// - Clé Anthropic dans le secret ANTHROPIC_API_KEY, jamais côté front.
// - Reçoit uniquement des produits à revoir (référence locale, noms, conditionnement)
//   et des libellés d'inventaire : ni site, ni identifiant interne.
// - Ne modifie aucune donnée : les suggestions sont appliquées par le front, au clic.

import {
  FAILURE_MESSAGES,
  SUGGESTIONS_TOOL,
  SYSTEM_PROMPT,
  buildUserPrompt,
  classifyAnthropicFailure,
  parseRequest,
  sanitizeSuggestions,
  type FailureCode,
} from './validate.ts';

const MODEL = 'claude-sonnet-5-5';
const ANTHROPIC_TIMEOUT_MS = 40_000;
const MAX_OUTPUT_TOKENS = 4000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, payload: unknown): Response => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

const failure = (status: number, code: FailureCode): Response => json(status, {
  error: { code, message: FAILURE_MESSAGES[code] },
});

const getUserId = async (request: Request): Promise<string | null> => {
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.toLowerCase().startsWith('bearer ')) return null;
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return null;

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: anonKey },
  });
  if (!response.ok) return null;
  const user = await response.json() as { id?: unknown };
  return typeof user.id === 'string' ? user.id : null;
};

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json(405, { error: { code: 'method', message: 'Méthode non autorisée.' } });

  const userId = await getUserId(request);
  if (!userId) return json(401, { error: { code: 'unauthenticated', message: 'Session invalide.' } });

  const allowedUserId = Deno.env.get('AI_TEST_USER_ID');
  if (!allowedUserId || userId !== allowedUserId.trim()) {
    return json(403, { error: { code: 'forbidden', message: 'Fonction réservée au compte de test.' } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: { code: 'bad_request', message: 'Requête invalide.' } });
  }

  // Sonde de visibilité du bouton côté interface : aucune donnée, aucun appel Anthropic.
  if (body && typeof body === 'object' && (body as { action?: unknown }).action === 'whoami') {
    return json(200, { allowed: true });
  }

  const parsed = parseRequest(body);
  if (!parsed.ok) return json(400, { error: { code: 'bad_request', message: parsed.message } });

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return failure(502, 'upstream');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANTHROPIC_TIMEOUT_MS);
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: SYSTEM_PROMPT,
        tools: [SUGGESTIONS_TOOL],
        tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: buildUserPrompt(parsed.value) }],
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      // Corps de l'erreur tronqué à 500 caractères pour le diagnostic : jamais la clé ni les en-têtes.
      console.error('anthropic_error', response.status, text.slice(0, 500));
      const code = classifyAnthropicFailure(response.status, text);
      return failure(code === 'credits' ? 402 : code === 'rate_limit' ? 429 : 502, code);
    }

    const result = await response.json() as {
      content?: Array<{ type?: string; input?: { suggestions?: unknown } }>;
    };
    const toolUse = result.content?.find((block) => block.type === 'tool_use');
    if (!toolUse?.input) return failure(502, 'invalid_response');

    return json(200, { suggestions: sanitizeSuggestions(toolUse.input.suggestions, parsed.value) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return failure(504, 'timeout');
    console.error('suggest_ratio_links_failed');
    return failure(502, 'upstream');
  } finally {
    clearTimeout(timer);
  }
});
