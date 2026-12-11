import {advancementTree, affordable, debitXp, serializeXp, treeCost} from './advancement.js';
import ItemHelpers from './item-helpers.js';
import {purchasePackIndexes} from './actor-purchase-options.mjs';

const coreRulePowers = 'swffg-compendium-bilingual-steelers-core_rule.en-talents';

export async function forcePowerPurchaseOptions() {
  const indexes = await purchasePackIndexes('forcePowerCompendiums',
    ['system.base_cost', 'system.required_force_rating'], [coreRulePowers]);
  const powers = game.items.filter(item => item.type === 'forcepower');
  for (const {index} of indexes) {
    for (const item of index) if (item.type === 'forcepower') powers.push(item);
  }
  const selectableItems = powers.map(item => ({
    name: item.name,
    id: item._id ?? item.id,
    source: item.uuid,
    cost: item.system?.base_cost ?? 0,
    requiredForceRating: Number(item.system?.required_force_rating ?? 0),
  })).sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  const groups = [...new Set(selectableItems.map(item => item.requiredForceRating))].sort((a,b) => a-b);
  return {selectableItems,groups};
}

export function forcePowerUpgradeQuote(item, key) {
  const owner = item.actor;
  if (item.type !== 'forcepower' || item.pack || item.flags?.readonly
    || !owner?.isOwner || !owner.system.experience || !owner.verifyEditModeIsNotEnabled(false) || !owner.items.has(item.id)
    || !/^upgrade(?:[0-9]|1[0-5])$/.test(key)) return;
  const upgrade = item.system.upgrades[key];
  const cost = treeCost(item, key);
  if (!upgrade?.visible || !upgrade.name || upgrade.islearned || !Number.isSafeInteger(cost) || cost < 0
    || String(upgrade.cost).trim() === '') return;
  if (!advancementTree(item, [], {strict: true}).open.has(key)) {
    return {reason: 'SWFFG.Advancement.PowerUpgradePrerequisite'};
  }
  if (!affordable(owner, cost)) return {reason: 'SWFFG.Actors.Sheets.Purchase.NotEnoughXP'};
  return {key, name: upgrade.name, cost};
}

async function setUpgradeLearned(item, key, learned) {
  await item.update({['system.upgrades.' + key + '.islearned']: learned});
  if (item.system.upgrades[key].islearned !== learned) {
    throw Error('Force power upgrade update was refused on ' + item.uuid);
  }
  const attributes = item.system.upgrades[key].attributes ?? {};
  const effects = item.effects.filter(effect => Object.hasOwn(attributes, effect.name));
  await ItemHelpers.syncAEStatus(item, effects);
  if (effects.some(effect => effect.disabled === learned)) {
    throw Error('Force power effect update was refused on ' + item.uuid);
  }
}

export function purchaseForcePowerUpgrade(item, quote) {
  const owner = item.actor;
  if (!owner || !quote || quote.reason) return;
  return serializeXp(owner, async () => {
    const current = forcePowerUpgradeQuote(item, quote.key);
    if (!current || current.reason) return current;
    if (current.cost !== quote.cost || current.name !== quote.name) return;
    try {
      await setUpgradeLearned(item, current.key, true);
      const description = 'force power ' + item.name + ' upgrade ' + current.name;
      await debitXp(owner, description, current.cost, undefined, {requireWrite: true});
    } catch (error) {
      if (item.system.upgrades[current.key].islearned) {
        try {
          await setUpgradeLearned(item, current.key, false);
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'Could not restore the Force power upgrade on ' + item.uuid);
        }
      }
      throw error;
    }
    return current;
  });
}
