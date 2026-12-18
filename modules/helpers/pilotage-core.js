const normalize = value => String(value ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const aliases = {
  RangedLight: ['Armes légères'],
  RangedHeavy: ['Armes lourdes'],
  Melee: ['Corps à corps'],
  Brawl: ['Pugilat'],
  Gunnery: ['Artillerie'],
  Medicine: ['Médecine']
};
export const modifierSkills = Object.freeze(Object.keys(aliases));
const canonicalNames = new Map();
for (const key of modifierSkills) {
  // Normalization already handles punctuation in names such as "Ranged: Light".
  for (const name of [key, 'SWFFG.SkillsName' + key, ...aliases[key]]) {
    canonicalNames.set(normalize(name), key);
  }
}

export function skillKey(value) {
  const name = normalize(value);
  return canonicalNames.get(name) ?? name;
}

export function matchingModifiers(entries, subjectUuid, skill) {
  const key = skillKey(skill);
  return entries.filter(entry => entry.state === 'pending' && entry.subjectUuid === subjectUuid
    && (!entry.skill || skillKey(entry.skill) === key));
}

export function modifierTotals(entries) {
  let boost = 0, setback = 0;
  for (const entry of entries) {
    boost += entry.boost;
    setback += entry.setback;
  }
  return {boost, setback};
}
export function modifierCounts(value){const result={};for(const key of ['boost','setback']){const n=Number(value[key]);if(!Number.isInteger(n)||n<0||n>20)throw Error(game.i18n.localize("SWFFG.UI.Pilotage.ModifierCountInvalid"));result[key]=n;}return result;}
export function adjacentPlacement(rect,viewport,{gap=12,preferredWidth=520,minWidth=300}={}){
  const margin=12,rightSpace=viewport.width-margin-rect.right-gap,leftSpace=rect.left-margin-gap;
  const side=rightSpace>=leftSpace?'right':'left';
  const space=Math.max(rightSpace,leftSpace);
  const jetWidth=rect.right-rect.left;
  if(space<minWidth&&viewport.width>=jetWidth+minWidth+2*margin+gap){
    const width=Math.min(preferredWidth,viewport.width-2*margin-gap-jetWidth);
    const jetLeft=side==='right'?margin:viewport.width-margin-jetWidth;
    return {side,jetLeft,left:side==='right'?jetLeft+jetWidth+gap:margin,top:Math.max(margin,Math.min(rect.top,viewport.height-180)),width};
  }
  if(space<minWidth)return {side:'fallback',left:margin,top:Math.max(margin,Math.min(rect.bottom+gap,viewport.height-180)),width:Math.min(preferredWidth,viewport.width-2*margin)};
  const width=Math.min(preferredWidth,space);
  return {side,left:side==='right'?rect.right+gap:rect.left-gap-width,top:Math.max(margin,Math.min(rect.top,viewport.height-180)),width};
}
