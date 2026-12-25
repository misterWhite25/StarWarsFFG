import { SYSTEM_ID as scope } from "../system-id.mjs";
import {skillLabel, groupedSkills} from './skill-groups.mjs';
import {sceneModifiers, addPilotageModifier, retractSceneDie} from './pilotage-mj.js';
import {modifierTotals, skillKey as canonicalSkill} from './pilotage-core.js';
import {prepareSceneRoll, talentReferencesHtml, forcePowerReferencesHtml, replaceReferenceContent, loadCombatReference} from './npc-command.mjs';
import {isCarriedEquipment} from './inventory-location.js';
import {npcSkillVisible} from './npc-command-data.mjs';

const label = key => game.i18n.localize('SWFFG.' + key);
const tr = (key, data) => game.i18n.format('SWFFG.UI.ScenePilotage.' + key, data ?? {});
const esc = value => foundry.utils.escapeHTML(String(value));
const skills = new Map(), badges = new Map();
const dice = ['boost','setback'];
let panel, enabled = false, closedFor = null, openTimer, frame, dirty = false, busy = false;
let changes = Promise.resolve();
let selection = '', undo;
const selected = () => canvas.tokens.controlled.map(t => t.document)
  .filter(t => ['character','rival','nemesis','minion'].includes(t.actor?.type));
const keyOf = tokens => tokens.map(t => t.uuid).join('|');
const pinnedCombat = ['Brawl','Gunnery'];
function isCombat(actor,key) {
  const skill=actor.system.skills[key];
  return skill?.type==='Combat' || skill?.combat===true || pinnedCombat.includes(canonicalSkill(key));
}
const savedFavorites = actor => game.user.getFlag(scope,'sceneFavorites')?.[actor.id] ?? [];
function favorites(actor, keys) {
  const pinned=pinnedCombat.map(name=>keys.find(key=>canonicalSkill(key)===name)).filter(Boolean);
  return [...pinned,...savedFavorites(actor).filter(key=>keys.includes(key) && !isCombat(actor,key))];
}
const isPlayer = actor => actor.type === 'character' || actor.hasPlayerOwner;
const canRequest = actor => game.users.some(u => !u.isGM && u.active && actor.testUserPermission(u,'OWNER'));
const die = key => '<i class="sp-die '+key+'"></i>';

function counter(key, title, value, minus, max = '') {
  return `<div class="sp-counter" role="group" aria-label="${esc(title)}" title="${esc(title)}">
    <button data-minus="${key}" aria-label="- ${title}" ${minus?'':'disabled'}>-</button>
    <div><span>${dice.includes(key)?die(key):esc(title)+'&nbsp;:'}</span><b>${value}${max}</b></div>
    <button data-plus="${key}" aria-label="+ ${title}">+</button>
  </div>`;
}

