import { SYSTEM_ID } from "../system-id.mjs";
import {affordable, debitXp, serializeXp, skillCost} from './advancement.js';
import {xpLogEarn, xpLogSpend} from './actor-helpers.js';
import EffectHelpers from './effects.js';

const notEnoughXp = 'SWFFG.Actors.Sheets.Purchase.NotEnoughXP';

export function itemPurchaseCost(actor, item) {
  switch (item.type) {
    case 'specialization': {
      const career = actor.items.find(entry => entry.type === 'career');
      if (!career) return -1;
      const inCareer = Object.values(career.system.specializations ?? {}).some(entry => entry?.name === item.name);
      const count = actor.items.filter(entry => entry.type === 'specialization').length;
      return (count + 1) * 10 + (inCareer || item.system.universal ? 0 : 10);
    }
    case 'talent': {
      if (game.settings.get(SYSTEM_ID, 'dicetheme') !== 'genesys') return -1;
      const owned = actor.talentList.find(entry => entry.name === item.name);
      return (owned ? Math.min(owned.tier + 1, 5) : item.system.tier) * 5;
    }
    case 'signatureability':
      return Number(item.system.base_cost);
    case 'forcepower':
      return item.system.base_cost;
    default:
      return -1;
  }
}

function rankQuote(actor, type, key, value, cost) {
  const valid = Number.isFinite(value) && Number.isFinite(cost) && cost > 0;
  const affordable = valid && cost <= Number(actor.system.experience.available);
  return {type, key, value, cost, valid: affordable, reason: valid && !affordable ? notEnoughXp : null};
}

export function skillRankQuote(actor, key) {
  const skill = actor.system.skills[key];
  const value = Number(skill?.rank);
  return rankQuote(actor, 'skill', key, value, skillCost(value + 1, skill?.careerskill));
}

export function characteristicRankQuote(actor, key) {
  const value = Number(actor.system.characteristics[key]?.value);
  if (value >= game.settings.get(SYSTEM_ID, 'maxAttribute')) {
    return {valid: false, reason: 'SWFFG.Actors.Sheets.Purchase.Characteristic.Max'};
  }
  return rankQuote(actor, 'characteristic', key, value, (value + 1) * 10);
}

const purchaseName = id => 'purchased-' + id;

export function findRankPurchase(actor, id) {
  if (!id) return;
  return actor.getEmbeddedCollection('ActiveEffect').find(effect => effect.name === purchaseName(id));
}

export function purchaseRank(actor, quote) {
  return serializeXp(actor, async () => {
    const {type, key, value, cost} = quote;
    const skill = type === 'skill';
    const current = skill ? skillRankQuote(actor, key) : characteristicRankQuote(actor, key);
    if (!current.valid) return {reason: current.reason};
    // The confirmation belongs to the quoted rank and cost. Never charge for a different rank.
    if (current.value !== value || current.cost !== cost) return;
    const {available, total} = actor.system.experience;
    const path = skill ? 'system.skills.' + key + '.rank' : 'system.characteristics.' + key + '.value';
    const id = foundry.utils.randomID();
    const change = (key, value) => ({key, ...EffectHelpers.changeType(), value});
    const changes = [change(path, 1), change('system.experience.available', -cost)];
    if (!skill && key === 'Brawn') {
      changes.push(change('system.stats.soak.value', 1), change('system.stats.encumbrance.max', 1));
    }
    const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{name: purchaseName(id), changes}]);
    if (!effect) return;
    try {
      const description = (skill ? 'skill rank ' + key : 'characteristic ' + key + ' level') + ' ' + value + ' --> ' + (value + 1);
      await xpLogSpend(actor, description, cost, Number(available) - cost, total, id);
    } catch (error) {
      await actor.deleteEmbeddedDocuments('ActiveEffect', [effect.id]);
      throw error;
    }
    return {id};
  });
}

export function refundRankPurchase(actor, id) {
  return serializeXp(actor, async () => {
    const effect = findRankPurchase(actor, id);
    if (!effect) return;
    const entries = actor.getFlag(SYSTEM_ID, 'xpLog') ?? [];
    const purchase = entries.find(entry => entry.id === id);
    const removed = await actor.deleteEmbeddedDocuments('ActiveEffect', [effect.id]);
    if (!removed?.length) return;
    const {available, total} = actor.system.experience;
    const refund = {
      action: 'refunded',
      xp: {cost: purchase?.xp.cost ?? 0, available, total},
      date: new Date().toISOString().slice(0, 10),
      description: purchase?.description ?? 'unknown',
    };
    await actor.setFlag(SYSTEM_ID, 'xpLog', [refund, ...entries.map(entry =>
      entry.id === id ? {...entry, id: undefined} : entry)]);
  });
}

export function purchaseActorItem(actor, item, cost, {description, checkForceRating = false, create}) {
  return serializeXp(actor, async () => {
    if (!affordable(actor, cost)) return {reason: notEnoughXp};
    if (checkForceRating && item.type === 'forcepower') {
      const forceRating = Number.parseInt(actor.system.stats.forcePool.max, 10);
      const requiredForceRating = Number.parseInt(item.system.required_force_rating, 10);
      if (forceRating < requiredForceRating) {
        return {reason: 'SWFFG.Actors.Sheets.Purchase.FP.FRTooLow', values: {forceRating, requiredForceRating}};
      }
    }

    const created = await (create ? create() : actor.createEmbeddedDocuments('Item', [item]));
    const documents = Array.isArray(created) ? created : created ? [created] : [];
    if (!documents.length) return;
    await debitXp(actor, description, cost, () => actor.deleteEmbeddedDocuments('Item', documents.map(document => document.id)));
    return {created};
  });
}

export function adjustXp(actor, input, reason) {
  return serializeXp(actor, async () => {
    if (!actor.isOwner) throw Error('XP adjustment requires ownership of ' + actor.uuid);
    const amount = typeof input === 'number' || typeof input === 'string' ? Number(input) : NaN;
    if (!Number.isSafeInteger(amount) || !amount) return {reason: 'SWFFG.XP.Adjust.Invalid'};

    const base = actor._source.system.experience;
    const current = actor.system.experience;
    const baseExperience = {available: Number(base.available) + amount, total: Number(base.total) + amount};
    const available = Number(current.available) + amount;
    const total = Number(current.total) + amount;
    if (![baseExperience.available, baseExperience.total, available, total].every(Number.isSafeInteger)) {
      return {reason: 'SWFFG.XP.Adjust.Invalid'};
    }
    const saved = await xpLogEarn(actor, amount, available, total, String(reason ?? ''), 'Self', undefined, {baseExperience});
    if (!saved) throw Error('XP adjustment was refused on ' + actor.uuid);
    return {available, total};
  });
}
