import { SYSTEM_ID } from "../system-id.mjs";
import {advancementTree, affordable, debitXp, serializeXp, treeCost} from './advancement.js';
import ItemHelpers from './item-helpers.js';

export function specializationSources(owner) {
  const specializations = [];
  const standaloneTalents = [];
  for (const item of owner.items) {
    if (item.type === 'specialization') specializations.push(item);
    else if (item.type === 'talent') standaloneTalents.push(item);
  }
  return {specializations, standaloneTalents};
}

export function specializationProgress(item, sources = specializationSources(item.actor)) {
  return advancementTree(item, sources.specializations, {standaloneTalents: sources.standaloneTalents});
}

export function specializationPurchase(item, key) {
  const actor = item.actor;
  const talent = item.system.talents?.[key];
  if (!actor?.isOwner || !actor.items.has(item.id) || !talent?.name || item.type !== 'specialization') return;
  const {open, learned} = specializationProgress(item);
  if (!open.has(key) || learned.has(key)) return;
  const cost = treeCost(item, key);
  if (!affordable(actor, cost)) return {reason: 'SWFFG.Actors.Sheets.Purchase.NotEnoughXP'};
  return {name: talent.name, cost};
}

export async function setSpecializationTalent(item, owner, key, learned, {render = true, configure} = {}) {
  const talent = item.system.talents[key];
  const linked = owner.items.find(entry => {
    const source = entry.flags?.[SYSTEM_ID]?.characteristicIncrease;
    return source?.sourceSpecializationId === item.id && source?.sourceTalentKey === key;
  });
  const data = learned && !linked ? await configure?.(talent) : null;
  if (data === false) return false;

  const created = data ? await owner.createEmbeddedDocuments('Item', [data], {render: false}) : [];
  const field = 'system.talents.' + key + '.islearned';
  const previous = talent.islearned;
  try {
    await item.update({[field]: learned}, {render});
    if (item.system.talents[key].islearned !== learned) throw new Error('Unconfirmed talent update on ' + item.uuid);
    await ItemHelpers.syncAEStatus(item, item.effects);
    if (!learned && linked) await linked.delete({render});
  } catch (error) {
    if (created.length) await owner.deleteEmbeddedDocuments('Item', created.map(entry => entry.id));
    if (previous !== learned && item.system.talents[key].islearned === learned) {
      await item.update({[field]: previous});
      await ItemHelpers.syncAEStatus(item, item.effects);
    }
    throw error;
  }
  return true;
}

export function buySpecializationTalent(item, key, {canPurchase, configure}) {
  const owner = item.actor;
  return serializeXp(owner, async () => {
    if (!canPurchase()) return;
    const purchase = specializationPurchase(item, key);
    if (!purchase || purchase.reason) return purchase;
    const {name, cost} = purchase;
    if (!await setSpecializationTalent(item, owner, key, true, {render: false, configure})) return;
    await debitXp(owner, 'specialization ' + item.name + ' talent ' + name, cost,
      () => setSpecializationTalent(item, owner, key, false));
    return purchase;
  });
}
