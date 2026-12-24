import { SYSTEM_ID } from "../system-id.mjs";
import {compendiumIndexLoader} from './compendium-index-loader.mjs';

export async function purchasePackIndexes(setting, fields, extraSources = []) {
  const configured = game.settings.get(SYSTEM_ID, setting).split(',').map(id => id.trim());
  const packs = Array.from(new Set([...configured, ...extraSources]), id => game.packs.get(id))
    .filter(pack => pack?.visible && pack.documentName === 'Item');
  return Promise.all(packs.map(async pack => ({
    pack,
    index: await compendiumIndexLoader.index(pack, ['type', ...fields]),
  })));
}

const byName = (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

export async function specializationPurchaseOptions(inCareer, canBuyOutOfCareer) {
  const inCareerNames = new Set(Object.values(inCareer).map(item => item.name));
  const outCareer = [];
  const universal = [];
  const indexes = await purchasePackIndexes('specializationCompendiums', ['system.universal']);
  for (const {index} of indexes) {
    for (const item of index) {
      if (item.type !== 'specialization' || inCareerNames.has(item.name)) continue;
      const option = {name: item.name, id: item._id, source: item.uuid};
      if (item.system?.universal) universal.push(option);
      else if (canBuyOutOfCareer) outCareer.push(option);
    }
  }
  return {outCareer: outCareer.sort(byName), universal: universal.sort(byName)};
}

export async function talentPurchaseOptions(purchasedItems) {
  const owned = new Map();
  for (const talent of purchasedItems) {
    if (!owned.has(talent.name)) owned.set(talent.name, talent);
  }
  function options(items) {
    const choices = [];
    for (const item of items) {
      if (item.type !== 'talent') continue;
      const previous = owned.get(item.name);
      if (previous && !previous.isRanked) continue;
      const cost = 5 * (Number(item.system?.tier ?? 1) + Number(previous?.rank ?? 0));
      choices.push({name: item.name, id: item._id ?? item.id, source: item.uuid, cost});
    }
    return choices.sort(byName);
  }

  const indexes = await purchasePackIndexes('talentCompendiums', ['system.tier']);
  return [
    {pack: game.i18n.localize('SWFFG.Actors.Sheets.Purchase.Talent.WorldItemsGroup'), items: options(game.items)},
    ...indexes.map(({pack, index}) => ({pack: pack.metadata.label, items: options(index)})),
  ];
}