function actorActions(token,counters) {
  const {actor} = token;
  const stats = actor.system.stats;
  const resources = ['wounds','strain'].filter(k => stats[k] && (k==='wounds'||Number(stats[k].max)>0))
    .map(k => counter(k,label(k==='wounds'?'Wounds':'Strain'),Number(stats[k].value)||0,Number(stats[k].value)>0,'/'+Number(stats[k].max||0)));
  const visible = Object.keys(actor.system.skills??{}).filter(k => actor.system.skills[k]?.characteristic && npcSkillVisible(actor,k));
  const groups = groupedSkills(visible,()=>actor);
  const keys = groups.flatMap(group=>group.options.map(option=>option.key));
  const fav = favorites(actor,keys);
  const current = keys.includes(skills.get(actor.id)) ? skills.get(actor.id) : fav[0] ?? keys.find(k=>k==='Perception') ?? keys[0];
  const request = canRequest(actor);
  const favorite = fav.includes(current);
  const weapons = [...actor.items].filter(i => i.type==='weapon' && isCarriedEquipment(i));
  const options = groups.map(group=>`<optgroup label="${esc(group.label)}">${group.options.map(({key,text})=>
    `<option value="${esc(key)}" ${key===current?'selected':''}>${esc(text)}</option>`).join('')}</optgroup>`).join('');
  const references = talentReferencesHtml(actor) + forcePowerReferencesHtml(actor);
  const rows = resources.length===1 ? [[...counters,...resources]] : [counters,resources];
  return `${rows.filter(row=>row.length).map(row=>`<div class="sp-row sp-stats">${row.join('')}</div>`).join('')}
    ${current?`<div class="sp-row sp-roll">
      <select aria-label="${label('ItemsSkill')}">${options}</select>
      ${isCombat(actor,current)?'':`<button data-favorite title="${tr(favorite?'Unfavorite':'Favorite')}" aria-pressed="${favorite}"><i class="fa-${favorite?'solid':'regular'} fa-star"></i></button>`}
      ${request?`<button class="sp-primary" data-roll data-request="true">${tr('Request')}</button>`:''}
      <button class="sp-d20${request?'':' sp-primary'}" ${request?'data-gm':'data-roll data-request="false"'}
        title="${tr(request?'RollAsGM':'Prepare')}" aria-label="${tr(request?'RollAsGM':'Prepare')}">
        <i class="fa-solid fa-dice-d20" aria-hidden="true"></i>
      </button>
    </div>`:''}
    ${fav.length || weapons.length?`<div class="sp-list">
      ${fav.map(k=>`<button data-request="${request}" data-skill="${esc(k)}"><i class="fa-solid fa-star"></i>${esc(skillLabel(actor,k))}</button>`).join('')}
      ${weapons.map(i=>`<button data-weapon="${i.id}" title="${tr('RollAsGM')}"><i class="fa-solid fa-crosshairs" aria-hidden="true"></i>${esc(i.name)}</button>`).join('')}
    </div>`:''}
    ${references ? `<div class="sp-references">${references}</div>` : ''}`;
}

function panelBlocked() {
  return !selection || closedFor===selection || openTimer!=null || canvas.activeLayer!==canvas.tokens || Boolean(canvas.tokens.hud?.rendered);
}

function cancelOpening() {
  clearTimeout(openTimer);
  openTimer=null;
}

function renderPanel(tokens, modifiers) {
  const id = keyOf(tokens);
  if (selection !== id) {
    selection = id;
    if (closedFor !== id) closedFor = null;
    undo = null;
    panel.scrollTop = 0;
  }
  panel.hidden = panelBlocked();
  if (panel.hidden) return;
  const [first] = tokens, group = tokens.length>1;
  const pending = tokens.map(t => (modifiers.get(t.uuid) ?? []).filter(e=>e.sceneQuick && e.author===game.user.id));
  const totals = pending.map(modifierTotals);
  const showUndo = undo && pending.some((entries,i)=>entries.some(e=>e.id===undo.ids.get(tokens[i].uuid)));
  const counters = dice.map(key=>{
    const values=totals.map(t=>t[key]);
    const min = Math.min(...values), max = Math.max(...values);
    return counter(key,label(key==='boost'?'DiceBoost':'DiceSetback'),min===max?min:min+' - '+max,max>0);
  });
  const html = `<div class="sp-head">
    <small>${group?'×'+tokens.length:isPlayer(first.actor)?tr('PC'):label('UI.Pilotage.NPCs')}</small>
    <span class="sp-name">${group?tr('Selected',{count:tokens.length}):esc(first.name)}</span>
    <span class="sp-caption">${tr('Next')}</span>
    <button data-undo title="${tr('Undo')}" aria-label="${tr('Undo')}" ${showUndo?'':'hidden'}><i class="fa-solid fa-rotate-left"></i></button>
    <button data-close aria-label="${label('ButtonClose')}"><i class="fa-solid fa-xmark"></i></button>
    </div>
    ${group?`<div class="sp-row">${counters.join('')}</div><p>${tr('Group')}</p>`:actorActions(first,counters)}`;
  if (panel._html !== html || panel._selection !== id) {
    replaceReferenceContent(panel, html, panel._selection !== id);
    panel._selection = id;
    panel._html = html;
  }
}

