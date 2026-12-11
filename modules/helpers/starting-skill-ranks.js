import {CREATION_SKILL_MAX, startingRanks} from './advancement.js';

const flag = 'startingSkillRanks';
const groups = ['career', 'specialization'];
const otherGroup = key => key === 'career' ? 'specialization' : 'career';
const openDialogs = new WeakSet();
const keyForSkill = skill => typeof skill === 'string' ? skill.replaceAll('\u00a0', ' ').trim() : '';
const rank = skill => Number(skill?.rank ?? 0);

function sourcesFor(actor) {
  return Object.fromEntries([...groups, 'species'].map(type => [type, actor.items.find(item => item.type === type)]));
}

export function startingSkillChoices(actor, rules) {
  const {career, specialization, species} = sourcesFor(actor);
  const limits = startingRanks(career, species, rules);
  const sources = {career, specialization};
  return groups.map(key => {
    const item = sources[key];
    const skills = [...new Set(Object.values(item?.system?.careerSkills ?? {}).map(keyForSkill))]
      .filter(skill => skill && skill.toLowerCase() !== '(none)' && Object.hasOwn(actor.system.skills, skill));
    const legacy = new Set(Object.values(item?.system?.attributes ?? {})
      .filter(attr => attr?.modtype === 'Skill Rank' && Number(attr.value) > 0).map(attr => keyForSkill(attr.mod)));
    return {key, name: item?.name, limit: limits[key], skills, legacy};
  });
}

export function canChooseStartingRanks(actor) {
  if (actor.type !== 'character' || !actor.isOwner || actor.getFlag('starwarsffg', flag)) return false;
  const {career, specialization} = sourcesFor(actor);
  return Boolean(career && specialization);
}

export function startingRankUpdates(actor, rules, selected) {
  if (!canChooseStartingRanks(actor)) return null;
  const changes = {};
  const granted = {};
  const increments = new Map();
  for (const {key, limit, skills, legacy} of startingSkillChoices(actor, rules)) {
    const choices = selected[key];
    if (!Array.isArray(choices) || new Set(choices).size !== choices.length || choices.some(skill => !skills.includes(skill) || legacy.has(skill))) return null;
    const previous = skills.filter(skill => legacy.has(skill));
    const otherChoices = selected[otherGroup(key)];
    const available = skills.filter(skill => !legacy.has(skill)
      && rank(actor.system.skills[skill]) + Number(otherChoices?.includes(skill)) < CREATION_SKILL_MAX);
    const maximum = Math.max(0, Math.min(limit - previous.length, available.length));
    if (choices.length !== maximum) return null;
    granted[key] = [...previous, ...choices];
    for (const skill of choices) increments.set(skill, (increments.get(skill) ?? 0) + 1);
  }
  for (const [skill, count] of increments) {
    if (rank(actor.system.skills[skill]) + count > CREATION_SKILL_MAX) return null;
    changes['system.skills.' + skill + '.rank'] = rank(actor._source.system.skills?.[skill]) + count;
  }
  changes['flags.starwarsffg.' + flag] = granted;
  return changes;
}

export async function chooseStartingRanks(actor) {
  if (!canChooseStartingRanks(actor) || openDialogs.has(actor)) return;
  openDialogs.add(actor);
  const localize = key => game.i18n.localize('SWFFG.Advancement.StartingRanks.' + key);
  try {
    const rules = Object.values(CONFIG.FFG.characterCreator.rules);
    const content = await foundry.applications.handlebars.renderTemplate(
      'systems/starwarsffg/templates/actors/dialogs/ffg-starting-ranks.html', {rules,
        groups: startingSkillChoices(actor, rules[0].value).map(group => ({...group,
          skills: group.skills.map(value => ({value, label: actor.system.skills[value].label ?? CONFIG.FFG.skills[value]?.label ?? value,
            legacy: group.legacy.has(value)})),
        })),
      }
    );
    const selections = controls => Object.fromEntries(groups.map(key => [key, controls
      .filter(input => input.name === key && input.checked && !input.dataset.legacy).map(input => input.value)]));
    await foundry.applications.api.DialogV2.wait({
      classes: ['starwarsffg', 'themed'], window: {title: localize('Title')}, content, rejectClose: false,
      render: (_event, dialog) => {
        const rule = dialog.element.querySelector('[name="rules"]');
        const controls = [...dialog.element.querySelectorAll('input[data-skill]')];
        const accept = dialog.element.querySelector('button[data-action="apply"]');
        const refresh = () => {
          const {career, species} = sourcesFor(actor);
          const limits = startingRanks(career, species, rule.value);
          const chosen = selections(controls);
          for (const key of groups) {
            const inputs = controls.filter(input => input.name === key);
            const count = inputs.filter(input => input.checked).length;
            dialog.element.querySelector('[data-count="' + key + '"]').textContent = game.i18n.format('SWFFG.Advancement.StartingRanks.Remaining', {
              count: Math.max(0, limits[key] - count),
            });
            for (const input of inputs) {
              input.disabled = Boolean(input.dataset.legacy) || (!input.checked && (count >= limits[key]
                || rank(actor.system.skills[input.value]) + Number(chosen[otherGroup(key)].includes(input.value)) >= CREATION_SKILL_MAX));
            }
          }
          accept.disabled = !startingRankUpdates(actor, rule.value, chosen);
        };
        rule.addEventListener('change', () => {
          for (const input of controls) if (!input.dataset.legacy) input.checked = false;
        });
        dialog.element.querySelector('.ffg-starting-ranks').addEventListener('change', refresh);
        refresh();
      },
      buttons: [{action: 'apply', label: game.i18n.localize('SWFFG.ButtonAccept'), default: true, callback: async (_event, _button, dialog) => {
        const rule = dialog.element.querySelector('[name="rules"]');
        const chosen = selections([...dialog.element.querySelectorAll('input[data-skill]')]);
        const changes = startingRankUpdates(actor, rule.value, chosen);
        if (!changes) return false;
        await actor.update(changes);
        return true;
      }}, {action: 'cancel', label: game.i18n.localize('SWFFG.Cancel')}],
    });
  } finally {
    openDialogs.delete(actor);
  }
}
