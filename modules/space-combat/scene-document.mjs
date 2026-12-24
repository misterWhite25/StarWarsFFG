import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {localizeSystem} from "../helpers/system-localization.mjs";
const scope=SYSTEM_ID;
const setting="spaceCombatSceneId";

export function registerCombatScene() {
  game.settings.register(scope,setting,{scope:"world",config:false,restricted:true,type:String,default:""});
}
export function combatScene() {
  const saved=game.scenes.get(game.settings.get(scope,setting));
  if(saved?.getFlag(scope,"spaceCombatScene"))return saved;
  return game.scenes.find(scene=>scene.getFlag(scope,"spaceCombatScene"));
}
export async function ensureCombatScene() {
  let scene=combatScene();
  if(!scene) {
    scene=await Scene.create({
      name:localizeSystem("SWFFG.UI.SpaceCombat.Title"),active:false,navigation:false,
      width:4000,height:3000,padding:0,tokenVision:false,
      background:{src:`${SYSTEM_PATH}/assets/space-combat/deep-space.webp`},
      grid:{type:CONST.GRID_TYPES.GRIDLESS},
      flags:{[SYSTEM_ID]:{spaceCombatScene:true}}
    },{renderSheet:false});
  }
  if(game.settings.get(scope,setting)!==scene.id)await game.settings.set(scope,setting,scene.id);
  return scene.id;
}
