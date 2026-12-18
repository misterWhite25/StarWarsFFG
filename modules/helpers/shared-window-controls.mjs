const pendingModes=new WeakSet(),pendingOwners=new WeakSet();

function bindControls(section,toggle,select,inline=false){
  const change=async(mode,value)=>{
    const pending=mode?pendingModes:pendingOwners;
    pending.add(section);
    toggle.disabled=select.disabled=true;
    const config=section.configuration;
    try{
      if(mode)await (inline?config.onModeChange(value,{inline:true}):config.onModeChange(value));
      else await config.onOwnerChange(value);
    }catch(error){select.ownerSignature=null;ui.notifications.warn(error.message);}
    finally{pending.delete(section);section.configuration.refresh();}
  };
  if(inline)toggle.addEventListener('click',()=>change(true,!section.configuration.shared));
  else toggle.addEventListener('change',()=>change(true,toggle.checked));
  select.addEventListener('change',()=>change(false,select.value));
}

function updateOwners(select,config){
  const users=game.users.filter(user=>user.active).sort((a,b)=>a.name.localeCompare(b.name));
  const options=users.map(user=>[user.id,user.name]);
  const selected=users.some(user=>user.id===config.ownerId)?config.ownerId:'';
  if(!selected)options.unshift(['',game.i18n.localize('SWFFG.UI.Interface.AssignOnOpen')]);
  // Camera movement must not replace the options while the GM is choosing a player.
  const signature=JSON.stringify([config.ownerId,options]);
  if(select.ownerSignature===signature)return;
  select.ownerSignature=signature;
  select.replaceChildren(...options.map(([id,name])=>{
    const option=document.createElement('option');
    option.value=id;option.textContent=name;option.disabled=!id;
    return option;
  }));
  select.value=selected;
}

function renderInline(kind,config,element){
  const content=element?.querySelector('.window-content');
  if(!content)return;
  let section=element.querySelector('.ffg-window-sharing');
  if(!section){
    section=document.createElement('div');
    section.className='ffg-window-sharing';
    section.dataset.sharedWindowKind=kind;
    section.innerHTML='<button type="button"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i><span></span></button><label><span></span><select></select></label>';
    bindControls(section,section.querySelector('button'),section.querySelector('select'),true);
    const toolbar=content.querySelector('[data-window-sharing]');
    if(toolbar)toolbar.append(section);
    else content.before(section);
  }
  section.configuration=config;
  const toggle=section.querySelector('button'),select=section.querySelector('select');
  const pending=pendingModes.has(section)||pendingOwners.has(section);
  toggle.disabled=pending;
  toggle.setAttribute('aria-pressed',String(config.shared));
  toggle.querySelector('span').textContent=game.i18n.localize(config.shared?'SWFFG.UI.Interface.SharingOn':'SWFFG.UI.Interface.SharingOff');
  section.querySelector('label').hidden=!config.shared;
  section.querySelector('label span').textContent=game.i18n.localize(kind==='map'?'SWFFG.VehicleLogbook.Navigator':'SWFFG.UI.Interface.Owner');
  select.setAttribute('aria-label',config.ownerAria);
  select.disabled=pending||!config.shared||!config.open;
  if(config.shared)updateOwners(select,config);
}

/** The tool window and Pilotage MJ use the same world mode and authority. */
export function renderSharedWindowControls(kind,config,dialog){
  if(!game.user.isGM)return;
  if(config.element)renderInline(kind,config,config.element);
  const views=(dialog??ui.ffgPilotage)?.element?.querySelector('.pilotage-views-content');
  if(!views)return;
  let group=views.querySelector('.pilotage-shared-windows');
  if(!group){
    group=document.createElement('div');group.className='pilotage-shared-windows';
    const hint=document.createElement('p');hint.className='pilotage-shared-hint';
    hint.textContent=game.i18n.localize("SWFFG.UI.Interface.SharedModeChangeHint");
    group.append(hint);
    views.prepend(group);
  }
  let section=group.querySelector('.pilotage-'+kind+'-controls');
  if(!section){
    section=document.createElement('section');
    section.className='pilotage-shared-window pilotage-'+kind+'-controls';
    section.innerHTML=`<div class="pilotage-shared-heading"><h3></h3><label><input type="checkbox"> ${game.i18n.localize("SWFFG.UI.Interface.SharedView")}</label></div><div class="pilotage-shared-owner"><span></span><select></select><span class="pilotage-shared-status" role="status"></span></div>`;
    section.dataset.sharedWindowKind=kind;
    const order={map:0,market:1,journal:2};
    const next=[...group.querySelectorAll('.pilotage-shared-window')].find(node=>(order[node.dataset.sharedWindowKind]??99)>(order[kind]??99));
    group.insertBefore(section,next??group.querySelector('.pilotage-shared-hint'));
    section.querySelector('input').setAttribute('data-'+kind+'-shared','');
    bindControls(section,section.querySelector('input'),section.querySelector('select'));
  }
  section.configuration=config;
  section.querySelector('h3').textContent=config.title;
  const toggle=section.querySelector('input');
  toggle.setAttribute('aria-label',game.i18n.format("SWFFG.UI.Interface.NamedSharedView",{title:config.title}));
  toggle.checked=config.shared;toggle.disabled=pendingModes.has(section);
  const owner=section.querySelector('.pilotage-shared-owner');
  owner.querySelector('span').textContent=config.ownerLabel;
  owner.classList.toggle('pilotage-map-navigator',kind==='map');
  const select=owner.querySelector('select');
  select.setAttribute('aria-label',config.ownerAria);
  const status=owner.querySelector('.pilotage-shared-status');
  const canPreassign=kind==='map'||kind==='market'||kind==='trombinoscope';
  select.hidden=!config.shared||(!config.open&&!canPreassign);
  status.hidden=!select.hidden;
  select.disabled=select.hidden||pendingModes.has(section)||pendingOwners.has(section);
  status.textContent=select.hidden?(config.shared?game.i18n.localize("SWFFG.UI.Interface.AssignOnOpen"):game.i18n.localize("SWFFG.UI.Interface.IndividualUse")):'';
  if(!select.hidden)updateOwners(select,config);
}