async function changeDice(tokens, key, adding, rollback) {
  const ids = new Map();
  const results = await Promise.allSettled(tokens.map(async token=>{
    if (adding) {
      const entry=await addPilotageModifier(token.uuid,{boost:0,setback:0,[key]:1,sceneQuick:true});
      ids.set(token.uuid,entry.id);
    } else if (!rollback || rollback.ids.has(token.uuid)) {
      await retractSceneDie(token.uuid,key,rollback?.ids.get(token.uuid));
    }
  }));
  if (keyOf(tokens)===selection) undo = adding ? {key,ids} : null;
  const failed = tokens.filter((_,i)=>results[i].status==='rejected');
  if (failed.length) throw Error(tr('Partial',{names:failed.map(t=>t.name).join(', ')}));
}

async function openSceneRoll(token,kind,key) {
  const builder=await prepareSceneRoll(token,kind,key);
  if (!builder) return;
  builder._onSceneRollPosted=()=>{
    if (panel && selection===token.uuid) {
      closedFor=selection;
      panel.hidden=true;
    }
  };
}

async function act(button, tokens) {
  const {actor,uuid} = tokens[0], data = button.dataset;
  if ('undo' in data) {
    if (undo && keyOf(tokens)===selection) await changeDice(tokens,undo.key,false,undo);
    return;
  }
  const key = data.plus ?? data.minus;
  if (dice.includes(key)) return changeDice(tokens,key,Boolean(data.plus));
  if (tokens.length!==1) return;
  if (key==='wounds'||key==='strain') {
    const value = Number(actor.system.stats[key].value)||0;
    return actor.update({['system.stats.'+key+'.value']:Math.max(0,value+(data.plus?1:-1))});
  }
  if (data.weapon) return openSceneRoll(tokens[0],'weapon',data.weapon);
  if (!('skill' in data || 'roll' in data || 'gm' in data || 'favorite' in data)) return;
  const skillKey = data.skill ?? panel.querySelector('select')?.value;
  if (!skillKey) return;
  if ('favorite' in data) {
    if (isCombat(actor,skillKey)) return;
    const keys = savedFavorites(actor);
    skills.set(actor.id,skillKey);
    return game.user.setFlag(scope,'sceneFavorites.'+actor.id,keys.includes(skillKey)?keys.filter(k=>k!==skillKey):[...keys,skillKey]);
  }
  if ('gm' in data || data.request==='false') return openSceneRoll(tokens[0],'skill',skillKey);
  const api = game.ffg.rollRequests;
  const user = await api.choosePlayer(actor);
  if (!user || !enabled || keyOf(selected())!==keyOf(tokens)) return;
  await api.send({skillKey,title:game.i18n.format('SWFFG.UI.RollRequests.SkillRequest',{skill:skillLabel(actor,skillKey)}),
    recipients:[{userId:user.id,actorUuid:actor.uuid,tokenUuid:uuid}]});
  ui.notifications.info(tr('Sent',{name:user.name}));
}

function createPanel() {
  panel = document.createElement('section');
  panel.id = 'ffg-scene-pilotage';
  panel.hidden = true;
  panel.setAttribute('aria-label',tr('Toggle'));
  document.body.append(panel);
  panel.addEventListener('toggle', async event => {
    const detail = event.target;
    if (!detail.open || !detail.dataset.npcDetail) return;
    const tokens = selected();
    if (!enabled || !game.user.isGM || tokens.length !== 1 || keyOf(tokens) !== selection) return;
    try {
      await loadCombatReference(detail, tokens[0].actor);
    } catch (error) {
      ui.notifications.warn(error.message);
    }
  }, true);
  panel.addEventListener('change',event=>{
    const tokens = selected();
    if (tokens.length===1 && keyOf(tokens)===selection && event.target.matches('select')) {
      skills.set(tokens[0].actor.id,event.target.value);
      refresh();
    }
  });
  panel.addEventListener('click',async event=>{
    const button = event.target.closest('button');
    if (!button || !enabled || !game.user.isGM || busy) return;
    if (button.hasAttribute('data-close')) {closedFor=selection;panel.hidden=true;return;}
    const tokens=selected();
    if (!tokens.length || keyOf(tokens)!==selection) return;
    // Serialize quick taps so each resource update sees the previous value.
    if ('plus' in button.dataset || 'minus' in button.dataset || 'undo' in button.dataset) {
      changes=changes.then(async()=>{
        if (enabled && game.user.isGM && tokens.every(t=>canvas.scene?.tokens.get(t.id)===t)) await act(button,tokens);
      }).catch(error=>ui.notifications.warn(error.message)).finally(refresh);
      return;
    }
    busy=true;
    try {
      await changes;
      if(enabled && keyOf(selected())===keyOf(tokens)) await act(button,tokens);
    }
    catch(error) {ui.notifications.warn(error.message);}
    finally {busy=false;refresh();}
  });
  panel.addEventListener('wheel',event=>event.stopPropagation(),{passive:true});
}

