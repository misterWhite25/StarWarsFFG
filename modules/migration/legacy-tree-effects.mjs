import { SYSTEM_ID as scope } from "../system-id.mjs";
import ModifierHelpers from '../helpers/modifiers.js';
import EffectHelpers from '../helpers/effects.js';

const treeFields = new Map([
  ['specialization', 'talents'],
  ['forcepower', 'upgrades'],
  ['signatureability', 'upgrades'],
]);
const checkpoint = 'legacy1907TreeEffects';

function effectData(name, attribute, learned) {
  const changes = ModifierHelpers.explodeMod(attribute.modtype, attribute.mod).map(({modType, mod}) => {
    const key = ModifierHelpers.getModKeyPath(modType, mod);
    if (!key) throw Error('Unknown modifier in legacy tree attribute ' + name);
    return {key, ...EffectHelpers.changeType(), value: attribute.value};
  });
  return {name, system: {changes}, disabled: !learned};
}

function needsUpdate(effect, data) {
  return Object.keys(effect.updateSource(data, {clean: true, dryRun: true, fallback: false})).length > 0;
}

function treePlan(item, field) {
  const system = item._source.system, effects = item.getEmbeddedCollection('ActiveEffect');
  const top = system.attributes ?? {};
  const plan = [], names = new Set(Object.keys(top)), ids = new Set(effects.map(effect => effect.id));
  for (const [slot, node] of Object.entries(system[field] ?? {})) {
    for (const [oldName, attr] of Object.entries(node?.attributes ?? {})) {
      const modern = oldName.startsWith('attr');
      if (modern && names.has(oldName)) throw Error('Conflicting tree attribute ' + oldName + ' on ' + item.uuid);
      const matches = Object.hasOwn(top, oldName) ? [] : effects.filter(effect => effect.name === oldName);
      if (matches.length > 1) throw Error('Ambiguous legacy tree effect ' + oldName + ' on ' + item.uuid);
      const prior = matches[0];
      if (modern && prior) {
        // Preserve hand-edited documents. A different modifier with this name is not proof of ownership.
        const {system} = effectData(oldName, attr, node.islearned);
        if (needsUpdate(prior, {system})) throw Error('Conflicting tree effect ' + oldName + ' on ' + item.uuid);
        names.add(oldName);
        continue;
      }
      const id = prior?.id ?? foundry.utils.randomID();
      const name = modern ? oldName : 'attr' + id;
      if ((!prior && ids.has(id)) || names.has(name) || (!modern && effects.some(effect => effect.name === name))) {
        throw Error('Conflicting tree effect ' + name + ' on ' + item.uuid);
      }
      ids.add(id);
      names.add(name);
      plan.push({slot, oldName, name, id});
    }
  }
  return plan;
}

async function renameAttributes(item, field, plan) {
  const tree = item._source.system[field], replacements = new Map();
  for (const {slot, oldName, name} of plan) {
    const attrs = tree[slot]?.attributes ?? {};
    if (oldName === name || !Object.hasOwn(attrs, oldName)) continue;
    if (Object.hasOwn(attrs, name)) throw Error('Conflicting tree attribute ' + name + ' on ' + item.uuid);
    if (!replacements.has(slot)) replacements.set(slot, {...attrs});
    const next = replacements.get(slot);
    next[name] = attrs[oldName];
    delete next[oldName];
  }
  if (replacements.size) {
    const patch = {};
    for (const [slot, attrs] of replacements) {
      // Replace the attribute dictionary so even legacy keys containing literal dots are removed.
      patch['system.' + field + '.' + slot + '.attributes'] = foundry.data.operators.ForcedReplacement.create(attrs);
    }
    await item.update(patch);
  }
  for (const {slot, oldName, name} of plan) {
    const attrs = item._source.system[field]?.[slot]?.attributes ?? {};
    if (!Object.hasOwn(attrs, name) || (oldName !== name && Object.hasOwn(attrs, oldName))) {
      throw Error('Tree attribute rename did not persist on ' + item.uuid);
    }
  }
}

async function installTreeEffects(item, field, plan) {
  const expected = new Map(), missing = [];
  const effects = item.getEmbeddedCollection('ActiveEffect');
  for (const {slot, oldName, name, id} of plan) {
    const node = item._source.system[field][slot];
    const data = effectData(name, node.attributes[name], node.islearned);
    const previous = effects.get(id);
    if ((previous && previous.name !== oldName && previous.name !== name)
        || effects.some(effect => effect.name === name && effect.id !== id)) {
      throw Error('Conflicting tree effect ' + name + ' on ' + item.uuid);
    }
    if (!previous) missing.push({...data, _id: id});
    else if (needsUpdate(previous, data)) await previous.update(data);
    expected.set(id, data);
  }
  if (missing.length) await item.createEmbeddedDocuments('ActiveEffect', missing, {keepId: true});
  for (const [id, data] of expected) {
    const saved = item.getEmbeddedDocument('ActiveEffect', id);
    if (!saved || needsUpdate(saved, data)) throw Error('Incomplete tree effect ' + data.name + ' on ' + item.uuid);
  }
}

/** Persist the identity of each owned effect before renaming a key or creating a document. */
export async function migrateLegacyTreeEffects(item) {
  const field = treeFields.get(item.type);
  if (!field) return;
  let plan = item.getFlag(scope, checkpoint);
  if (!plan) {
    plan = treePlan(item, field);
    if (!plan.length) return;
    await item.setFlag(scope, checkpoint, plan);
    if (!foundry.utils.equals(item.getFlag(scope, checkpoint), plan)) {
      throw Error('Tree migration checkpoint did not persist on ' + item.uuid);
    }
  }
  await renameAttributes(item, field, plan);
  await installTreeEffects(item, field, plan);
  await item.unsetFlag(scope, checkpoint);
  if (item.getFlag(scope, checkpoint)) throw Error('Tree migration checkpoint was not cleared on ' + item.uuid);
  // A discarded checkpoint entry or an edit during a retry must not leave the world marked complete.
  if (treePlan(item, field).length) throw Error('Tree attributes still need migration on ' + item.uuid);
}
