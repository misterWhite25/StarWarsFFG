import {isHomesteadType} from './actor-types.mjs';
const resourceFields = {
  cost: 'cost.value',
  quantity: 'consumables.value',
  duration: 'consumables.duration',
};

function resourcePath(system, path) {
  const legacyPath = 'stats.' + path;
  // Older sheets saved individual resources inside stats. Keep those values authoritative.
  return foundry.utils.getProperty(system, legacyPath) == null ? path : legacyPath;
}

export function homesteadResources(system) {
  return Object.fromEntries(Object.entries(resourceFields).map(([field, path]) =>
    [field, foundry.utils.getProperty(system, resourcePath(system, path))]));
}

export function canEditHomesteadDetails(sheet) {
  return sheet.isEditable && sheet.actor.isOwner
    && (sheet.actor.type === 'groupinventory' || Boolean(sheet._manualEditMode));
}

export function homesteadFieldUpdate(name, value, system) {
  if (name === 'name') {
    const text = String(value).trim();
    if (!text) throw Error(game.i18n.localize('SWFFG.UI.Equipment.EmptyName'));
    return {name: text};
  }

  const path = name.replace(/^data\./, '');
  if (!Object.values(resourceFields).includes(path)) return null;
  const target = 'system.' + resourcePath(system, path);
  if (path === resourceFields.duration) return {[target]: String(value)};

  const number = Number(value);
  if (value === '' || !Number.isFinite(number) || number < 0) {
    throw Error(game.i18n.localize('SWFFG.UI.Equipment.NonnegativeValue'));
  }
  return {[target]: number};
}

export function activateHomesteadFields(sheet) {
  if (!isHomesteadType(sheet.actor.type)) return;
  const fields = ['name', ...Object.values(resourceFields).map(path => 'data.' + path)];
  const selector = fields.map(name => 'input[name="' + name + '"]').join(', ');
  for (const input of sheet.element.querySelectorAll(selector)) {
    input.addEventListener('change', async event => {
      event.stopImmediatePropagation();
      if (!canEditHomesteadDetails(sheet)) return;
      try {
        const update = homesteadFieldUpdate(input.name, input.value, sheet.actor._source.system);
        if (update) await sheet.actor.update(update);
      } catch (error) {
        ui.notifications.warn(error.message);
        sheet.render();
      }
    });
  }
}

// Replace only the old untranslated default name; custom property names are preserved.
export async function translateLegacyHomesteads(game){
  if(!game.user.isGM)return;
  const primary=Array.from(game.users).filter(user=>user.active&&user.isGM).sort((a,b)=>a.id.localeCompare(b.id))[0];
  if(primary?.id!==game.user.id)return;
  for(const actor of game.actors){
    if(actor.type!=='homestead')continue;
    const update={};
    if(game.i18n.lang==='fr'&&actor.name==='Homestead (Translate)')update.name=game.i18n.localize('TYPES.Actor.homestead');
    if(!actor.img||actor.img==='icons/svg/mystery-man.svg')update.img='icons/svg/city.svg';
    if(actor.prototypeToken?.texture?.src==='icons/svg/mystery-man.svg')update['prototypeToken.texture.src']='icons/svg/city.svg';
    if(Object.keys(update).length)await actor.update(update);
  }
}
if(globalThis.Hooks)Hooks.once('ready',()=>translateLegacyHomesteads(game).catch(error=>ui.notifications.warn(error.message)));
