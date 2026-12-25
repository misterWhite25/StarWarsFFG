import { SYSTEM_ID } from "../system-id.mjs";
/** Display records share read-only item data instead of serializing entire embedded trees. */
export function actorSheetContext(sheet){
  const editable=sheet.isEditable;
  return {cssClass:editable?'editable':'locked',editable,document:sheet.actor,limited:sheet.actor.limited,options:sheet.options,owner:sheet.actor.isOwner,title:sheet.title};
}
export function actorSheetData(actor, {editMode = false} = {}){
  const copy=value=>foundry.utils.deepClone(value);
  const data={};
  for(const key of ['name','type','img','flags','ownership','folder','sort','prototypeToken','_stats'])if(actor[key]!==undefined)data[key]=copy(actor[key]);
  data._id=actor.id??actor._id;
  data.system=actor.system.toObject?actor.system.toObject(false):copy(actor.system);
  if (editMode) {
    // Use base values for editing, with the localized labels from preparation.
    const source = actor._source.system;
    for (const key of ['characteristics', 'skills']) {
      if (!source[key]) continue;
      const prepared = data.system[key];
      const fields = key === 'skills'
        ? foundry.utils.mergeObject(copy(CONFIG.FFG.skills), copy(source.skills))
        : copy(source[key]);
      for (const [id, field] of Object.entries(fields)) {
        field.label = prepared?.[id]?.label || game.i18n.localize(field.label || id);
      }
      data.system[key] = fields;
    }
    if (actor.flags?.[SYSTEM_ID]?.automaticStats?.enabled) data.system.stats = copy(actor.system.stats);
    else if (source.stats) data.system.stats = copy(source.stats);
  }
  data.items=Array.from(actor.items,item=>({_id:item.id??item._id,id:item.id??item._id,name:item.name,type:item.type,img:item.img,system:item.system,flags:item.flags}));
  return data;
}
