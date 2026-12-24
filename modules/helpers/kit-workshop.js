import { SYSTEM_ID } from "../system-id.mjs";
import {duplicateSuperiorKit, isSuperiorKit} from './superior-kit.mjs';
import {applyItemAttachment} from './item-attachments.js';
import {activeEffectCreateData, getActiveEffectChanges, getPreparedActiveEffectChanges} from '../compatibility/active-effects.js';
import {localizeSystem, localizedSystemError} from './system-localization.mjs';
import {applyDocumentBatch} from './document-batch.mjs';

export const MARKET_MODULE = 'swffg-compendium-bilingual-steelers-equipment';
export const HARDPOINT_PATH = 'system.stats.customizationHardPoints.value';
export const ARCS = ['fore', 'aft', 'port', 'starboard'];
export const FIRING_ARCS = [...ARCS, 'dorsal', 'ventral'];
const scope = SYSTEM_ID;
const installedFlag = 'vehicleWorkshop';
const cargoFlag = 'workshopCargo';
const capacityEffect = '(inherent)';
const queues = new Map();

export const workshopText = (key, values) => localizeSystem('SWFFG.KitWorkshop.' + key, values);
export const workshopError = key => localizedSystemError('SWFFG.KitWorkshop.' + key);
export const vehicleTarget = target => target.documentName === 'Actor';
export const workshopState = item => item?.flags?.[scope]?.[installedFlag];
export const requiredSlots = kit => Number(kit.system?.hardpoints?.value ?? 0);
export const normalizeKitText = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const saberPartIds = new Set(['a2a47cdecbb60284', 'f172854a2fcb527a']
  .map(id => 'Compendium.' + MARKET_MODULE + '.en-items.Item.' + id));
const saberPartKeys = ['attachment.training-emitter', 'attachment.ilum'];

function saberPart(kit, sourceUuid) {
  // These two catalogue records are marked "all", but are lightsaber components.
  const key = kit.flags?.['swffg-compendium-bilingual']?.key;
  const importId = kit.flags?.[SYSTEM_ID]?.ffgimportid;
  return saberPartKeys.some(part => part === key || 'BILINGUAL:' + part === importId)
    || [sourceUuid, kit.sourceUuid, kit.uuid, kit._stats?.compendiumSource].some(id => saberPartIds.has(id));
}

export const isVehicleKit = kit => ['shipattachment', 'shipweapon'].includes(kit?.type);
export function kitTypeMatches(target, kit, sourceUuid) {
  if (vehicleTarget(target)) return isVehicleKit(kit);
  if (kit?.type !== 'itemattachment') return false;
  const type = target.type === 'shipweapon' ? 'weapon' : target.type;
  if (type !== 'weapon' && type !== 'armour') return false;
  if (kit.system?.type === type) return true;
  return kit.system?.type === 'all' && (type !== 'armour' || !saberPart(kit, sourceUuid));
}

export function kitProfile(kit) {
  const identity = Object.values(kit.flags ?? {}).find(flags => typeof flags?.key === 'string')?.key;
  const id = (kit.sourceUuid ?? kit._stats?.compendiumSource ?? kit.uuid ?? '').split('.').at(-1);
  const name = normalizeKitText(kit.name);
  if (identity === 'shipattachment.rsg' || id === '8d7e4bd566ffb5ac' || ['reinforced shield generator', 'generateur de boucliers ameliore'].includes(name)) return 'shields';
  if (identity === 'shipattachment.hyperdrive' || id === '870622dc6191992f' || ['hyperdrive generator', 'generateur pour hyperdrive'].includes(name)) return 'hyperdrive';
  if (identity === 'shipattachment.ionturbine' || id === '34076d40b593d157' || ['high-output ion turbine', 'turbine ionique a haut rendement'].includes(name)) return 'turbine';
  return null;
}

function workshopCostEffect(effect) {
  return effect.name === capacityEffect && (effect.parent?.type === 'shipattachment'
    || (effect.parent?.type === 'shipweapon' && workshopState(effect.parent)));
}

function vehicleFreeSlots(actor) {
  return Number(actor.system.stats?.customizationHardPoints?.value ?? 0);
}

export function vehicleHardpoints(actor) {
  const current = vehicleFreeSlots(actor);
  let total = current;
  // The prepared stat already includes the slot costs.
  for (const effect of actor.appliedEffects ?? []) {
    if (!workshopCostEffect(effect)) continue;
    for (const change of getPreparedActiveEffectChanges(effect)) {
      if (change.key === HARDPOINT_PATH && change.type === 'add') total -= Number(change.value) || 0;
    }
  }
  return {current, total, hint: localizeSystem('SWFFG.ItemStat.Hardpoints', {current, total})};
}

