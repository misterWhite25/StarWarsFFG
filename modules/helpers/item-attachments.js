import { SYSTEM_ID } from "../system-id.mjs";
import {duplicateSuperiorKit} from './superior-kit.mjs';
import ItemHelpers from './item-helpers.js';

export async function applyItemAttachment(target, source, {applyOptionalMods = true, installation} = {}) {
  if (!source) return;
  let attachment = foundry.utils.duplicate(source);
  const {type, system} = attachment;
  if (!['itemattachment', 'itemmodifier'].includes(type)) return;
  const compatible = target.type === system.type || system.type === 'all' || target.type === 'itemattachment'
    || (target.type === 'shipweapon' && system.type === 'weapon');
  if (!compatible) return;

  if (type === 'itemattachment' && duplicateSuperiorKit(target, attachment)) {
    return {reason: 'SWFFG.KitWorkshop.AlreadySuperior'};
  }
  const remaining = target.system.hardpoints?.current;
  if (type === 'itemattachment' && !(remaining - system.hardpoints.value >= 0)) {
    return {reason: 'SWFFG.UI.Item.NotEnoughHardpoints', remaining};
  }

  attachment.id = installation?.id ?? foundry.utils.randomID();
  const items = foundry.utils.duplicate(target.system[type] ?? []);
  let ranked = false;
  if (type === 'itemmodifier') {
    if (Number.parseInt(system.rank, 10) === 0) system.rank = 1;
    const sourceId = attachment.flags?.[SYSTEM_ID]?.ffgimportid;
    const match = items.find(item => item?.name === attachment.name
      || (sourceId && item?.flags?.[SYSTEM_ID]?.ffgimportid === sourceId));
    if (match && target.type !== 'itemattachment') {
      ranked = true;
      match.system.rank = String(Number.parseInt(match.system.rank, 10) + Number.parseInt(system.rank, 10));
    }
  } else {
    for (const modifier of system.itemmodifier ?? []) modifier.system.active = applyOptionalMods;
    attachment = await ItemHelpers.uniqueAttrs(attachment);
  }

  if (!ranked) items.push(attachment);
  await target.update({['system.' + type]: items});
  if (ranked) await ItemHelpers.syncAEStatus(target, target.effects);
  else await transferItemEffects(target, attachment, installation?.effectIds);
}

export async function transferItemEffects(target, source, effectIds) {
  const equipment = ['armour', 'weapon', 'shipweapon'].includes(target.type);
  const transferable = (source.type === 'itemattachment' && equipment)
    || (source.type === 'itemmodifier' && (equipment || target.type === 'itemattachment'))
    || (target.type === 'species' && ['ability', 'talent'].includes(source.type))
    || (target.type === 'specialization' && source.type === 'talent');
  if (!transferable) return;

  const effects = Array.from(source.effects ?? [], effect => {
    // Foundry imports the underlying source when given an effect document.
    if (!effect._source) return effect;
    return {...effect.toObject(), name: effect.name};
  });
  const created = await target.createEmbeddedDocuments('ActiveEffect', effects);
  if (effectIds) effectIds.push(...created.map(effect => effect.id));
  await ItemHelpers.syncAEStatus(target, created);
  if (target.actor && target.system.equippable) await target._syncEquippedEffects();
}
