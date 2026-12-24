import { SYSTEM_ID } from "../system-id.mjs";
// Match the bilingual catalogue entry even after importing or renaming a kit.
export function matchesEquipmentEntry(item, key, id, sourceUuid) {
  const flags = item?.flags;
  return flags?.['swffg-compendium-bilingual']?.key === key
    || flags?.[SYSTEM_ID]?.ffgimportid === 'BILINGUAL:' + key
    || [sourceUuid, item?.sourceUuid, item?._stats?.compendiumSource, item?.uuid].some(uuid =>
      uuid === 'Compendium.swffg-compendium-bilingual-steelers-equipment.en-items.Item.' + id);
}

function isStrippedDown(kit, sourceUuid) {
  return matchesEquipmentEntry(kit, 'attachment.stripdown', '378d8455fdb09af1', sourceUuid);
}

// Called after the ordinary modifiers have been summed, on each preparation.
export function applyStrippedDown(item) {
  const {itemattachment, encumbrance} = item.system;
  if (!itemattachment?.length || !['weapon', 'shipweapon'].includes(item.type)) return;
  const kits = itemattachment.filter(kit => isStrippedDown(kit));
  if (!kits.length || !Number.isFinite(encumbrance?.adjusted)) return;

  // Older copies may already carry the base reduction as a manual modifier.
  const alreadyApplied = kits.some(kit => Object.values(kit.system?.attributes ?? {}).some(attr =>
    attr?.modtype === 'Weapon Stat' && attr.mod === 'encumbrance' && Number(attr.value) === -1));
  encumbrance.adjusted = Math.max(1, encumbrance.adjusted - (alreadyApplied ? 0 : 1));
}

// Update the catalogue's generic manual-effects notice without overwriting custom notes.
export function kitDescription(kit, description = kit?.system?.description ?? '', sourceUuid) {
  if (!isStrippedDown(kit, sourceUuid)) return description;
  const notice = game.i18n.localize('SWFFG.KitWorkshop.StrippedDown');
  const manual = /Effets à appliquer manuellement\.|Apply effects manually\./i;
  if (manual.test(description)) return description.replace(manual, notice);
  return description.includes(notice) ? description : description + '<p>' + notice + '</p>';
}
