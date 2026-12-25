import { SYSTEM_ID } from "../system-id.mjs";
/** A pure calculation can return locale keys; its UI callers supply the current translator. */
export function calculationText(id, values, i18n) {
  const key = id.startsWith('SWFFG.') ? id : 'SWFFG.UI.Calculation.Data.' + id;
  return i18n ? (values ? i18n.format(key, values) : i18n.localize(key)) : (values ? key + " " + JSON.stringify(values) : key);
}

export const statFields = {
  wounds: ['wounds.max', 'SWFFG.UI.Calculation.Data.Wounds'], strain: ['strain.max', 'SWFFG.UI.Calculation.Data.Strain'],
  soak: ['soak.value', 'SWFFG.UI.Calculation.Data.Soak'], melee: ['defence.melee', 'SWFFG.UI.Calculation.Data.Melee'],
  ranged: ['defence.ranged', 'SWFFG.UI.Calculation.Data.Ranged'], encumbrance: ['encumbrance.max', 'SWFFG.UI.Calculation.Data.Encumbrance'],
};
export const statNumber = value => value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : null;
export const readStat = (object, path) => path.split('.').reduce((o, k) => o?.[k], object);

const modes = [null, 'multiply', 'add', 'downgrade', 'upgrade', 'override'];
const operations = new Map([
  ['multiply', (base, value) => base * value],
  ['add', (base, value) => base + value],
  ['downgrade', Math.min],
  ['upgrade', Math.max],
  ['override', (_base, value) => value],
]);

// Both previews and calculations must follow Foundry's legacy modes and phase order.
export function statChange(change) {
  const type = change.type ?? modes[change.mode];
  const apply = operations.get(type);
  const priority = statNumber(change.priority) ?? (apply ? modes.indexOf(type) * 10 : 0);
  return {type, apply, priority, value: statNumber(change.value), phase: change.phase === 'final' ? 1 : 0};
}

export const statChangeOrder = (a, b) => a.phase - b.phase || a.priority - b.priority;

