import { SYSTEM_ID } from "../system-id.mjs";
import {
  calculateStats, calculationText, readStat, statChange, statChangeOrder, statFields, statNumber,
} from './automatic-stats.js';

const fields = [
  ...Object.entries(statFields).map(([id, [path, label]]) => ['stats.' + path, label, id]),
  ...['Brawn', 'Agility', 'Intellect', 'Cunning', 'Willpower', 'Presence']
    .map(key => [`characteristics.${key}.value`, key]),
];
const operations = {add:'Ajouter',multiply:'Multiplier par',upgrade:'Minimum',downgrade:'Maximum',override:'Remplacer par',base:'Base','+':'Ajouter','=':'Total limité à'};

/** Explain persisted bases and actual active effects; never infer a character's history. */
export function explainStats(actor, i18n=globalThis.game?.i18n) {
  const text=(id,values)=>calculationText(id,values,i18n);
  const operationLabels={add:text("OperationAdd"),multiply:text("OperationMultiply"),upgrade:text("OperationUpgrade"),downgrade:text("OperationDowngrade"),override:text("OperationOverride"),base:text("Base"),"+":text("OperationAdd"),"=":text("OperationLimit")};
  const rows = fields.map(([path,label,id])=>({path,label:text(label),id,total:readStat(actor.system,path),
    base:readStat(actor._source?.system,path),sources:[],notes:[]}));
  const auto = actor.flags?.[SYSTEM_ID]?.automaticStats?.enabled ? calculateStats(actor, undefined, i18n) : null;
  const calculatedRows = new Map(auto?.errors.length === 0 ? auto.rows.map(row => [row.id, row]) : []);
  // Automatic rows already have an effect breakdown. Only collect manual changes for the rest.
  const changes = new Map(rows.filter(row => !calculatedRows.has(row.id)).map(row => ['system.' + row.path, []]));
  for (const effect of actor.allApplicableEffects()) {
    if (!effect.active) continue;
    const parent = effect.parent?.documentName === 'Item' ? effect.parent : null;
    for (const change of effect.system?.changes ?? effect._source?.system?.changes ?? []) {
      const relevant = changes.get(change.key);
      if (!relevant) continue;
      const name = parent?.name ?? (effect.name?.startsWith('purchased-') ? text('XPPurchase') : effect.name);
      relevant.push({...statChange(change), raw: change.value, name});
    }
  }
  for (const row of rows) {
    const calculated = calculatedRows.get(row.id);
    if (calculated) {
      row.sources = calculated.sources.map(source => ({
        ...source,
        kind: source.operation === '+' ? 'add' : source.operation,
        operation: operations[source.operation] ?? source.operation,
        operationLabel: operationLabels[source.operation] ?? source.operation,
      }));
      row.notes.push(...auto.warnings);
      continue;
    }
    let value=statNumber(row.base), explained=value!==null;
    row.sources.push({name:text('RecordedBase'),kind:'base',operation:'Base',operationLabel:text('Base'),value:row.base??text('Unspecified')});
    const relevant=changes.get('system.' + row.path).sort(statChangeOrder);
    for (const change of relevant) {
      row.sources.push({name:change.name,kind:change.type,operation:operations[change.type]??'Effet personnalisé',operationLabel:operationLabels[change.type]??text('OperationCustom'),value:change.value??change.raw});
      if (change.value === null || !change.apply) explained = false;
      if (explained) value = change.apply(value, change.value);
    }
    if (!explained || value!==statNumber(row.total)) row.notes.push(text("UnexplainedTotal"));
    row.notes.push(text("SWFFG.UI.Calculation.RecordedBaseNote"));
  }
  return rows;
}
