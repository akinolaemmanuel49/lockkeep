import type { IconName } from "@lockkeep/ui";
import {
  ITEM_TYPE_META,
  displayHost,
  emptyFields,
  generatePassword,
  metadataFor,
  normalizeUrl,
  passwordStrength,
  typeLabel,
  type Strength,
} from "@lockkeep/core";
import type { VaultItemType } from "@lockkeep/core";

export const ITEM_TYPES: Array<{
  type: VaultItemType;
  label: string;
  icon: IconName;
}> = ITEM_TYPE_META.map((t) => ({
  type: t.type,
  label: t.label,
  icon: t.iconName,
}));

export function typeIcon(type: VaultItemType): IconName {
  return ITEM_TYPES.find((t) => t.type === type)?.icon ?? "key";
}

export {
  displayHost,
  emptyFields,
  generatePassword,
  metadataFor,
  normalizeUrl,
  passwordStrength,
  typeLabel,
  type Strength,
};
