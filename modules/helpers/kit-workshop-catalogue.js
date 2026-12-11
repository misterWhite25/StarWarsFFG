import {compendiumIndexLoader, packMayContain} from './compendium-index-loader.mjs';
import {isVehicleKit, kitTypeMatches, MARKET_MODULE, vehicleTarget, workshopText as tr} from './kit-workshop.js';

const equipmentPack = MARKET_MODULE + '.en-items';
const equipmentIndexes = new WeakMap();
let watchingEquipment;

function equipmentIndex(pack, fields, vehicle) {
  const cls = pack.documentClass;
  if (!cls?.database?.get) return compendiumIndexLoader.index(pack, fields);
  if (!watchingEquipment) {
    Hooks.on('updateCompendium', changed => equipmentIndexes.get(changed)?.clear());
    watchingEquipment = true;
  }
  let requests = equipmentIndexes.get(pack);
  if (!requests) equipmentIndexes.set(pack, requests = new Map());

  const key = vehicle ? 'vehicle' : 'personal';
  if (!requests.has(key)) {
    const query = vehicle ? {type__in: ['shipattachment', 'shipweapon']} : {type: 'itemattachment'};
    const indexFields = [...new Set([...pack.indexFields, ...fields])];
    // This is a partial index. Leave Foundry's complete pack index untouched for other windows.
    const fallback = () => {
      if (requests.get(key) !== request) return equipmentIndex(pack, fields, vehicle);
      requests.delete(key);
      return compendiumIndexLoader.index(pack, fields);
    };
    const request = Promise.resolve().then(() =>
      cls.database.get(cls, {query, index: true, indexFields, pack: pack.collection}, game.user))
      .then(rows => {
        if (requests.get(key) !== request) return equipmentIndex(pack, fields, vehicle);
        return Array.isArray(rows) ? rows : fallback();
      }, fallback);
    requests.set(key, request);
  }
  return requests.get(key);
}

async function loadKitIndexes(packs, fields, vehicle) {
  const equipment = packs.find(pack => pack.collection === equipmentPack);
  if (!equipment) return compendiumIndexLoader.load(packs, fields);

  const [index, other] = await Promise.all([
    equipmentIndex(equipment, fields, vehicle).catch(() => []),
    compendiumIndexLoader.load(packs.filter(pack => pack !== equipment), fields),
  ]);
  const position = packs.indexOf(equipment);
  other.splice(position, 0, {pack: equipment, index});
  return other;
}

const indexes = new WeakMap();
let loadingUI, workshopUI;

async function readEntries(api, load) {
  if (load) return load.call(api);
  const response = await fetch('modules/' + MARKET_MODULE + '/data/galactic-market.json');
  if (!response.ok) throw Error(response.statusText);
  return (await response.json()).entries;
}

export function marketKitIndex(api, details) {
  const load = (!details && api.getKitCatalogueNames) || api.getKitCatalogueEntries;
  const key = load || api;
  if (!indexes.has(key)) {
    const index = readEntries(api, load).then(entries => new Map(entries.map(entry => [entry.uuid, entry]))).catch(() => {
      indexes.delete(key);
      globalThis.ui?.notifications?.warn(tr('CatalogueUnavailable'));
      return null;
    });
    indexes.set(key, index);
  }
  return indexes.get(key);
}

export async function loadKitCatalogue(target, selected) {
  const vehicle = vehicleTarget(target);
  const matches = vehicle ? isVehicleKit : entry => entry.type === 'itemattachment';
  const packs = game.packs.filter(pack => pack.documentName === 'Item' && pack.visible && packMayContain(pack, matches));
  const fields = vehicle ? ['type', 'system.hardpoints.value', 'system.itemmodifier', 'system.qualities.Linked']
    : ['type', 'system.hardpoints.value', 'system.type'];
  const api = game.modules.get(MARKET_MODULE)?.api?.market;
  const [indexed, marketRows] = await Promise.all([
    loadKitIndexes(packs, fields, vehicle),
    api ? marketKitIndex(api, selected && game.i18n.lang === 'fr') : null,
  ]);
  return {indexed, marketRows};
}

export async function openKitWorkshop(sheet, request = {}) {
  const target = sheet.item ?? sheet.actor;
  if (!target?.isOwner || !sheet.isEditable || sheet._manualEditMode || target.pack) return;
  if (!vehicleTarget(target) && !['weapon', 'shipweapon', 'armour'].includes(target.type)) return;
  if (request.source && !kitTypeMatches(target, request.source)) {
    ui.notifications.warn(tr('Incompatible'));
    return;
  }
  if (workshopUI) return workshopUI.showKitWorkshop(sheet, target, request);
  // Start the first pack and market requests while the browser downloads the window.
  loadingUI ??= import('./kit-workshop-ui.js').then(module => workshopUI = module).catch(error => {
    loadingUI = undefined;
    throw error;
  });
  const [module, catalogue] = await Promise.all([loadingUI, loadKitCatalogue(target, request.source)]);
  return module.showKitWorkshop(sheet, target, request, catalogue);
}
