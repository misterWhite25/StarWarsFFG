import { SYSTEM_ID } from "../system-id.mjs";
import {CORE_ADVANCEMENT_PACK, advancementCatalogue, affordable, careerSpecializations, debitXp, linkedTalentSlots, serializeXp, sameAdvancementItem, sharesAdvancementIdentity} from './advancement.js';

const paths = 'SWFFG.Actors.Sheets.Purchase.';

function signatureAbilityLinks(career) {
  return Object.values(career?.system?.signatureabilities ?? {}).filter(link => link?.source || link?.id || link?.name);
}

async function referenceCareer(career) {
  const pack = game.packs.get(CORE_ADVANCEMENT_PACK);
  if (!pack || pack.documentName !== 'Item') return null;
  const index = await pack.getIndex({fields: ['flags.swffg-compendium-bilingual.key']});
  const match = index.find(item => item.type === 'career' && sharesAdvancementIdentity(career, item));
  return match ? pack.getDocument(match._id) : null;
}

async function linkedSignatureAbilities(career, reference) {
  const candidates = [];
  let catalogue;
  const links = [...signatureAbilityLinks(career), ...signatureAbilityLinks(reference)];
  for (const link of links) {
    if (candidates.some(item => sameAdvancementItem(link, item))) continue;
    let item = link.source ? await fromUuid(link.source) : game.items.get(link.id);
    if (item?.type !== 'signatureability') {
      catalogue ??= await advancementCatalogue('signatureability', 'signatureAbilityCompendiums');
      item = catalogue.find(candidate => sharesAdvancementIdentity(link, candidate))
        ?? catalogue.find(candidate => sameAdvancementItem(link, candidate));
    }
    if (item) candidates.push(item);
  }
  return candidates;
}

export function signatureAbilityOptions(actor, abilities, specializations) {
  const owned = actor.items.filter(item => item.type === 'signatureability');
  const standaloneTalents = actor.items.filter(item => item.type === 'talent');
  const groups = [];
  for (const specialization of specializations) {
    if (owned.some(item => item.flags?.[SYSTEM_ID]?.signatureAbilitySpecialization === specialization.id)) continue;
    const linked = linkedTalentSlots(specialization, standaloneTalents);
    const items = abilities.filter(ability => !owned.some(item => sameAdvancementItem(item, ability))
      && [0, 1, 2, 3].every(column => {
        const slot = 'talent' + (16 + column);
        return !ability.system.uplink_nodes?.['uplink' + column] || specialization.system.talents?.[slot]?.islearned || linked.has(slot);
      })).map(ability => ({id: ability.id, name: ability.name, source: ability.uuid, cost: Number(ability.system.base_cost)}));
    if (items.length) groups.push({id: specialization.id, name: specialization.name, items});
  }
  return groups;
}

export async function signatureAbilityChoices(actor, requested) {
  const career = actor.items.find(item => item.type === 'career');
  if (!career) return {warning: paths + 'CareerNotSet'};
  const reference = await referenceCareer(career);
  const links = [...careerSpecializations(career), ...careerSpecializations(reference)];
  const abilities = (await linkedSignatureAbilities(career, reference))
    .filter(item => !requested || sharesAdvancementIdentity(item, requested));
  if (!abilities.length) return {warning: paths + 'SA.NotSet'};
  const owned = actor.items.filter(item => item.type === 'specialization' && links.some(link => sameAdvancementItem(link, item)));
  if (!owned.length) return {warning: paths + 'Career.Specializations.NotSet'};
  const groups = signatureAbilityOptions(actor, abilities, owned);
  return groups.length ? {groups} : {warning: paths + 'SA.NoMatch'};
}

export function purchaseSignatureAbility(actor, ability, specializationId) {
  return serializeXp(actor, async () => {
    if (!actor.isOwner || !actor.verifyEditModeIsNotEnabled()) return false;
    const {groups, warning} = await signatureAbilityChoices(actor, ability);
    const group = groups?.find(candidate => candidate.id === specializationId);
    if (!group) return {warning: warning ?? paths + 'SA.NoMatch'};

    const cost = Number(ability.system.base_cost);
    if (!affordable(actor, cost)) return {warning: paths + 'NotEnoughXP'};
    const data = ability.toObject();
    data.effects = ability.effects.map(effect => effect.toObject());
    if (ability.pack) data._stats = {compendiumSource: ability.uuid};
    data.flags ??= {};
    data.flags[SYSTEM_ID] ??= {};
    data.flags[SYSTEM_ID].signatureAbilitySpecialization = specializationId;
    const [created] = await actor.createEmbeddedDocuments('Item', [data]);
    if (!created) return false;
    await debitXp(actor, game.i18n.format(paths + 'SA.LogPurchase', {name: ability.name, specialization: group.name}), cost,
      () => actor.deleteEmbeddedDocuments('Item', [created.id]));
    return true;
  });
}

