// =============================================================
// utils/ratioReadiness.ts
// Règle « Prêt » d'un produit pour un mois (liaison avec l'import validée).
// Fonction pure : aucune lecture d'état, aucune écriture.
//
// Prêt = l'utilisateur a validé la liaison, ou elle est sûre :
// - « ok » dont l'alias n'a pas été créé automatiquement (alias existant, ou choisi par un geste
//   « C'est celui-ci » / « Autre »), ou dont le nom est strictement identique au nom attendu ;
// - « pas vendu » coché par l'utilisateur (manual).
// À vérifier : « auto » (renommage), « pas vendu » posé par le système, « ok » obtenu par un alias
// créé automatiquement, et tout produit dont la conversion d'unités (diviseur) a été posée
// automatiquement sans validation.
// Les anciennes données sans origine enregistrée sont considérées confirmées, sauf si un autre
// mois porte la trace d'une liaison automatique avec le même alias.
// =============================================================

import type { RatioOrigins } from '../types';
import { cleanImportName } from './ratioImportNames';

export interface RatioLinkReadinessProduct {
  name?: string;
  ratioImportLinks?: Record<string, { status: string; alias?: string; manual?: boolean } | undefined>;
  ratioOrigins?: RatioOrigins;
}

const aliasKeyOf = (alias: string | undefined): string => cleanImportName(alias ?? '');

export const isRatioAliasAutomatic = (product: RatioLinkReadinessProduct, alias: string | undefined): boolean => {
  const key = aliasKeyOf(alias);
  if (!key) return false;
  const origin = product.ratioOrigins?.aliases?.[key];
  if (origin) return origin === 'auto';
  return Object.values(product.ratioImportLinks ?? {}).some((link) => (
    link?.status === 'auto' && aliasKeyOf(link.alias) === key
  ));
};

export const isRatioLinkReady = (product: RatioLinkReadinessProduct, month: string): boolean => {
  const link = product.ratioImportLinks?.[month];
  if (!link) return false;
  if (link.status === 'noMovement') return link.manual === true;
  if (link.status !== 'ok') return false;
  if (product.ratioOrigins?.divisor === 'auto') return false;
  const key = aliasKeyOf(link.alias);
  if (key && key === cleanImportName(product.name ?? '')) return true;
  return !isRatioAliasAutomatic(product, link.alias);
};