export function workshopEffectAvailable(effect) {
  return !workshopState(effect.parent)?.outOfService || workshopCostEffect(effect);
}

export const remainingSlots = target => vehicleTarget(target) ? vehicleFreeSlots(target) : Number(target.system.hardpoints?.current ?? 0);
export const combinedWeapon = kit => (Number(kit.system?.qualities?.Linked) > 0)
  || (kit.system?.itemmodifier ?? []).some(mod => ['linked', 'jumele'].includes(normalizeKitText(mod.name)));
const installedWeapons = target => target.items.filter(item => item.type === 'shipweapon');
const weaponSlotCost = item => Number(workshopState(item)?.slots ?? 0);
export const minimumSlots = (target, kit) => {
  if (kit.type !== 'shipweapon') return requiredSlots(kit);
  const addedCost = combinedWeapon(kit) ? 1 : 0;
  return Math.min(1, ...installedWeapons(target).map(item => Math.max(0, addedCost - weaponSlotCost(item))));
};
const amount = item => Number(item?.system?.quantity?.value ?? 1);
const baseEffects = {
  shields: [...ARCS.map(arc => 'system.stats.shields.' + arc)],
  hyperdrive: ['system.stats.hyperdrive.value'],
  turbine: ['system.stats.speed.max', 'system.stats.systemStrain.max'],
};
const change = (key, value) => ({key, value, type: 'add'});

export function installationPlan(target, kit, {replaceId, arc, combined = false, sourceUuid} = {}) {
  const vehicle = vehicleTarget(target);
  const profile = vehicle ? kitProfile(kit) : isSuperiorKit(target.type, kit, sourceUuid) ? 'superior' : null;
  const stats = target.system.stats;
  const remaining = remainingSlots(target);
  let replaced = null;
  let slots = requiredSlots(kit);
  let needsArc = profile === 'shields';
  let reason = null;

  if (!kitTypeMatches(target, kit, sourceUuid)) reason = 'Incompatible';
  else if (profile === 'superior' && duplicateSuperiorKit(target, kit, sourceUuid)) reason = 'AlreadySuperior';
  else if (!Number.isSafeInteger(slots) || slots < 0) reason = 'UnknownSlots';
  else if (profile === 'hyperdrive' && (!target.system.spaceShip || !(Number(stats?.hyperdrive?.value) > 0))) reason = 'RequiresHyperdrive';
  else if (profile === 'hyperdrive' && target.items.some(item => item.type === 'shipattachment' && kitProfile(item) === profile)) reason = 'HyperdriveAlreadyInstalled';
  else if (kit.type === 'shipweapon') {
    replaced = replaceId ? installedWeapons(target).find(item => item.id === replaceId) : null;
    slots = replaced ? Math.max(weaponSlotCost(replaced), combined || combinedWeapon(kit) ? 1 : 0) : 1;
    needsArc = !replaced;
    if (replaceId && !replaced) reason = 'MissingWeapon';
  }

  const net = slots - weaponSlotCost(replaced);
  if (!reason && net > Math.max(0, remaining)) reason = 'NotEnoughSlots';
  const effects = [];
  if (vehicle && profile === 'turbine') effects.push(change(baseEffects.turbine[0], 1), change(baseEffects.turbine[1], -1));
  if (vehicle && profile === 'hyperdrive') effects.push(change(baseEffects.hyperdrive[0], -Math.min(1, Math.max(0, Number(stats?.hyperdrive?.value) - 1))));
  if (vehicle && profile === 'shields' && ARCS.includes(arc)) effects.push(change('system.stats.shields.' + arc, 1));
  return {profile, slots, remaining, after: remaining - net, reason, needsArc, effects, replaced,
    requiresReview: !profile || kit.type === 'shipweapon'};
}

function ownedAttachment(item) {
  return item?.type === 'itemattachment' && item.parent?.documentName === 'Actor';
}
export function kitStockSource(item) {
  return item?.flags?.[scope]?.[cargoFlag]?.sourceUuid ?? item?.flags?.[MARKET_MODULE]?.purchase?.sourceUuid
    ?? (ownedAttachment(item) ? item._stats?.compendiumSource ?? item.uuid : undefined);
}
export function stowedKitData(item) {
  return item?.flags?.[scope]?.[cargoFlag]?.kit ?? (ownedAttachment(item) ? item : null);
}