function refreshBadges(modifiers) {
  const seen=new Set();
  for (const token of canvas.tokens.placeables) {
    const entries = modifiers.get(token.document.uuid);
    if (!entries?.length) continue;
    seen.add(token);
    const badge = badges.get(token) ?? document.createElement('div');
    if (!badges.has(token)) {
      badge.className='ffg-scene-dice';
      document.body.append(badge);
      badges.set(token,badge);
    }
    const totals = modifierTotals(entries);
    const markup = dice.map(key=>totals[key]?die(key)+totals[key]:'').join('');
    if (badge._markup !== markup) {
      badge.innerHTML = markup;
      badge._markup = markup;
      badge.setAttribute('aria-label',tr('Pending'));
    }
  }
  for(const [token,badge] of badges) if(!seen.has(token)){badge.remove();badges.delete(token);}
}

function rect(token) {
  const {x,y}=canvas.stage.toGlobal(token.center);
  const w=token.w*canvas.stage.scale.x/2, h=token.h*canvas.stage.scale.y/2;
  return {x,y,left:x-w,right:x+w,top:y-h,bottom:y+h};
}

function position() {
  for (const [token,badge] of badges) {
    const r=rect(token);
    badge.hidden=!token.visible;
    badge.style.left=r.x+'px';
    badge.style.top=r.top+'px';
  }
  if (panelBlocked()) {
    panel.hidden=true;
    return;
  }
  const anchor=selected().at(-1)?.object;
  if (!anchor) {panel.hidden=true;return;}
  const r=rect(anchor);
  const sidebar=document.querySelector('#sidebar-content.expanded')?.getBoundingClientRect();
  const right=sidebar?.left||innerWidth;
  panel.hidden=r.left>right||r.right<0||r.top>innerHeight||r.bottom<0;
  if(panel.hidden)return;
  // The hotbar can use two rows or a scaled interface.
  const hotbar = document.getElementById('hotbar')?.getBoundingClientRect();
  const bottom = hotbar?.height ? Math.min(innerHeight, hotbar.top) - 8 : innerHeight - 8;
  panel.style.maxHeight = Math.max(0, bottom - 8) + 'px';
  // Anchor the top edge using the expanded footprint, even above or beside
  // a token. Opening a reference only changes the visible height below it.
  const w = panel.offsetWidth;
  const list = panel.querySelector('.sp-references');
  const reserve = list ? Math.max(0, parseFloat(getComputedStyle(list).maxHeight) - list.getBoundingClientRect().height) : 0;
  const fullHeight = Math.min(Math.ceil(panel.getBoundingClientRect().height + reserve), bottom - 8);
  const boxes=canvas.tokens.placeables.filter(t=>t.visible).map(rect);
  const gap=12, above=r.top-fullHeight-24, below=r.bottom+gap, left=r.left-gap-w, side=r.right+gap;
  const candidates=[[r.x-w/2,below],[r.x-w/2,above],[side,r.y-fullHeight/2],[left,r.y-fullHeight/2],[left,below],[side,below],[left,above],[side,above]];
  let best=Infinity, bestLeft, bestTop;
  for (const [x,y] of candidates) {
    const l=Math.max(8,Math.min(right-w-8, Math.max(100,x))), t=Math.max(8,Math.min(bottom-fullHeight,y));
    let score=Math.abs(x-l)+Math.abs(y-t);
    for(const box of boxes) if(box.left<l+w && box.right>l && box.top-20<t+fullHeight && box.bottom>t) score+=box.x===r.x&&box.y===r.y?10000:1000;
    if(score>=best)continue;
    best=score;
    bestLeft=l;
    bestTop=t;
    if (!score) break;
  }
  panel.style.left=Math.round(bestLeft)+'px';
  panel.style.top=Math.round(bestTop)+'px';
}

