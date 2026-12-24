import { SYSTEM_ID } from "../system-id.mjs";
import {xpLogEarn, xpLogSpend} from './actor-helpers.js';

export const CREATION_CHARACTERISTIC_MAX = 5;
export const CREATION_SKILL_MAX = 2;
export const SKILL_MAX = 5;
export const CORE_ADVANCEMENT_PACK = 'swffg-compendium-bilingual-steelers-core_rule.en-talents';
const purchaseQueues = new WeakMap();
const widths = {single: 1, double: 2, triple: 3, full: 4};

const normalized = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase();
const lastId = source => typeof source === 'string' ? source.split('.').at(-1) : undefined;
export const advancementIdentities = item => [item?.id, item?._id, lastId(item?.source), lastId(item?._stats?.compendiumSource), lastId(item?.flags?.core?.sourceId), item?.flags?.['swffg-compendium-bilingual']?.key].filter(Boolean);
export function sharesAdvancementIdentity(first, second) {
  const ids = new Set(advancementIdentities(first));
  return advancementIdentities(second).some(id => ids.has(id));
}

export function sameAdvancementItem(first, second) {
  return sharesAdvancementIdentity(first, second) || Boolean(first?.name && normalized(first.name) === normalized(second?.name));
}

export function careerSpecializations(career) {
  const entries = Object.values(career?.system?.specializations ?? {});
  return entries.filter(entry => entry?.name);
}

export function specializationCost(item, career, owned) {
  if (!career || owned.some(existing => sameAdvancementItem(existing, item))) return null;
  const inCareer = careerSpecializations(career).some(entry => sameAdvancementItem(entry, item));
  return 10 * (owned.length + 1) + (item.system.universal || inCareer ? 0 : 10);
}

export function skillCost(rank, inCareer) {
  return 5 * rank + (inCareer ? 0 : 5);
}

export function startingRanks(career, species, rules, skillCount) {
  const droid = normalized(species?.name) === 'droid' || species?.flags?.['swffg-compendium-bilingual']?.startingGrants?.key === 'csg-81-0';
  if (droid && rules !== 'fad') return {career: 6, specialization: 3};
  const count = skillCount ?? Object.values(career?.system?.careerSkills ?? {}).filter(skill => skill && skill !== '(none)').length;
  return {career: rules === 'fad' || count === 6 ? 3 : 4, specialization: 2};
}

export function forceRatingRequirement(actor, item) {
  const rating = Number(actor?.system?.stats?.forcePool?.max ?? 0);
  const required = Number(item.system.required_force_rating);
  if (Number.isFinite(rating) && Number.isFinite(required) && rating >= Math.max(1, required)) return null;
  return {forceRating: rating, requiredForceRating: Math.max(1, required || 0)};
}

export async function advancementCatalogue(type, setting) {
  const sources = new Set([CORE_ADVANCEMENT_PACK, ...game.settings.get(SYSTEM_ID, setting).split(',').map(source => source.trim()).filter(Boolean)]);
  const items = game.items.filter(item => item.type === type);
  for (const source of sources) {
    const pack = game.packs.get(source);
    if (!pack || pack.documentName !== 'Item') continue;
    const index = await pack.getIndex();
    const documents = await Promise.all(index.filter(item => item.type === type).map(item => pack.getDocument(item._id)));
    for (const item of documents) {
      if (item && !items.some(existing => sameAdvancementItem(existing, item))) items.push(item);
    }
  }
  return items;
}

export async function specializationOptions(career, owned) {
  const inCareer = careerSpecializations(career).filter(item => !owned.some(existing => sameAdvancementItem(existing, item)));
  const catalogue = await advancementCatalogue('specialization', 'specializationCompendiums');
  const remaining = catalogue.filter(item => !owned.some(existing => sameAdvancementItem(existing, item)) && !inCareer.some(entry => sameAdvancementItem(entry, item)));
  const option = item => ({name: item.name, id: item.id, source: item.uuid});
  return {
    inCareer,
    universal: remaining.filter(item => item.system.universal).map(option),
    outCareer: remaining.filter(item => !item.system.universal).map(option),
    baseCost: 10 * (owned.length + 1),
    increasedCost: 10 * (owned.length + 2),
  };
}