function snapshot(item) {
  const data = item.toObject();
  data.effects = item.effects.map(effect => effect.toObject());
  for (const key of ['_id', 'folder', 'ownership', 'sort']) delete data[key];
  return data;
}

export function kitCargoData(kit, sourceUuid) {
  return {type: 'gear', name: kit.name, img: kit.img,
    system: {
      description: kit.system.description,
      encumbrance: {value: kit.system.encumbrance?.value ?? 0},
      price: {value: kit.system.price?.value ?? 0},
      quantity: {value: 1},
    },
    flags: {[scope]: {[cargoFlag]: {sourceUuid, kit: kit.toObject ? snapshot(kit) : structuredClone(kit)}}},
  };
}

const access = target => target?.isOwner && (vehicleTarget(target) ? !target.sheet?._manualEditMode : !target.flags?.readonly && !target.parent?.pack);
function ensureAccess(target) {
  if (!access(target) || target.pack) throw workshopError('Forbidden');
}

function queue(target, callback, stock) {
  // Reserve every affected document before yielding so other installations wait for both.
  const keys = new Set([target.uuid]);
  if (stock) keys.add(stock.uuid);
  const pending = Array.from(keys, key => queues.get(key)).filter(Boolean);
  const task = Promise.allSettled(pending).then(callback);
  for (const key of keys) queues.set(key, task);
  return task.finally(() => {
    for (const key of keys) if (queues.get(key) === task) queues.delete(key);
  });
}

function availableStock(reference, sourceUuid) {
  const stock = reference.parent?.items.get(reference.id);
  const quantity = amount(stock);
  if (!stock?.parent?.isOwner || stock.parent.pack || kitStockSource(stock) !== sourceUuid
    || !Number.isSafeInteger(quantity) || quantity < 1) throw workshopError('StockMissing');
  return stock;
}

function consumeOperation(stock, remaining) {
  return remaining > 0
    ? {action: 'update', documentName: 'Item', parent: stock.parent, updates: [{_id: stock.id, 'system.quantity.value': remaining}]}
    : {action: 'delete', documentName: 'Item', parent: stock.parent, ids: [stock.id]};
}

function stockConsumed(stock, remaining) {
  const current = stock.parent.items.get(stock.id);
  return remaining > 0 ? Boolean(current && amount(current) === remaining) : !current;
}

const applyBatch = operations => applyDocumentBatch(operations, () => workshopText('OperationRejected'));

function mountedData(kit, sourceUuid, plan, arc) {
  const data = kit.toObject ? snapshot(kit) : structuredClone(kit);
  data._id = foundry.utils.randomID();
  data._stats = {...data._stats, compendiumSource: sourceUuid};
  data.flags ??= {};
  data.flags[scope] ??= {};
  const old = workshopState(kit);
  const shieldArc = plan.profile === 'shields' ? arc : null;
  data.flags[scope][installedFlag] = {...old, profile: plan.profile, sourceUuid, slots: plan.slots, shieldArc};
  data.system.quantity = {value: 1};
  if (kit.type === 'shipweapon') {
    data.system.firingarc = plan.replaced ? {...plan.replaced.system.firingarc}
      : Object.fromEntries(FIRING_ARCS.map(key => [key, key === arc]));
    if (plan.replaced?.flags?.[scope]?.weaponCrew) data.flags[scope].weaponCrew = structuredClone(plan.replaced.flags[scope].weaponCrew);
  } else data.system.hardpoints.value = plan.slots;

  const retained = [];
  for (const effect of data.effects ?? []) {
    if (effect.flags?.[scope]?.workshopBase) continue;
    const before = getActiveEffectChanges(effect);
    const inherent = effect.name === capacityEffect;
    const changes = before.filter(entry => (!inherent || entry.key !== HARDPOINT_PATH)
      && (!baseEffects[plan.profile]?.includes(entry.key) || effect.flags?.[scope]?.workshopMod));
    if (inherent && !changes.length) continue;
    if (inherent) effect.name = kit.name;
    if (!changes.length && before.length) continue;
    effect.system = {...effect.system, changes};
    retained.push(effect);
  }
  const slot = activeEffectCreateData({
    name: capacityEffect, transfer: true, disabled: false,
    changes: [change(HARDPOINT_PATH, -plan.slots)],
  });
  const base = plan.effects.length ? [activeEffectCreateData({
    name: kit.name, transfer: true, flags: {[scope]: {workshopBase: true}}, changes: plan.effects,
  })] : [];
  data.effects = [slot, ...base, ...retained];
  return data;
}

