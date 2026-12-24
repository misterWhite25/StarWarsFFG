import { SYSTEM_ID } from "../system-id.mjs";
import {modes,movementMode,enabledMovementModes,setSceneMovementMode,battlemapMovementLimited,setSceneMovementLimit} from './ground-movement-state.mjs';

const panels=new Map();
const el=(tag,css,text)=>{const node=document.createElement(tag);if(css)node.className=css;if(text!==undefined)node.textContent=text;return node;};

function buildPanel(panel,state){
 const heading=el('header','pilotage-movement-heading'),title=el('h3','',game.i18n.localize('SWFFG.UI.Ground.MovementAndRanges'));
 const icon=el('i','fa-solid fa-person-walking');icon.setAttribute('aria-hidden','true');title.prepend(icon);heading.append(title);
 const switcher=el('div','pilotage-movement-switch');switcher.setAttribute('role','group');switcher.setAttribute('aria-label',game.i18n.localize('SWFFG.UI.Ground.SceneMovementMode'));
 state.choices=new Map();
 for(const value of ['narrative','battlemap','none']){
  const choice=el('button','',game.i18n.localize(value==='none'?'SWFFG.UI.Ground.Disabled':modes[value]));choice.type='button';choice.dataset.pilotageMovementMode=value;
  choice.addEventListener('click',async event=>{
   event.preventDefault();event.stopPropagation();
   const scene=globalThis.canvas?.scene;
   if(state.busy||!scene||canvas.loading||value===movementMode(scene))return;
   if(value!=='none'&&!enabledMovementModes().includes(value))return;
   state.busy=true;refreshPanel(panel,state);
   try{await setSceneMovementMode(scene,value);}catch(error){ui.notifications.warn(error.message);}
   finally{state.busy=false;if(panel.isConnected)refreshPanel(panel,state);}
  });
  state.choices.set(value,choice);switcher.append(choice);
 }
 state.note=el('p','pilotage-note',game.i18n.localize('SWFFG.UI.Ground.OpenSceneToChooseMode'));
 const limit=el('label','pilotage-movement-limit');limit.title=game.i18n.localize('SWFFG.UI.Ground.LimitMovementHint');
 state.limit=el('input');state.limit.type='checkbox';state.limit.dataset.pilotageMovementLimit='';
 state.limit.addEventListener('change',async event=>{
  event.stopPropagation();
  const scene=globalThis.canvas?.scene;
  if(state.busy||!scene||canvas.loading){refreshPanel(panel,state);return;}
  const limited=state.limit.checked;state.busy=true;state.limit.disabled=true;
  try{await setSceneMovementLimit(scene,limited);}catch(error){ui.notifications.warn(error.message);}
  finally{state.busy=false;if(panel.isConnected)refreshPanel(panel,state);}
 });
 limit.append(state.limit,el('span','',game.i18n.localize('SWFFG.UI.Ground.LimitMovement')));state.limitRow=limit;
 panel.append(heading,switcher,state.limitRow,state.note);
}

function refreshPanel(panel,state){
 if(!state.choices)buildPanel(panel,state);
 const scene=globalThis.canvas?.scene,enabled=enabledMovementModes(),mode=movementMode(scene),loading=!!state.loading;
 panel.hidden=enabled.length===0&&mode==='none';panel.setAttribute('aria-busy',String(state.busy));
 for(const [value,choice]of state.choices){
  const unavailable=value!=='none'&&!enabled.includes(value);
  choice.setAttribute('aria-pressed',String(value===mode));
  choice.disabled=!scene||loading||unavailable||value===mode;
  choice.setAttribute('aria-disabled',String(choice.disabled||state.busy));
  if(unavailable)choice.title=game.i18n.localize('SWFFG.UI.Ground.EnableModeInSettings');else choice.removeAttribute('title');
 }
 state.limitRow.hidden=mode!=='battlemap';state.limit.checked=battlemapMovementLimited(scene);state.limit.disabled=!scene||loading||state.busy;
 state.note.hidden=!!scene;
}

export function setupPilotageMovement(root){
 if(!game.user.isGM||root.querySelector('.pilotage-movement'))return;
 const views=root.querySelector('.pilotage-views-content');if(!views)return;
 const panel=el('section','pilotage-card pilotage-movement'),state={busy:false,loading:!!globalThis.canvas?.loading};panel.setAttribute('aria-label',game.i18n.localize('SWFFG.UI.Ground.MovementAndRanges'));
 views.append(panel);
 panels.set(panel,state);refreshPanel(panel,state);
}

function refreshPanels(){
 for(const [panel,state]of panels){if(!panel.isConnected){panels.delete(panel);continue;}refreshPanel(panel,state);}
}
Hooks.on('canvasReady',()=>{for(const state of panels.values())state.loading=false;refreshPanels();});
Hooks.on('canvasTearDown',()=>{for(const [panel,state]of panels){state.loading=true;if(panel.isConnected)refreshPanel(panel,state);}});
Hooks.on('updateScene',scene=>{if(scene.id===globalThis.canvas?.scene?.id)refreshPanels();});
for(const hook of ['createSetting','updateSetting'])Hooks.on(hook,setting=>{
 if(['enableNarrativeMovement','enableBattlemapMovement','groundMovementModesMigrated','groundMovementMode'].some(key=>setting.key===`${SYSTEM_ID}.`+key))refreshPanels();
});
