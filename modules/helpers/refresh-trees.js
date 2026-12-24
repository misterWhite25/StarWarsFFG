import {element} from './dialog-elements.js';
import {CORE_ADVANCEMENT_PACK, advancementIdentities} from './advancement.js';

const tr = (key, data = {}) => game.i18n.format('SWFFG.UI.RefreshTrees.' + key, data);
const normalize = name => String(name ?? '').normalize('NFKC').toLowerCase()
  .replace(/[’']/g, "'").replace(/[\s-]+/g, ' ').trim();

function names(item) {
  const aliases = item.flags?.['swffg-compendium-bilingual']?.names ?? {};
  return [item.name, aliases.fr, aliases.en].map(normalize).filter(Boolean);
}

// Build once per preview, including for the final concurrency check.
// A shared alias or ID must never silently select the first matching tree.
export function treeLookup(sources) {
  const byId = new Map(), byName = new Map();
  function add(index, key, source) {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(source);
  }
  for (const source of sources) {
    for (const id of advancementIdentities(source)) add(byId, id, source);
    for (const name of names(source)) add(byName, name, source);
  }
  return item => {
    const matches = new Set();
    for (const id of advancementIdentities(item)) {
      for (const source of byId.get(id) ?? []) matches.add(source);
    }
    const candidates = matches.size ? matches : byName.get(normalize(item.name));
    return candidates?.size === 1 ? candidates.values().next().value : null;
  };
}

// Only patch text in the original slot. Learned ranks, links, IDs and effects
// all belong to the actor, even when the catalogue has a different layout.
export function planTreeRefresh(actor, lookup) {
  const updates = [], rows = [], originals = [];
  for (const item of actor.items) {
    if (item.type !== 'specialization') continue;
    const source = lookup(item);
    const update = {_id: item.id};
    let count = 0, skipped = 0;
    for (const [slot, node] of Object.entries(item._source.system.talents ?? {})) {
      if (!/^talent\d+$/.test(slot) || !node?.name) continue;
      const next = source?.system.talents?.[slot];
      const name = normalize(node.name);
      if (!next?.description?.trim() || !name || name !== normalize(next.name)) {
        skipped++;
        continue;
      }
      if (node.description === next.description) continue;
      update['system.talents.' + slot + '.description'] = next.description;
      originals.push([item.id, slot, node.description]);
      count++;
    }
    if (count) updates.push(update);
    rows.push({name: item.name, count, skipped, missing: !source});
  }
  return {updates, rows, originals};
}

function worldPreview(content, plans) {
  const rows = plans.flatMap(plan => plan.rows);
  const summary = element(content, 'div', '');
  summary.className = 'refresh-summary';
  for (const [label, count] of [
    ['Actors', plans.filter(plan => plan.updates.length).length],
    ['Changes', rows.reduce((total, row) => total + row.count, 0)],
    ['Unmatched', rows.reduce((total, row) => total + row.skipped, 0)],
  ]) {
    const stat = element(summary, 'div', '');
    element(stat, 'strong', count);
    element(stat, 'span', tr(label));
  }

  const scroll = element(content, 'div', '');
  scroll.className = 'refresh-scroll';
  const table = element(scroll, 'table', '');
  table.setAttribute('aria-label', tr('World'));
  const header = table.createTHead().insertRow();
  for (const key of ['Actor', 'Tree', 'Replace', 'Unmatched']) {
    element(header, 'th', tr(key)).scope = 'col';
  }
  for (const {actor, rows} of plans) {
    const group = table.createTBody();
    for (const [index, row] of rows.entries()) {
      const line = group.insertRow();
      if (!index) {
        const name = element(line, 'th', actor.name);
        name.scope = 'rowgroup';
        name.rowSpan = rows.length;
      }
      const tree = line.insertCell();
      tree.textContent = row.name;
      if (row.missing) element(tree, 'small', tr('Missing'));
      const status = line.insertCell();
      status.textContent = row.count || (row.skipped || row.missing ? '0' : tr('Current'));
      if (!row.count) status.className = 'refresh-muted';
      const skipped = line.insertCell();
      if (row.skipped) element(skipped, 'strong', row.skipped);
      else skipped.textContent = '-';
    }
  }
}

function preview(plans, all) {
  const content = document.createElement('div');
  if (all) worldPreview(content, plans);
  else {
    element(content, 'strong', tr('Single', {name: plans[0]?.actor.name}));
    const list = element(content, 'ul', '');
    for (const row of plans[0]?.rows ?? []) {
      const status = row.missing ? tr('Missing') : tr('Count', row) + (row.skipped ? tr('Skipped', row) : '');
      element(list, 'li', row.name + ' - ' + status);
    }
  }
  if (plans.some(plan => plan.updates.length)) {
    element(content, 'p', tr('Warning')).className = 'refresh-warning';
    element(content, 'p', tr('Preserved'));
  } else element(content, 'p', tr('NoChanges'));
  return content;
}

export async function refreshTrees(sheet, all = false) {
  if (!sheet.isEditable || !sheet.actor.isOwner || sheet.actor.pack || (all && !game.user.isGM)) return;
  const pack = game.packs.get(CORE_ADVANCEMENT_PACK);
  if (!pack || pack.visible === false) return ui.notifications.warn(tr('Unavailable'));
  const lookup = treeLookup(await pack.getDocuments({type: 'specialization'}));
  const actors = all ? game.actors.filter(actor => actor.type === 'character' && actor.isOwner) : [sheet.actor];
  const plans = actors.map(actor => ({actor, ...planTreeRefresh(actor, lookup)})).filter(plan => plan.rows.length);
  const pending = plans.filter(plan => plan.updates.length);
  const buttons = [{action: 'cancel', label: tr('Cancel'), type: 'button', default: true}];
  if (!all && game.user.isGM) buttons.push({action: 'previewWorld', label: tr('PreviewWorld'), type: 'button'});
  if (pending.length) buttons.push({action: 'apply', label: tr(all ? 'ApplyWorld' : 'Apply'), type: 'button'});
  const choice = await foundry.applications.api.DialogV2.wait({
    classes: ['starwarsffg', 'themed', 'ffg-refresh-trees', ...(all ? ['ffg-refresh-world'] : [])], window: {title: tr('Title')},
    content: preview(plans, all), buttons, modal: true, rejectClose: false, position: {width: all ? 760 : 550},
  });
  if (choice === 'previewWorld' && !all) return refreshTrees(sheet, true);
  if (choice !== 'apply' || (all && !game.user.isGM)) return;
  let completed = 0;
  for (const {actor, updates, originals} of pending) {
    try {
      // A second client could have edited a description while the preview was open.
      const current = planTreeRefresh(actor, lookup);
      if (!actor.isOwner || JSON.stringify(current.originals) !== JSON.stringify(originals)
          || JSON.stringify(current.updates) !== JSON.stringify(updates)) continue;
      await actor.updateEmbeddedDocuments('Item', updates);
      completed++;
    } catch (error) {
      console.error('SWFFG', actor.uuid, error);
    }
  }
  const failed = pending.length - completed;
  ui.notifications[failed ? 'warn' : 'info'](tr(failed ? 'Partial' : 'Done', {completed, failed}));
}