export function installVehicleKit(target, source, options = {}) {
  return queue(target, async () => {
    options.authorize?.();
    ensureAccess(target);
    const sourceUuid = options.sourceUuid ?? kitStockSource(options.stock) ?? source?.uuid;
    const stock = options.stock && availableStock(options.stock, sourceUuid);
    const kit = stowedKitData(stock) ?? source;
    if (!kit) throw workshopError('StockMissing');
    const remaining = stock ? amount(stock) - 1 : 0;
    const plan = installationPlan(target, kit, {...options, sourceUuid});
    if (plan.reason) throw workshopError(plan.reason);
    if (plan.requiresReview && !options.reviewed) throw workshopError('ReviewRequired');
    if (plan.needsArc && !(kit.type === 'shipweapon' ? FIRING_ARCS : ARCS).includes(options.arc)) {
      throw workshopError('ChooseArc');
    }
    const data = mountedData(kit, sourceUuid, plan, options.arc);
    const additions = [data];
    const operations = [{action: 'create', documentName: 'Item', parent: target, data: additions, keepId: true}];
    const replaced = plan.replaced;
    let cargo;
    if (replaced) {
      cargo = kitCargoData(replaced, workshopState(replaced)?.sourceUuid ?? replaced._stats?.compendiumSource ?? replaced.uuid);
      cargo._id = foundry.utils.randomID();
      additions.push(cargo);
    }
    if (stock) operations.push(consumeOperation(stock, remaining));
    if (replaced) operations.push({action: 'delete', documentName: 'Item', parent: target, ids: [replaced.id]});

    const undoCreations = async () => {
      const ids = [data._id];
      // If the original was removed, keep its cargo copy so the equipment is recoverable.
      if (cargo && target.items.has(replaced.id)) ids.push(cargo._id);
      const persisted = ids.filter(id => target.items.has(id));
      if (persisted.length) await applyBatch([{action: 'delete', documentName: 'Item', parent: target, ids: persisted}]);
    };

    try {
      await applyBatch(operations);
    } catch (error) {
      if (!stock || !stockConsumed(stock, remaining)) await undoCreations();
      throw error;
    }
    const installed = target.items.get(data._id);
    if (stock && !stockConsumed(stock, remaining)) {
      await undoCreations();
      throw workshopError('OperationRejected');
    }
    if (!installed || (replaced && target.items.has(replaced.id))) throw workshopError('OperationRejected');
    return installed;
  }, options.stock);
}

export function installEquipmentKit(target, source, stock, reviewed, sourceUuid = kitStockSource(stock) ?? source?.uuid, {authorize} = {}) {
  return queue(target, async () => {
    authorize?.();
    ensureAccess(target);
    const currentStock = stock && availableStock(stock, sourceUuid);
    const kit = stowedKitData(currentStock) ?? source;
    if (!kit) throw workshopError('StockMissing');
    const plan = installationPlan(target, kit, {sourceUuid});
    if (plan.requiresReview && !reviewed) throw workshopError('ReviewRequired');
    if (plan.reason) throw workshopError(plan.reason);

    const installation = {id: foundry.utils.randomID(), effectIds: []};
    const attachments = () => target._source?.system.itemattachment ?? target.system.itemattachment ?? [];
    try {
      await applyItemAttachment(target, kit, {applyOptionalMods: false, installation});
      if (!attachments().some(entry => entry.id === installation.id)) throw workshopError('OperationRejected');
      if (stock) {
        authorize?.();
        const fresh = availableStock(stock, sourceUuid);
        const remaining = amount(fresh) - 1;
        await applyBatch([consumeOperation(fresh, remaining)]);
        if (!stockConsumed(fresh, remaining)) throw workshopError('OperationRejected');
      }
    } catch (error) {
      // Only undo this installation, including effects created before a later hook failed.
      if (installation.effectIds.length) await target.deleteEmbeddedDocuments('ActiveEffect', installation.effectIds);
      const current = attachments();
      if (current.some(entry => entry.id === installation.id)) {
        await target.update({'system.itemattachment': current.filter(entry => entry.id !== installation.id)});
      }
      throw error;
    }
  }, stock);
}

