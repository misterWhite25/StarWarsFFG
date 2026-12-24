import { SYSTEM_ID } from "../system-id.mjs";
/** Canonical classification shared by directories and camp defaults. */
export function isNpcActor(actor){
  if(actor.type==='vehicle')return false;
  return actor.flags?.[SYSTEM_ID]?.npcDirectory??['minion','rival','nemesis'].includes(actor.type);
}
export function actorDirectoryGroup(actor){
  if(actor.type!=='vehicle')return isNpcActor(actor)?'npcs':'actors';
  const group=actor.flags?.[SYSTEM_ID]?.vehicleDirectory;
  return ['actors','npcs','vehicles'].includes(group)?group:(actor.getFlag?.(SYSTEM_ID,'vehicleInActors')??actor.flags?.[SYSTEM_ID]?.vehicleInActors)?'actors':'vehicles';
}
