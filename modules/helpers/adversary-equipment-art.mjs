import { SYSTEM_ID } from "../system-id.mjs";
import {compendiumIndexLoader} from './compendium-index-loader.mjs';

const adversaryPack = 'swffg-compendium-bilingual-steelers-adversaries.en-actors';
const equipmentPack = 'swffg-compendium-bilingual-steelers-equipment.en-items';
const artworkSetting = 'adversaryEquipmentArtwork';
const metadata = 'swffg-compendium-bilingual';
const indexFields = ['name', 'img', 'type', 'flags.' + metadata + '.names'];
const equipmentTypes = new Set(['weapon', 'armour', 'gear']);
const nameAliases = new Map([['gear:comlink de poche', 'comlink (handheld)']]);
const genericArtwork = /(?:^|\/)assets\/(?:defaults|icons)\//i;
const normalizeName = name => name?.normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .toLowerCase().trim().replace(/\s+/g, ' ');

function namesOf(item) {
  const names = item.flags?.[metadata]?.names;
  return new Set([item._source?.name, item.name, names?.en, names?.fr].map(normalizeName).filter(Boolean));
}

function needsArtwork(item) {
  return equipmentTypes.has(item.type) && (!item.img || genericArtwork.test(item.img));
}

function indexEquipment(index) {
  const byName = new Map();
  for (const entry of index) {
    if (!equipmentTypes.has(entry.type)) continue;
    for (const name of namesOf(entry)) {
      const key = entry.type + ':' + name;
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key).add(entry);
    }
  }

  return byName;
}

function matchArtwork(candidates, byName) {
  const artwork = new Map();
  for (const item of candidates) {
    const matches = new Set();
    for (const name of namesOf(item)) {
      const key = item.type + ':' + name;
      const alias = nameAliases.get(key);
      const entries = byName.get(key) ?? (alias ? byName.get(item.type + ':' + alias) : undefined);
      for (const entry of entries ?? []) matches.add(entry);
    }
    if (matches.size !== 1) continue;
    const [entry] = matches;
    if (entry.img && !genericArtwork.test(entry.img)) artwork.set(item.id, entry.img);
  }
  return artwork;
}

function isAdversaryEntry(actor) {
  return actor?.pack === adversaryPack;
}

export async function adversaryEquipmentArt(actor, items) {
  if (!isAdversaryEntry(actor)) return new Map();
  const candidates = Array.from(items).filter(needsArtwork);
  if (!candidates.length) return new Map();
  const synced = game.settings.get(SYSTEM_ID, artworkSetting);
  if (synced.actors) {
    const images = synced.actors[actor.id] ?? {};
    return new Map(candidates.filter(item => images[item.id]).map(item => [item.id, images[item.id]]));
  }
  const pack = game.packs.get(equipmentPack);
  if (!pack?.visible) return new Map();
  const [{index}] = await compendiumIndexLoader.load([pack], indexFields);
  return matchArtwork(candidates, indexEquipment(index));
}

export function registerAdversaryEquipmentArtwork() {
  let previousActors;
  game.settings.register(SYSTEM_ID, artworkSetting, {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
    onChange: ({actors}) => {
      const previous = previousActors;
      previousActors = actors;
      for (const app of foundry.applications.instances.values()) {
        if (!app.rendered) continue;
        const document = app.document;
        const actor = document?.parent ?? document;
        if (!isAdversaryEntry(actor)) continue;
        // An absent mapping uses live catalogue matching; the first sync switches all sheets.
        if (previous && actors) {
          const before = previous[actor.id];
          const after = actors[actor.id];
          const same = actor === document ? foundry.utils.equals(before, after)
            : before?.[document.id] === after?.[document.id];
          if (same) continue;
        }
        void app.render();
      }
    },
  });
  previousActors = game.settings.get(SYSTEM_ID, artworkSetting).actors;
}

let activeSync;
export function syncAdversaryEquipmentArtwork() {
  if (!game.user.isGM) return;
  activeSync ??= syncArtwork().finally(() => { activeSync = undefined; });
  return activeSync;
}

async function syncArtwork() {
  const source = game.packs.get(equipmentPack);
  const target = game.packs.get(adversaryPack);
  if (!source?.visible || !target?.visible) return null;
  const index = await source.getIndex({fields: indexFields});
  if (!(index.size ?? index.length)) return null;
  const byName = indexEquipment(index);
  const prior = game.settings.get(SYSTEM_ID, artworkSetting).actors;
  const actors = {};
  let updated = 0;
  let unmatched = 0;
  for (const actor of await target.getDocuments()) {
    const candidates = Array.from(actor.items).filter(needsArtwork);
    const matches = matchArtwork(candidates, byName);
    unmatched += candidates.length - matches.size;
    if (matches.size) actors[actor.id] = Object.fromEntries(matches);
    for (const [id, image] of matches) {
      if (prior?.[actor.id]?.[id] !== image) updated++;
    }
  }
  if (updated || !foundry.utils.equals(prior, actors)) {
    await game.settings.set(SYSTEM_ID, artworkSetting, {actors});
  }
  return {updated, unmatched};
}