export function treeCost(item, key) {
  if (item.type === 'specialization' && /^talent\d+$/.test(key)) return 5 * (Math.floor(Number(key.slice(6)) / 4) + 1);
  if (item.type === 'forcepower' && /^upgrade\d+$/.test(key)) return Number(item.system.upgrades?.[key]?.cost ?? NaN);
  if (item.type === 'signatureability' && /^upgrade[0-7]$/.test(key)) {
    const cost = Number(item.system.upgrades?.[key]?.cost);
    return Number.isSafeInteger(cost) && cost > 0 ? cost : 5 * (2 + Math.floor(Number(key.slice(7)) / 4));
  }
  return NaN;
}

function matchesTalent(first, second) {
  return Boolean(first.itemId && first.itemId === second.itemId) || Boolean(first.name && normalized(first.name) === normalized(second.name));
}

function directTalentRanks(talent) {
  return talent.system?.ranks?.ranked ? Number(talent.system.ranks.current) : 1;
}

function matchesDirectTalent(talent, node) {
  return Boolean(node?.name && !node.islearned && Boolean(node.isRanked) === Boolean(talent.system?.ranks?.ranked)
    && matchesTalent({itemId: lastId(talent._stats?.compendiumSource), name: talent.name}, node));
}

// A render shares these counts across its cells. A purchase or relink builds a fresh snapshot.
export function specializationLinkChoices(item, specializations, standaloneTalents) {
  const sources = new Map(standaloneTalents.map(talent => [talent.id ?? talent._id, talent]));
  const used = new Map();
  const currentLinks = new Map();
  for (const tree of specializations) {
    for (const [slot, id] of Object.entries(tree.flags?.[SYSTEM_ID]?.existingTalentSlots ?? {})) {
      const talent = sources.get(id);
      if (!talent || !matchesDirectTalent(talent, tree.system.talents?.[slot])) continue;
      used.set(id, (used.get(id) ?? 0) + 1);
      if (tree.id === item.id) currentLinks.set(slot, talent);
    }
  }

  return key => {
    const node = item.system.talents?.[key];
    if (!node?.name || node.islearned) return [];
    const choices = [];
    for (const [id, talent] of sources) {
      const usedElsewhere = (used.get(id) ?? 0) - Number(currentLinks.get(key) === talent);
      if (directTalentRanks(talent) > usedElsewhere && matchesDirectTalent(talent, node)) choices.push(talent);
    }
    return choices;
  };
}

export function specializationTalentLinkOptions(item, key, specializations, standaloneTalents) {
  return specializationLinkChoices(item, specializations, standaloneTalents)(key);
}

// A direct acquisition can supply a tree slot without adding a second talent rank or effect.
export function linkedTalentSlots(item, standaloneTalents, entries = Object.entries(item.system.talents ?? {})) {
  const links = item.flags?.[SYSTEM_ID]?.existingTalentSlots;
  const slots = new Set();
  if (!links) return slots;
  const sources = new Map(standaloneTalents.map(talent => [talent.id ?? talent._id, {talent, remaining: directTalentRanks(talent)}]));
  for (const [key, node] of entries) {
    const source = sources.get(links[key]);
    if (!source || !(source.remaining >= 1) || !matchesDirectTalent(source.talent, node)) continue;
    source.remaining -= 1;
    slots.add(key);
  }
  return slots;
}

