import {matchesEquipmentEntry as matches} from './equipment-kits.mjs';

// These bilingual kits grant Superior intrinsically, even on older installed copies.
// Derive the missing bonuses without adding removable mods or changing the source.
const profiles = {
  weapon: ['attachment.swc', '8ae12b0ab043c096'],
  armour: ['attachment.sacust', '7eea731693ca63d9'],
};

function superior(mod) {
  return matches(mod, 'quality.superior', 'ee0f7ed2ecae28fb')
    || /^(superior( quality)?|bonne qualité|qualité supérieure)$/i.test(mod?.name?.trim());
}

export function isSuperiorKit(type, kit, sourceUuid) {
  const profile = profiles[type];
  return Boolean(profile && matches(kit, ...profile, sourceUuid));
}

function superiorModifiers(item) {
  const mods = [...(item.system.itemmodifier ?? []),
    ...(item.system.itemattachment ?? []).flatMap(kit => (kit.system?.itemmodifier ?? []).filter(mod => mod.system?.active))];
  return mods.filter(superior);
}

export function duplicateSuperiorKit(target, source, sourceUuid) {
  return isSuperiorKit(target.type, source, sourceUuid)
    && (target.system.itemattachment?.some(kit => isSuperiorKit(target.type, kit)) || superiorModifiers(target).length > 0);
}

export function superiorKitBonus(item) {
  const profile = profiles[item?.type];
  const kits = item?.system?.itemattachment;
  if (!profile || !kits?.length) return;
  const installed = kits.filter(kit => matches(kit, ...profile));
  if (!installed.length) return;
  const existing = superiorModifiers(item);
  const attributes = [...installed, ...existing].flatMap(source => Object.values(source.system?.attributes ?? {}));
  const missing = (type, key) => !attributes.some(attr => attr?.modtype === type && attr.mod === key);
  return {
    showQuality: !existing.length,
    damage: missing('Weapon Stat', 'damage'),
    advantage: missing('Result Modifiers', 'Add Advantage'),
    soak: missing('Armor Stat', 'soak') && missing('Stat', 'Soak'),
    encumbrance: missing('Armor Stat', 'encumbrance'),
  };
}

export function applySuperiorKit(item) {
  const bonus = superiorKitBonus(item);
  if (!bonus) return;
  const data = item.system;
  if (bonus.showQuality) data.adjusteditemmodifier.push({
    name: game.i18n.localize('SWFFG.UI.Dice.WeaponQuality.Superior'), adjusted: true, system: {},
  });
  if (item.type === 'weapon') {
    if (bonus.damage) data.damage.adjusted += 1;
  } else {
    if (bonus.soak) data.soak.adjusted += 1;
    if (bonus.encumbrance) data.encumbrance.adjusted = Math.max(0, data.encumbrance.adjusted - 1);
  }
}
