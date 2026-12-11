import {isInventoryEquipment,isPossession,possessionUpdate,possessionData} from './inventory-location.js';
import {applyDocumentBatch} from './document-batch.mjs';

const transfersInProgress = new Set();

export async function transferInventoryEquipment(sheet, drag) {
  const destination = sheet.actor;
  const scene = drag.sceneId ? game.scenes.get(drag.sceneId) : game.scenes.current;
  const source = drag.tokenId ? scene?.tokens.get(drag.tokenId)?.actor : game.actors.get(drag.actorId);
  if (!sheet.isEditable || !destination.isOwner || destination.pack || !source?.isOwner || source.pack) return false;
  if (source.uuid === destination.uuid) return false;

  const item = source.items.get(drag.data?._id);
  if (!isInventoryEquipment(item)) throw Error(game.i18n.localize('SWFFG.UI.Equipment.ItemMissing'));
  if (transfersInProgress.has(item.uuid)) return false;
  transfersInProgress.add(item.uuid);
  try {
    const data = item.toObject();
    data._id = foundry.utils.randomID();
    const rejected = () => game.i18n.localize('SWFFG.UI.Equipment.TransferNotSaved');
    await applyDocumentBatch([
      {action: 'create', documentName: 'Item', parent: destination, data: [data], keepId: true, keepEmbeddedIds: true},
      {action: 'delete', documentName: 'Item', parent: source, ids: [item.id]},
    ], rejected);
    if (!destination.items.has(data._id) || source.items.has(item.id)) throw Error(rejected());
    return true;
  } finally {
    transfersInProgress.delete(item.uuid);
  }
}

const allowed=sheet=>sheet.isEditable&&sheet.actor.isOwner&&sheet.actor.verifyEditModeIsNotEnabled();
export async function moveInventoryEquipment(sheet,itemId,stored){
 if(!allowed(sheet))return false;
 const item=sheet.actor.items.get(itemId);
 if(!isInventoryEquipment(item))throw Error(game.i18n.localize("SWFFG.UI.Equipment.ItemMissing"));
 await item.update(possessionUpdate(stored));
 const current=sheet.actor.items.get(itemId);
 if(!current||isPossession(current)!==stored)throw Error(game.i18n.localize("SWFFG.UI.Equipment.InventoryMoveNotSaved"));
 // Foundry refreshes the actor sheet after this embedded Item update.
 // A second forced render resets the inventory view and can race with that refresh.
 return true;
}
export async function dropPossession(sheet,event,item) {
 if(!event.target?.closest?.('[data-possession-section]')||!isInventoryEquipment(item))return false;
 if(!allowed(sheet))return true;
 if(item.parent?.uuid===sheet.actor.uuid)await item.update(possessionUpdate(true));
 else {
  const data=item.toObject(false);data.effects=item.effects.map(effect=>effect.toObject());
  await sheet.actor.createEmbeddedDocuments('Item',[possessionData(data)]);
 }
 return true;
}
export function activateInventoryPossessions(sheet,root=sheet.element) {
 if(!['character','minion','rival','nemesis'].includes(sheet.actor.type))return;
 for(const row of root.querySelectorAll('.items-list > .item[data-item-id]')){
  const item=sheet.actor.items.get(row.dataset.itemId);if(!isInventoryEquipment(item)||!sheet.isEditable)continue;
  if(row.querySelector('.ffg-possession-toggle'))continue;
  const button=document.createElement('button');button.type='button';button.className='ffg-possession-toggle';
  const stored=isPossession(item);button.title=stored?game.i18n.localize("SWFFG.UI.Equipment.CarryEquipment"):game.i18n.localize("SWFFG.UI.Equipment.StorePossession");button.setAttribute('aria-label',button.title+' : '+item.name);
  const icon=document.createElement('i');icon.className=stored?'fa-solid fa-person-walking-luggage':'fa-solid fa-box-archive';icon.setAttribute('aria-hidden','true');button.append(icon);
  button.addEventListener('click',async event=>{event.preventDefault();event.stopPropagation();if(button.disabled)return;button.disabled=true;try{const current=sheet.actor.items.get(item.id);await moveInventoryEquipment(sheet,item.id,!isPossession(current));}catch(error){ui.notifications.error(error.message);}finally{button.disabled=false;}});
  button.addEventListener('dblclick',event=>event.stopPropagation());
  row.querySelector('.item-controls')?.prepend(button);
 }
 const add=root.querySelector('[data-possession-add]');if(!add)return;
 add.disabled=!sheet.isEditable;
 add.addEventListener('click',async event=>{
  event.preventDefault();event.stopPropagation();if(!allowed(sheet))return;
  const createBlank=async()=>{
   if(!allowed(sheet))return;
  const content=document.createElement('div');content.innerHTML=`<label>${game.i18n.localize("SWFFG.UI.Equipment.EquipmentType")}<select name="possession-type"><option value="weapon">${game.i18n.localize("SWFFG.UI.Equipment.Weapon")}</option><option value="armour">${game.i18n.localize("SWFFG.UI.Equipment.ArmorSingle")}</option><option value="gear">${game.i18n.localize("SWFFG.UI.Equipment.Gear")}</option></select></label><label>${game.i18n.localize("SWFFG.UI.Equipment.Name")}<input type="text" name="possession-name" value="${game.i18n.localize("SWFFG.UI.Equipment.NewPossession")}" required></label><p>${game.i18n.localize("SWFFG.UI.Equipment.PossessionHint")}</p>`;
  const choice=await foundry.applications.api.DialogV2.wait({classes:['starwarsffg','themed'],window:{title:game.i18n.localize("SWFFG.UI.Equipment.AddPossession")},position:{width:360},content,buttons:[{action:'create',label:game.i18n.localize("SWFFG.UI.Equipment.Add"),default:true,callback:(_event,button)=>({type:button.form.elements['possession-type'].value,name:button.form.elements['possession-name'].value.trim()})},{action:'cancel',label:game.i18n.localize("SWFFG.UI.Equipment.Cancel")}],close:()=>null,rejectClose:false});
  if(!choice||choice==='cancel'||!choice.name||!['weapon','armour','gear'].includes(choice.type)||!allowed(sheet))return;
  const [created]=await sheet.actor.createEmbeddedDocuments('Item',[possessionData({name:choice.name,type:choice.type,system:{quantity:{value:1}}})]);created?.sheet?.render(true);
  };
  const {openEquipmentPicker}=await import('./equipment-picker.mjs');
  if(await openEquipmentPicker(sheet,{type:'all',stored:true,createBlank}))return;
  await createBlank();
 });
}
