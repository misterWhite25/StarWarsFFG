import { SYSTEM_ID } from "../system-id.mjs";
export const skillLabel=(actor,key)=>game.i18n.localize(actor?.system.skills?.[key]?.label??CONFIG.FFG.skills?.[key]?.label??key);

const order = new Map(['General', 'Combat', 'Social', 'Knowledge'].map((type, index) => [type, index]));
let collator, collatorLanguage;

export function groupedSkills(keys, actorFor) {
 const theme = game.settings.get(SYSTEM_ID, 'skilltheme');
 const themeSkills = CONFIG.FFG.alternateskilllists?.find(list => list.id === theme)?.skills;
 if (collatorLanguage !== game.i18n.lang || !collator) {
  collatorLanguage = game.i18n.lang;
  collator = new Intl.Collator(collatorLanguage);
 }
 const groups = new Map();
 for (const key of keys) {
  const actor = actorFor(key);
  const type = actor?.system.skills?.[key]?.type || CONFIG.FFG.skills?.[key]?.type || themeSkills?.[key]?.type || 'General';
  if (!groups.has(type)) {
   const translation = 'SWFFG.Skills' + type;
   const label = game.i18n.localize(translation);
   groups.set(type, {label: label === translation ? game.i18n.localize(type) : label, options: []});
  }
  groups.get(type).options.push({key, text: skillLabel(actor, key)});
 }
 const categories = [...groups].sort(([a, groupA], [b, groupB]) =>
  (order.get(a) ?? order.size) - (order.get(b) ?? order.size) || collator.compare(groupA.label, groupB.label));
 return categories.map(([, group]) => {
  group.options.sort((a, b) => collator.compare(a.text, b.text));
  return group;
 });
}