function schedule(rebuild) {
  if (!enabled || !game.user?.isGM || !canvas.ready) return;
  dirty ||= rebuild;
  frame ??= requestAnimationFrame(()=>{
    frame=null;
    if (!enabled || !canvas.ready) return;
    if (!panel) createPanel();
    if (dirty) {
      dirty=false;
      const modifiers = sceneModifiers(canvas.tokens.placeables);
      refreshBadges(modifiers);
      renderPanel(selected(),modifiers);
    }
    position();
  });
}
function refresh(){schedule(true);}
function teardown() {
  cancelAnimationFrame(frame);
  frame=null;
  panel?.remove();
  panel=null;
  for(const badge of badges.values())badge.remove();
  badges.clear();
  selection='';
  closedFor=null;
  cancelOpening();
  undo=null;
}
function syncMode() {
  enabled=game.user.isGM && Boolean(game.user.getFlag(scope,'scenePilotage'));
  const checkbox=document.querySelector('.ffg-pilotage-settings [data-scene-pilotage]');
  if(checkbox) checkbox.checked=enabled;
  if(enabled)refresh();else teardown();
}

export function setupScenePilotageToggle(root) {
  if (!game.user.isGM || root.querySelector('[data-scene-pilotage]')) return;
  const row=document.createElement('label');
  row.className='pilotage-card sp-toggle';
  const checkbox=document.createElement('input');
  checkbox.type='checkbox';
  checkbox.dataset.scenePilotage='';
  checkbox.checked=Boolean(game.user.getFlag(scope,'scenePilotage'));
  checkbox.addEventListener('change',async()=>{
    checkbox.disabled=true;
    try {
      if(game.user.isGM) await game.user.setFlag(scope,'scenePilotage',checkbox.checked);
    } catch(error) {
      ui.notifications.warn(error.message);
    } finally {
      checkbox.disabled=false;
      syncMode();
    }
  });
  row.append(checkbox,document.createTextNode(tr('Toggle')));
  root.append(row);
}

Hooks.once('ready',()=>{
  if (!game.user.isGM) return;
  syncMode();
  Hooks.on('renderSceneControls',refresh);
  Hooks.on('updateUser',user=>{
    if(user.id===game.user.id && enabled!==Boolean(user.getFlag(scope,'scenePilotage')))syncMode();
  });
  for(const hook of ['canvasReady','controlToken','createToken','deleteToken','updateToken','updateActor','createItem','updateItem','deleteItem','userConnected','renderTokenHUD','closeTokenHUD','collapseSidebar'])Hooks.on(hook,refresh);
  Hooks.on('canvasPan',()=>schedule(false));
  Hooks.on('refreshToken',(_token,flags)=>{if(flags?.refreshPosition)schedule(false);});
  Hooks.on('canvasTearDown',teardown);
  // Wait only for a potential double-click. Selection itself stays immediate.
  Hooks.on('ffgPilotageSceneTokenSelected',token=>{
    if (!enabled) return;
    cancelOpening();
    closedFor=null;
    if (selection!==token.uuid || !panel || panel.hidden) {
      const delay=foundry.canvas.interaction.MouseInteractionManager.DOUBLE_CLICK_TIME_MS;
      openTimer=setTimeout(()=>{openTimer=null;refresh();},delay+1);
    }
    refresh();
  });
  Hooks.on('ffgPilotageSceneTokenDoubleClicked',()=>{
    if (!enabled) return;
    cancelOpening();
    closedFor=keyOf(selected());
    if (panel) panel.hidden=true;
    refresh();
  });
  // Respect the core option that retains selection when clicking empty space.
  window.addEventListener('pointerdown',event=>{
    if (!enabled || !canvas.ready || event.button!==0 || event.target!==canvas.app?.view || canvas.activeLayer!==canvas.tokens) return;
    if (canvas.tokens.hover) return;
    cancelOpening();
    closedFor=keyOf(selected());
    refresh();
  });
  window.addEventListener('resize',refresh);
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape' && enabled && panel && (!panel.hidden || openTimer!=null) && (event.target===document.body || event.target===canvas.app?.view || panel.contains(event.target))){
      cancelOpening();
      closedFor=keyOf(selected());panel.hidden=true;
    }
  });
});
