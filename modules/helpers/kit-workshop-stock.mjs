import { SYSTEM_SOCKET } from "../system-id.mjs";
import {errorFromLocalization} from './system-localization.mjs';
import {installEquipmentKit, installVehicleKit, kitStockSource, stowedKitData, vehicleTarget, workshopError} from './kit-workshop.js';

const channel = SYSTEM_SOCKET;
const eventType = 'kitWorkshopStock';
const timeout = 30_000;
const queued = new Map();
const recent = new Map();
const waiting = new Map();

const activeOwner = (document, user) => document && !document.pack && document.testUserPermission(user, 'OWNER');
const authorityFor = stock => game.users.activeGM ?? game.users.getDesignatedUser(user =>
  user.active && activeOwner(stock?.parent, user));
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9]{16,32}$/.test(id);
const worldDocument = uuid => typeof uuid === 'string' && uuid.length <= 240
  && /^(?:Actor|Item|Scene)\.[a-zA-Z0-9.]+$/.test(uuid) ? fromUuidSync(uuid) : null;

async function execute(command, user) {
  const target = worldDocument(command.targetUuid);
  if (!user?.active || !activeOwner(target, user) || target.flags?.readonly
    || (target.documentName === 'Actor' ? target.type !== 'vehicle'
      : target.documentName !== 'Item' || !['weapon', 'shipweapon', 'armour'].includes(target.type))) {
    throw workshopError('Forbidden');
  }

  const stock = worldDocument(command.stockUuid);
  if (!stock || stock.documentName !== 'Item' || stock.parent?.documentName !== 'Actor'
      || !command.sourceUuid || kitStockSource(stock) !== command.sourceUuid) throw workshopError('StockMissing');
  const authorize = () => {
    if (command.expires < game.time.serverTime) throw workshopError('StockTimeout');
    if (authorityFor(stock)?.id !== game.user.id) throw workshopError('StockAuthorityChanged');
    if (!activeOwner(stock.parent, user) || !activeOwner(target, user) || target.pack || target.flags?.readonly) {
      throw workshopError('Forbidden');
    }
    if (!activeOwner(target, game.user)) throw workshopError('StockGMRequired');
  };
  authorize();
  const source = stowedKitData(stock) ?? await fromUuid(command.sourceUuid);
  if (!source) throw workshopError('StockMissing');
  if (vehicleTarget(target)) {
    await installVehicleKit(target, source, {
      stock, sourceUuid: command.sourceUuid, reviewed: command.reviewed === true,
      arc: command.arc, replaceId: command.replaceId, combined: command.combined === true, authorize,
    });
  } else {
    await installEquipmentKit(target, source, stock, command.reviewed === true, command.sourceUuid, {authorize});
  }
}

function processRequest(command, user) {
  const key = user?.id + ':' + command.id;
  const previous = queued.get(key) ?? recent.get(key);
  if (previous) return previous;
  const task = execute(command, user).then(() => ({ok: true}), error => {
    if (!error.localization) console.error('Star Wars FFG | Kit workshop', error);
    return {ok: false, error: error.localization ?? workshopError('OperationRejected').localization};
  }).then(result => {
    queued.delete(key);
    recent.set(key, result);
    if (recent.size > 200) recent.delete(recent.keys().next().value);
    return result;
  });
  queued.set(key, task);
  return task;
}

export function registerKitStockRequests() {
  game.socket.on(channel, async (message, senderId) => {
    if (message?.eventType !== eventType || message.recipient !== game.user.id || !validId(message.id)) return;
    if (message.action === 'result') {
      const current = waiting.get(message.id);
      if (current?.authorityId === senderId) current.finish(message);
      return;
    }
    if (message.action !== 'install' || !Number.isFinite(message.expires) || message.expires < game.time.serverTime) return;

    // Foundry provides the sender from the socket session. A supplied user ID is never used.
    const user = game.users.get(senderId);
    if (!user?.active) return;
    const result = await processRequest(message, user);
    game.socket.emit(channel, {eventType, action: 'result', recipient: senderId, id: message.id, ...result},
      {recipients: [senderId]});
  });
}

/** Only the designated client writes a stocked installation, including the GM's own requests. */
export async function requestStockInstallation(target, stock, options) {
  const authority = authorityFor(stock);
  if (!authority) throw workshopError('StockGMRequired');
  const command = {
    eventType, action: 'install', recipient: authority.id,
    id: foundry.utils.randomID(), expires: game.time.serverTime + timeout,
    targetUuid: target.uuid, stockUuid: stock.uuid, sourceUuid: options.sourceUuid,
    reviewed: options.reviewed === true, arc: options.arc, replaceId: options.replaceId, combined: options.combined === true,
  };
  const result = authority.id === game.user.id ? await processRequest(command, game.user) : await new Promise((resolve, reject) => {
    if (game.socket.connected === false) {
      reject(workshopError('StockAuthorityChanged'));
      return;
    }
    const timer = setTimeout(() => {
      waiting.delete(command.id);
      reject(workshopError('StockTimeout'));
    }, timeout);
    waiting.set(command.id, {
      authorityId: authority.id,
      finish(message) {
        clearTimeout(timer);
        waiting.delete(command.id);
        resolve(message);
      },
    });
    try {
      game.socket.emit(channel, command, {recipients: [authority.id]});
    } catch (error) {
      clearTimeout(timer);
      waiting.delete(command.id);
      reject(error);
    }
  });
  if (!result.ok) throw errorFromLocalization(result.error, workshopError('OperationRejected').message);
}