export function advancementTree(item, specializations = [], {strict = false, standaloneTalents = []} = {}) {
  const upgradeTree = ['forcepower', 'signatureability'].includes(item.type);
  const prefix = upgradeTree ? 'upgrade' : 'talent';
  const entries = Object.entries(item.system[upgradeTree ? 'upgrades' : 'talents'] ?? {}).filter(([key, node]) => key.startsWith(prefix) && node?.name && (!upgradeTree || node.visible));
  const nodes = new Map(entries.map(([key, node]) => [Number(key.slice(prefix.length)), {key, node, width: upgradeTree ? widths[node.size] ?? 1 : 1, links: new Set()}]));
  const roots = new Set();
  const columns = new Map();
  for (const [index, node] of nodes) {
    for (let offset = 0; offset < node.width; offset++) columns.set(index + offset, node);
  }
  const connect = (first, second) => {
    if (!second) return;
    first.links.add(second.key);
    second.links.add(first.key);
  };
  for (const [index, entry] of nodes) {
    const {node, width, key} = entry;
    const toBase = Array.from({length: width}, (_, offset) => node[`links-top-${offset + 1}`]).some(Boolean);
    if (index < 4 && (!upgradeTree || toBase)) roots.add(key);
    for (let offset = 0; index >= 4 && offset < width; offset++) {
      if (node[`links-top-${offset + 1}`]) connect(entry, columns.get(index - 4 + offset));
    }
    if (node['links-right'] && (index % 4) + width < 4) connect(entry, nodes.get(index + width));
  }
  // Legacy powers may have no connections marked to the base power.
  if (upgradeTree && !roots.size) for (const [index, entry] of nodes) if (index < 4) roots.add(entry.key);

  const local = new Set(entries.filter(([, node]) => node.islearned).map(([key]) => key));
  const external = upgradeTree ? [] : [
    ...standaloneTalents.filter(talent => !talent.system?.ranks?.ranked).map(talent => ({itemId: lastId(talent._stats?.compendiumSource), name: talent.name})),
    ...specializations.filter(tree => tree !== item && !sameAdvancementItem(tree, item)).flatMap(tree => Object.values(tree.system.talents ?? {}).filter(talent => talent.islearned && !talent.isRanked)),
  ];
  const shared = new Set(entries.filter(([, node]) => !node.isRanked && external.some(talent => matchesTalent(talent, node))).map(([key]) => key));
  const linked = upgradeTree ? [] : linkedTalentSlots(item, standaloneTalents, entries);
  const learned = new Set(strict ? linked : [...local, ...linked]);
  const open = new Set(roots);
  const graph = [...nodes.values()];
  let changed;
  do {
    changed = false;
    for (const {key, links} of graph) {
      if (open.has(key) && !learned.has(key) && (local.has(key) || shared.has(key))) {
        learned.add(key);
        changed = true;
      }
      if (!learned.has(key)) continue;
      for (const link of links) if (!open.has(link)) {
        open.add(link);
        changed = true;
      }
    }
  } while (changed);
  return {open, learned, local, automatic: new Set([...learned].filter(key => !local.has(key))), valid: [...local].every(key => learned.has(key))};
}

export function affordable(actor, cost) {
  return Number.isSafeInteger(cost) && cost >= 0 && Number(actor.system.experience.available) >= cost;
}

export function serializeXp(actor, operation) {
  const previous = purchaseQueues.get(actor) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  purchaseQueues.set(actor, next);
  return next.finally(() => {
    if (purchaseQueues.get(actor) === next) purchaseQueues.delete(actor);
  });
}

export async function debitXp(actor, action, cost, rollback, {requireWrite = false} = {}) {
  const {available, total} = actor.system.experience;
  const baseAvailable = Number(actor._source.system.experience.available) - cost;
  try {
    await xpLogSpend(actor, action, cost, Number(available) - cost, total, undefined, {baseAvailable, requireWrite});
  } catch (error) {
    await rollback?.();
    throw error;
  }
}

export function grantXp(actor, amount, note) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  return serializeXp(actor, async () => {
    const xp = actor._source.system.experience;
    const baseExperience = {available: Number(xp.available) + amount, total: Number(xp.total) + amount};
    const current = actor.system.experience;
    const available = Number(current.available) + amount;
    const total = Number(current.total) + amount;
    if (![baseExperience.available, baseExperience.total, available, total].every(Number.isSafeInteger)) {
      throw Error(game.i18n.localize('SWFFG.GroupOverview.InvalidXP'));
    }
    await xpLogEarn(actor, amount, available, total, note, 'GM', undefined, {baseExperience});
    return true;
  });
}
