// =============================================================
// Réglages d'import inventaire, partagés entre appareils, PAR SITE (app_state a déjà site_id).
//
// Stockage : UNE ligne app_state par élément, jamais un blob JSON global réécrit en
// entier (cause de la perte de données de juin) :
//   inventoryColumn:<rôle>          -> { role, header }       colonne confirmée pour ce rôle
//   ratioIgnoredLabel:<clé libellé> -> { key, label }         libellé ignoré (tous les mois)
//                                   -> { deleted:true, key }  libellé réactivé (marqueur)
// Deux appareils qui modifient des éléments différents ne s'écrasent donc jamais.
// =============================================================

import {
  INVENTORY_COLUMN_ROLES,
  type InventoryColumnChoices,
  type InventoryColumnRole,
} from '../utils/inventoryColumns';

export const INVENTORY_COLUMN_KEY_PREFIX = 'inventoryColumn:';
export const IGNORED_LABEL_KEY_PREFIX = 'ratioIgnoredLabel:';

export type IgnoredImportLabel = { key: string; label: string };

export type InventorySettings = {
  columns: InventoryColumnChoices;
  ignoredLabels: IgnoredImportLabel[];
};

export const EMPTY_INVENTORY_SETTINGS: InventorySettings = { columns: {}, ignoredLabels: [] };

export const getInventoryColumnStateKey = (role: InventoryColumnRole): string =>
  `${INVENTORY_COLUMN_KEY_PREFIX}${role}`;

export const getIgnoredLabelStateKey = (labelKey: string): string =>
  `${IGNORED_LABEL_KEY_PREFIX}${encodeURIComponent(labelKey)}`;

const isRole = (value: string): value is InventoryColumnRole =>
  (INVENTORY_COLUMN_ROLES as string[]).includes(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const isInventorySettingsStateKey = (key: string): boolean =>
  key.startsWith(INVENTORY_COLUMN_KEY_PREFIX) || key.startsWith(IGNORED_LABEL_KEY_PREFIX);

// Valeur de chaque ligne à écrire pour un état donné (lignes présentes uniquement).
export const buildInventorySettingsRows = (
  settings: InventorySettings,
): Map<string, unknown> => {
  const rows = new Map<string, unknown>();
  INVENTORY_COLUMN_ROLES.forEach((role) => {
    const header = settings.columns[role];
    if (header) rows.set(getInventoryColumnStateKey(role), { role, header });
  });
  settings.ignoredLabels.forEach(({ key, label }) => {
    rows.set(getIgnoredLabelStateKey(key), { key, label });
  });
  return rows;
};

export const createIgnoredLabelTombstone = (key: string) => ({ deleted: true, key });

// Reconstruit les réglages depuis les lignes app_state ; undefined si aucune ligne concernée.
export const reconstructInventorySettings = (
  values: Record<string, unknown>,
): InventorySettings | undefined => {
  const columns: InventoryColumnChoices = {};
  const ignored = new Map<string, IgnoredImportLabel>();
  let found = false;

  Object.entries(values).forEach(([stateKey, value]) => {
    if (stateKey.startsWith(INVENTORY_COLUMN_KEY_PREFIX)) {
      found = true;
      const role = stateKey.slice(INVENTORY_COLUMN_KEY_PREFIX.length);
      if (isRole(role) && isObject(value) && typeof value.header === 'string' && value.header) {
        columns[role] = value.header;
      }
      return;
    }
    if (stateKey.startsWith(IGNORED_LABEL_KEY_PREFIX)) {
      found = true;
      if (!isObject(value) || value.deleted === true) return;
      if (typeof value.key === 'string' && value.key && typeof value.label === 'string') {
        ignored.set(value.key, { key: value.key, label: value.label });
      }
    }
  });

  if (!found) return undefined;
  return {
    columns,
    ignoredLabels: Array.from(ignored.values()).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
  };
};

// Une reprise cloud ne doit pas effacer un réglage écrit ici et pas encore connu du cloud.
export const keepLocallyNewerInventorySettings = (
  cloud: InventorySettings,
  local: InventorySettings,
  snapshotValues: Record<string, unknown>,
  localTsByKey: Record<string, string>,
): InventorySettings => {
  const isLocalOnly = (stateKey: string): boolean =>
    Boolean(localTsByKey[stateKey]) && !Object.prototype.hasOwnProperty.call(snapshotValues, stateKey);

  const columns = { ...cloud.columns };
  INVENTORY_COLUMN_ROLES.forEach((role) => {
    const header = local.columns[role];
    if (header && isLocalOnly(getInventoryColumnStateKey(role))) columns[role] = header;
  });

  const ignored = new Map(cloud.ignoredLabels.map((item) => [item.key, item]));
  local.ignoredLabels.forEach((item) => {
    if (!ignored.has(item.key) && isLocalOnly(getIgnoredLabelStateKey(item.key))) ignored.set(item.key, item);
  });

  return {
    columns,
    ignoredLabels: Array.from(ignored.values()).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
  };
};
