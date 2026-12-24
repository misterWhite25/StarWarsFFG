import { SYSTEM_PATH } from "../system-id.mjs";
/** Group inventory shares the homestead schema and sheet without becoming a character. */
export const GROUP_INVENTORY_ICON = `${SYSTEM_PATH}/images/defaults/actors/groupinventory.svg`;
export const isHomesteadType=type=>type==='homestead'||type==='groupinventory';
export const actorSheetType=type=>type==='groupinventory'?'homestead':type;

export const supportsVehiclePlan = actor => actor?.type === 'vehicle' && Number(actor.system?.stats?.silhouette?.value) >= 4;
