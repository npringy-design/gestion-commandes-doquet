// =============================================================
// Colonnes de l'import inventaire confirmées par l'utilisateur, partagées entre appareils,
// PAR SITE (app_state a déjà site_id).
//
// Stockage : UNE ligne app_state par rôle de colonne, jamais un blob JSON global réécrit
// en entier (cause de la perte de données de juin) :
//   inventoryColumn:<rôle> -> { role, header }
//   inventoryImportedAt:<mois> -> { month, at }  (date ISO UTC de l'import réussi, même portée que
//                                  inventoryPeriod : par site et par mois, partagée par les fournisseurs)
// =============================================================

import {
  INVENTORY_COLUMN_ROLES,
  type InventoryColumnChoices,
  type InventoryColumnRole,
} from '../utils/inventoryColumns';

export const INVENTORY_COLUMN_KEY_PREFIX = 'inventoryColumn:';

export const INVENTORY_IMPORTED_AT_KEY_PREFIX = 'inventoryImportedAt:';

export type InventorySettings = {
  columns: InventoryColumnChoices;
  importedAt: Record<string, string>;
};

export const EMPTY_INVENTORY_SETTINGS: InventorySettings = { columns: {}, importedAt: {} };

export const getInventoryImportedAtStateKey = (month: string): string =>
  `${INVENTORY_IMPORTED_AT_KEY_PREFIX}${month}`;

export const getInventoryColumnStateKey = (role: InventoryColumnRole): string =>
  `${INVENTORY_COLUMN_KEY_PREFIX}${role}`;

const isRole = (value: string): value is InventoryColumnRole =>
  (INVENTORY_COLUMN_ROLES as string[]).includes(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Valeur de chaque ligne à écrire pour un état donné.
export const buildInventorySettingsRows = (settings: InventorySettings): Map<string, unknown> => {
  const rows = new Map<string, unknown>();
  INVENTORY_COLUMN_ROLES.forEach((role) => {
    const header = settings.columns[role];
    if (header) rows.set(getInventoryColumnStateKey(role), { role, header });
  });
  Object.entries(settings.importedAt).forEach(([month, at]) => {
    if (at) rows.set(getInventoryImportedAtStateKey(month), { month, at });
  });
  return rows;
};

// Reconstruit les réglages depuis les lignes app_state ; undefined si aucune ligne concernée.
export const reconstructInventorySettings = (
  values: Record<string, unknown>,
): InventorySettings | undefined => {
  const columns: InventoryColumnChoices = {};
  const importedAt: Record<string, string> = {};
  let found = false;

  Object.entries(values).forEach(([stateKey, value]) => {
    if (stateKey.startsWith(INVENTORY_IMPORTED_AT_KEY_PREFIX)) {
      found = true;
      const month = stateKey.slice(INVENTORY_IMPORTED_AT_KEY_PREFIX.length);
      if (month && isObject(value) && typeof value.at === 'string' && Number.isFinite(Date.parse(value.at))) {
        importedAt[month] = value.at;
      }
      return;
    }
    if (!stateKey.startsWith(INVENTORY_COLUMN_KEY_PREFIX)) return;
    found = true;
    const role = stateKey.slice(INVENTORY_COLUMN_KEY_PREFIX.length);
    if (isRole(role) && isObject(value) && typeof value.header === 'string' && value.header) {
      columns[role] = value.header;
    }
  });

  return found ? { columns, importedAt } : undefined;
};

// Une reprise cloud ne doit pas effacer un choix écrit ici et pas encore connu du cloud.
export const keepLocallyNewerInventorySettings = (
  cloud: InventorySettings,
  local: InventorySettings,
  snapshotValues: Record<string, unknown>,
  localTsByKey: Record<string, string>,
): InventorySettings => {
  const columns = { ...cloud.columns };
  INVENTORY_COLUMN_ROLES.forEach((role) => {
    const header = local.columns[role];
    const stateKey = getInventoryColumnStateKey(role);
    if (header && localTsByKey[stateKey] && !Object.prototype.hasOwnProperty.call(snapshotValues, stateKey)) {
      columns[role] = header;
    }
  });
  const importedAt = { ...cloud.importedAt };
  Object.entries(local.importedAt).forEach(([month, at]) => {
    const stateKey = getInventoryImportedAtStateKey(month);
    if (at && localTsByKey[stateKey] && !Object.prototype.hasOwnProperty.call(snapshotValues, stateKey)) {
      importedAt[month] = at;
    }
  });
  return { columns, importedAt };
};