/** Pure, repeatable calculation: never alters documents or their effects. */
export function calculateStats(actor, config = actor.flags?.[SYSTEM_ID]?.automaticStats ?? {}, i18n) {
  const text=(id,values)=>calculationText(id,values,i18n);
  const items = Array.from(actor.items ?? []).filter(item=>!(item?.flags?.[SYSTEM_ID]?.inventoryLocation==='possession'));
  const species = items.filter(i => i.type === 'species');
  const errors = [], warnings = [];
  if (species.length !== 1) errors.push(text("SpeciesRequired"));
  const attributes = species[0]?.system?.attributes ?? {};
  const birthBrawn = statNumber(config.creationBrawn), birthWill = statNumber(config.creationWillpower);
  if (birthBrawn === null || birthBrawn < 1) errors.push(text("CreationBrawnRequired"));
  if (birthWill === null || birthWill < 1) errors.push(text("CreationWillpowerRequired"));
  const speciesWounds = statNumber(attributes.Wounds?.value), speciesStrain = statNumber(attributes.Strain?.value);
  if (speciesWounds === null || speciesStrain === null) errors.push(text("SpeciesThresholdsMissing"));
  const brawn = statNumber(actor.system?.characteristics?.Brawn?.value);
  if (brawn === null) errors.push(text("CurrentBrawnMissing"));
  const bases = {wounds: (speciesWounds ?? 0) + (birthBrawn ?? 0), strain: (speciesStrain ?? 0) + (birthWill ?? 0),
    soak: brawn ?? 0, melee: 0, ranged: 0, encumbrance: 5 + (brawn ?? 0)};
  const speciesName=species[0]?.name ?? text('Species');
  const names = {wounds: text('SpeciesAndBrawn',{species:speciesName}),
    strain: text('SpeciesAndWillpower',{species:speciesName}), soak: text('CurrentBrawn'),
    melee: text('Base'), ranged: text('Base'), encumbrance: text('EncumbranceBase')};
  const rows = Object.entries(statFields).map(([id, [path, label]]) => ({id, path, label:text(label),
    current: readStat(actor.system?.stats, path), total: bases[id], sources: [{name: names[id], operation: 'base', value: bases[id]}]}));
  const armour = items.filter(i => i.type === 'armour' && i.system?.equippable?.equipped && Number(i.system.quantity?.value ?? 1) > 0);
  for (const [id, stat] of [['soak', 'soak'], ['melee', 'defence'], ['ranged', 'defence']]) {
    const best = armour.reduce((winner, item) => {
      const value = statNumber(item.system?.[stat]?.adjusted ?? item.system?.[stat]?.value) ?? 0;
      return value > winner.value ? {value, name: item.name} : winner;
    }, {value: 0, name: ''});
    if (best.value) { const row = rows.find(r => r.id === id); row.total += best.value; row.sources.push({name: best.name, operation: '+', value: best.value}); }
  }
  for(const item of armour){
    const effect=item.system.reviewedJuryRigged?.effect;
    const id=effect==='defence-melee'?'melee':effect==='defence-ranged'?'ranged':null;
    if(id){const row=rows.find(r=>r.id===id);row.total+=1;row.sources.push({name:text('JuryRigged',{item:item.name}),operation:'+',value:1});}
  }
  const byPath = new Map(rows.map(row => [`system.stats.${row.path}`, row]));
  const changes = [];
  for (const effect of actor.allApplicableEffects()) {
    if (!effect.active) continue;
    const parent = effect.parent?.documentName === 'Item' ? effect.parent : null;
    if ((parent?.flags?.[SYSTEM_ID]?.inventoryLocation==='possession')) continue;
    if (parent?.system?.equippable && !parent.system.equippable.equipped) continue;
    const sourceChanges = effect._source?.system?.changes ?? effect.system?.changes ?? [];
    const boughtBrawn = AutomaticStats.purchasedCharacteristic(effect) === 'Brawn';
    // Species and worn armour are read directly above. Brawn already feeds soak/encumbrance.
    for (const change of sourceChanges) {
      const row = byPath.get(change.key);
      if (!row) continue;
      if (boughtBrawn && ['soak', 'encumbrance'].includes(row.id)) continue;
      if (change.phase && !['initial','final'].includes(change.phase)) { errors.push(text('UnsupportedPhase',{name:effect.name})); continue; }
      if (parent?.type === 'armour' && parent.system?.attributes?.[effect.name]?.modtype === 'Armor Stat') continue;
      if (effect.name === '(inherent)' && ['species', 'armour'].includes(parent?.type)) continue;
      // The creation scores already include increases bought as individual talent items.
      const increase = parent?.flags?.[SYSTEM_ID]?.characteristicIncrease;
      if (increase?.phase === 'creation' && effect.name === 'attrCharacteristicIncrease' &&
          ((increase.characteristic === 'Brawn' && row.id === 'wounds') ||
           (increase.characteristic === 'Willpower' && row.id === 'strain'))) continue;
      if (parent?.system?.attributes?.[effect.name]?.modtype === 'Characteristic' &&
          parent.system.attributes[effect.name].mod === 'Brawn' && ['soak', 'encumbrance'].includes(row.id)) continue;
      if (parent && effect.name.startsWith('attr') && !parent.system?.attributes?.[effect.name]) {
        warnings.push(text('LegacyEffect',{name:parent.name,stat:row.label}));
      }
      if (parent?.type === 'weapon' && ['wounds', 'strain'].includes(row.id)) warnings.push(text('WeaponBonus',{name:parent.name,stat:row.label.toLowerCase()}));
      const parsed = statChange(change);
      if (parsed.value === null || !parsed.apply) {
        errors.push(text('CustomEffect',{name:parent?.name ?? effect.name,stat:row.label.toLowerCase()})); continue;
      }
      changes.push({row, ...parsed, name: parent ? `${parent.name} - ${effect.name}` : effect.name});
    }
  }
  for (const {row, value, type, name, apply} of changes.sort(statChangeOrder)) {
    row.total = apply(row.total, value);
    row.sources.push({name, operation: type, value});
  }
  for (const item of items.filter(i => i.type === 'talent')) {
    const attrs = Object.entries(item.system?.attributes ?? {}).filter(([,a]) => ['Wounds','Strain','Soak','Defence.Melee','Defence.Ranged','EncumbranceMax'].includes(a.mod));
    for (const [key] of attrs) if (!Array.from(item.effects ?? []).some(e => e.name === key))
      warnings.push(text('UnlinkedModifier',{name:item.name}));
  }
  for (const row of rows) {
    const adjustment = statNumber(config.adjustments?.[row.id]) ?? 0;
    if (adjustment) {row.total += adjustment; row.sources.push({name: text("GMAdjustment"), operation: '+', value: adjustment});}
    const limit = ['melee','ranged'].includes(row.id) ? 4 : Infinity;
    const bounded = Math.max(0, Math.min(limit, row.total));
    if (bounded !== row.total) row.sources.push({name: text("Limit"), operation: '=', value: bounded});
    row.total = bounded;
  }
  return {rows, errors: [...new Set(errors)], warnings: [...new Set(warnings)]};
}

export default class AutomaticStats {
  static purchasedCharacteristic(effect) {
    if (!effect.name?.startsWith('purchased-') || effect.parent?.documentName === 'Item') return;
    const changes = effect._source?.system?.changes ?? effect.system?.changes ?? [];
    for (const key of ['Brawn', 'Willpower']) {
      if (changes.some(change => change.key === 'system.characteristics.' + key + '.value' &&
          (change.type === 'add' || change.mode === 2) && Number(change.value) === 1)) return key;
    }
  }

  static apply(actor) {
    if (actor.type !== 'character' || !actor.flags?.[SYSTEM_ID]?.automaticStats?.enabled) return;
    const result = calculateStats(actor, undefined, globalThis.game?.i18n);
    if (result.errors.length) return;
    actor.overrides ??= {};
    actor.overrides.system ??= {};
    const stats = actor.overrides.system.stats ??= {};
    for (const row of result.rows) {
      const [group, field] = row.path.split('.');
      actor.system.stats[group][field] = row.total;
      (stats[group] ??= {})[field] = row.total;
    }
    actor.system.stats.woundsOverThreshold = actor.system.stats.wounds.value - actor.system.stats.wounds.max;
    actor.system.stats.strainOverThreshold = actor.system.stats.strain.value - actor.system.stats.strain.max;
  }
}