export function stowVehicleKit(actor, item, {copy = false} = {}) {
  return queue(actor, async () => {
    ensureAccess(actor);
    if (!isVehicleKit(item) || (!copy && item.parent !== actor)) throw workshopError('Incompatible');
    const sourceUuid = workshopState(item)?.sourceUuid ?? item._stats?.compendiumSource ?? item.uuid;
    const operations = [{action: 'create', documentName: 'Item', parent: actor, data: [kitCargoData(item, sourceUuid)]}];
    if (!copy) operations.push({action: 'delete', documentName: 'Item', parent: actor, ids: [item.id]});
    await applyBatch(operations);
  });
}

export function deleteVehicleKit(actor, item) {
  return queue(actor, async () => {
    ensureAccess(actor);
    if (!isVehicleKit(item) || item.parent !== actor) throw workshopError('Incompatible');
    if (!actor.items.has(item.id)) return;
    await applyBatch([{action: 'delete', documentName: 'Item', parent: actor, ids: [item.id]}]);
  });
}

export function modificationOptions(kit) {
  const state = workshopState(kit);
  if (state?.outOfService) return [];
  const profile = state?.profile ?? kitProfile(kit);
  const attempts = state?.attempts ?? [];
  if (!['shields', 'hyperdrive'].includes(profile)) return [];
  const successes = attempts.filter(entry => entry.result === 'success').length;
  const options = [];
  for (let rank = 0; rank < 2; rank++) {
    if (attempts.some(attempt => attempt.rank === rank)) continue;
    options.push({rank, profile, difficulty: 3 + successes, cost: 1000 * (successes + 1)});
    break;
  }
  return options;
}

export function modChanges(actor, kit, option, arc) {
  if (option.profile === 'shields') {
    if (!ARCS.includes(arc)) throw workshopError('ChooseArc');
    return [change('system.stats.shields.' + arc, 1)];
  }
  const rating = Number(actor.system.stats.hyperdrive.value);
  if (!(rating > .5)) throw workshopError('HyperdriveMinimum');
  return [change('system.stats.hyperdrive.value', -Math.min(1, rating - .5))];
}

export function verifyModAttempt(actor, kit, option, mechanic, cost, arc) {
  ensureAccess(actor);
  const fresh = modificationOptions(kit)[0];
  if (!actor.items.has(kit.id) || !fresh || fresh.rank !== option.rank || fresh.cost !== option.cost) {
    throw workshopError('OperationRejected');
  }
  const funds = Number(mechanic.system.stats?.credits?.value);
  if (!mechanic.isOwner || !Number.isFinite(funds) || funds < cost) throw workshopError('NotEnoughCredits');
  return {funds, changes: modChanges(actor, kit, fresh, arc)};
}

export function resolveVehicleMod(actor, kit, option, mechanic, cost, arc, roll) {
  return queue(actor, async () => {
    const {funds, changes} = verifyModAttempt(actor, kit, option, mechanic, cost, arc);
    const success = Number(roll.ffg?.success) > 0;
    const outOfService = !success && Number(roll.ffg?.despair) > 0;
    const result = success ? 'success' : outOfService ? 'broken' : 'failed';
    const current = workshopState(kit) ?? {};
    const attempts = [...(current.attempts ?? []), {rank: option.rank, result, arc, cost}];
    const operations = [
      {action: 'update', documentName: 'Item', parent: actor, updates: [{_id: kit.id,
        ['flags.' + scope + '.' + installedFlag]: {...current, attempts, outOfService}}]},
      {action: 'update', documentName: 'Actor', updates: [{_id: mechanic.id, 'system.stats.credits.value': funds - cost}]},
    ];
    if (success) operations.push({action: 'create', documentName: 'ActiveEffect', parent: kit,
      data: [activeEffectCreateData({name: workshopText('Modification'), transfer: true, changes, flags: {[scope]: {workshopMod: true}}})]});
    await applyBatch(operations);
    return result;
  });
}

export function buyKitAtReference(buyer, kit, price) {
  return queue(buyer, async () => {
    const funds = Number(buyer.system.stats?.credits?.value);
    if (!buyer.isOwner || !Number.isFinite(price) || price <= 0 || !Number.isFinite(funds) || funds < price) {
      throw workshopError('NotEnoughCredits');
    }
    const data = kitCargoData(kit, kit.uuid);
    data._id = foundry.utils.randomID();
    await applyBatch([
      {action: 'create', documentName: 'Item', parent: buyer, data: [data], keepId: true},
      {action: 'update', documentName: 'Actor', updates: [{_id: buyer.id, 'system.stats.credits.value': Math.round((funds - price) * 100) / 100}]},
    ]);
    const bought = buyer.items.get(data._id);
    if (!bought) throw workshopError('OperationRejected');
    return bought;
  });
}
