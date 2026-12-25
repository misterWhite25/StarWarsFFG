import { SYSTEM_ID } from "../system-id.mjs";
import {element} from './dialog-elements.js';
import AutomaticStats, {calculateStats, readStat} from "./automatic-stats.js";
import {CREATION_CHARACTERISTIC_MAX} from "./advancement.js";

const prefix = `flags.${SYSTEM_ID}.automaticStats.`;
const text = id => game.i18n.localize("SWFFG.UI.Recalculate." + id);
const score = value => Number.isInteger(value) && value >= 1 && value <= CREATION_CHARACTERISTIC_MAX;
function speciesOf(actor) {
  return actor.items.filter(item => item.type === "species" && item.flags?.[SYSTEM_ID]?.inventoryLocation !== "possession");
}

function creationIncreases(actor) {
  const ranks = {Brawn: 0, Willpower: 0};
  for (const effect of actor.allApplicableEffects()) {
    const increase = effect.parent?.flags?.[SYSTEM_ID]?.characteristicIncrease;
    if (!effect.active || effect.name !== "attrCharacteristicIncrease" || increase?.phase !== "creation") continue;
    if (Object.hasOwn(ranks, increase.characteristic)) ranks[increase.characteristic]++;
  }
  return ranks;
}

// Manual sheet purchases have separate, refundable effects. XP log entries are newest
// first. A completed wizard records its purchases in the source, not individual effects.
function sheetPurchases(actor) {
  const log = actor.flags[SYSTEM_ID]?.xpLog;
  const entries = Array.isArray(log) ? log : [];
  const end = entries.findIndex(entry => entry.action === "purchased" && entry.description === "Character Creation Changes");
  const purchases = new Set(entries.slice(end + 1)
    .filter(entry => entry.action === "purchased" && entry.id).map(entry => "purchased-" + entry.id));
  const ranks = {Brawn: 0, Willpower: 0};
  for (const effect of actor.effects ?? []) {
    if (!effect.active || !purchases.delete(effect.name)) continue;
    const key = AutomaticStats.purchasedCharacteristic(effect);
    if (key) ranks[key]++;
  }
  return ranks;
}

const startingKeys = ["Brawn", "Willpower"];

function canEditStartingScores(sheet) {
  return sheet.actor.type === "character" && sheet._manualEditMode && sheet.isEditable && sheet.actor.isOwner && !sheet.actor.pack;
}

export function startingScoreFields(sheet) {
  const {actor} = sheet;
  const species = speciesOf(actor);
  const current = species.length === 1 ? species[0] : null;
  const scores = startingScores(actor, current);
  const editable = canEditStartingScores(sheet) && species.length <= 1;
  const choices = Array.from({length: CREATION_CHARACTERISTIC_MAX}, (_, i) => i + 1);
  return Object.fromEntries(startingKeys.map(key => {
    const {value, source} = scores[key];
    const hint = [text(key + "Hint")];
    if (source === "Estimated") hint.push(text("EstimatedHint"));
    if (!value) hint.push(text("UnknownHint"));
    if (!editable && sheet.isEditable && actor.isOwner && !actor.pack && species.length <= 1) hint.push(text("EditHint"));
    if (editable && !actor.flags[SYSTEM_ID]?.automaticStats?.enabled) hint.push(text("ManualHint"));
    return [key, {key, value, choices, editable, speciesId: current?.id ?? "", label: text(key), tooltip: hint.join(" ")}];
  }));
}

// Only save the field the owner changed. An estimate in the other corner is not a confirmed score.
export function startingScoreUpdate(sheet, key, value, speciesId) {
  if (!canEditStartingScores(sheet) || !startingKeys.includes(key) || !score(value)) return null;
  const species = speciesOf(sheet.actor);
  if (species.length > 1 || (species[0]?.id ?? "") !== speciesId) return null;
  const previous = sheet.actor.flags[SYSTEM_ID]?.automaticStats ?? {};
  const update = {[prefix + "creation" + key]: value};
  if (speciesId) update[prefix + "speciesId"] = speciesId;
  if (previous.speciesId && previous.speciesId !== speciesId) {
    // Do not associate a score from the old species with the new one.
    if (!speciesId) update[prefix + "-=speciesId"] = null;
    const other = key === "Brawn" ? "Willpower" : "Brawn";
    update[prefix + "-=creation" + other] = null;
  }
  return update;
}

export function startingScores(actor, species) {
  const previous = actor.flags[SYSTEM_ID]?.automaticStats ?? {};
  const sameSpecies = !previous.speciesId || previous.speciesId === species?.id;
  let increases, purchases;
  const scores = {};
  for (const key of startingKeys) {
    const saved = Number(previous["creation" + key]);
    if (sameSpecies && score(saved)) {
      scores[key] = {value: saved, source: "Saved"};
      continue;
    }
    // The wizard and importer store purchased ranks before species and equipment effects.
    // Never use the prepared characteristic, which can include progression or gear.
    const base = Number(species?.system.attributes?.[key]?.value);
    if (!score(base)) {
      scores[key] = {value: null, source: "Unknown"};
      continue;
    }
    increases ??= creationIncreases(actor);
    purchases ??= sheetPurchases(actor);
    const raw = Number(actor._source.system.characteristics?.[key]?.value ?? 0);
    const value = base + raw + increases[key] + purchases[key];
    scores[key] = Number.isInteger(raw) && raw >= 0 && score(value)
      ? {value, source: "Estimated"} : {value: null, source: "Unknown"};
  }
  return scores;
}

// Only permanent contributions belong in the source. Foundry reapplies species,
// purchased increases, worn armour and temporary effects when preparing the actor.
function manualBases(actor, species, config) {
  const attributes = species.system.attributes;
  const brawn = Number(actor._source.system.characteristics?.Brawn?.value);
  const bases = {
    wounds: config.creationBrawn - Number(attributes.Brawn?.value),
    strain: config.creationWillpower - Number(attributes.Willpower?.value),
    soak: brawn, encumbrance: brawn, melee: 0, ranged: 0,
  };
  const increases = creationIncreases(actor);
  bases.wounds -= increases.Brawn;
  bases.strain -= increases.Willpower;
  return bases;
}

export function previewRecalculation(actor, creationBrawn, creationWillpower) {
  const previous = actor.flags[SYSTEM_ID]?.automaticStats ?? {};
  const config = {...previous, creationBrawn, creationWillpower};
  const {rows, errors, warnings} = calculateStats(actor, config, game.i18n);
  const plan = {rows, errors, warnings, history: {}, automatic: Boolean(config.enabled), creationBrawn, creationWillpower};
  if (errors.length) return plan;
  if (!score(creationBrawn) || !score(creationWillpower)) {
    errors.push(text("Missing"));
    return plan;
  }

  const [species] = speciesOf(actor);
  plan.speciesId = species.id;
  for (const [key, value] of Object.entries({creationBrawn, creationWillpower, speciesId: species.id})) {
    if (previous[key] !== value) plan.history[prefix + key] = value;
  }
  const changes = {...plan.history};
  if (!plan.automatic) {
    const bases = manualBases(actor, species, config);
    for (const row of rows) {
      if (row.total === row.current) continue;
      const base = bases[row.id] + Number(config.adjustments?.[row.id] ?? 0);
      if (!Number.isFinite(base)) continue;
      row.base = base;
      changes["system.stats." + row.path] = base;
    }
  }

  // Verify the exact result in Foundry, without persisting or displaying a second sheet.
  const prepared = Object.keys(changes).length ? actor.clone(changes, {keepId: true}) : actor;
  for (const row of rows) {
    row.blocked = !Number.isFinite(row.total) || readStat(prepared.system.stats, row.path) !== row.total ||
      (!plan.automatic && row.current !== row.total && !Number.isFinite(row.base));
    if (row.blocked) warnings.push(game.i18n.format("SWFFG.UI.Recalculate.Conflict", {stat: row.label}));
  }
  return plan;
}

export function selectedUpdates(plan, selected) {
  if (plan.errors.length || (plan.automatic && plan.rows.some(row => row.blocked))) return {};
  const updates = {...plan.history};
  for (const row of plan.rows) {
    if (!plan.automatic && !row.blocked && row.total !== row.current && selected.has(row.id)) {
      updates["system.stats." + row.path] = row.base;
    }
  }
  return updates;
}

function canRecalculate(sheet) {
  const actor = sheet.actor;
  if (actor.type !== "character" || actor.pack || !actor.isOwner || !sheet.isEditable) return false;
  if (sheet._manualEditMode) {
    ui.notifications.warn(game.i18n.localize("SWFFG.UI.Actor.EditModeBlocked"));
    return false;
  }
  return actor.verifyEditModeIsNotEnabled();
}

function renderRows(output, plan, selected, updateSelection) {
  const table = element(output, "table");
  const head = table.createTHead().insertRow();
  for (const id of ["Stat", "Current", "New", "Apply"]) element(head, "th", text(id));
  const body = table.createTBody();
  for (const row of plan.rows) {
    const tr = body.insertRow();
    tr.dataset.stat = row.id;
    element(tr, "th", row.label).scope = "row";
    element(tr, "td", row.current);
    element(tr, "td", row.blocked ? "-" : row.total);
    const cell = tr.insertCell();
    if (row.blocked || row.total === row.current) continue;
    tr.classList.toggle("change", plan.automatic || selected.has(row.id));
    if (plan.automatic) cell.textContent = "✓";
    else {
      const check = element(cell, "input");
      check.type = "checkbox";
      check.checked = selected.has(row.id);
      check.setAttribute("aria-label", row.label);
      check.onchange = () => {
        tr.classList.toggle("change", check.checked);
        if (check.checked) selected.add(row.id);
        else selected.delete(row.id);
        updateSelection();
      };
    }
  }
}

export async function showStatRecalculation(sheet) {
  if (!canRecalculate(sheet)) return;
  const actor = sheet.actor;
  const species = speciesOf(actor);
  if (species.length !== 1) return ui.notifications.warn(game.i18n.localize("SWFFG.UI.Calculation.Data.SpeciesRequired"));
  const previous = actor.flags[SYSTEM_ID]?.automaticStats ?? {};
  const scores = startingScores(actor, species[0]);
  const content = document.createElement("div");
  element(content, "p", text("Intro"));
  if (previous.enabled) element(content, "p", text("Automatic"));
  const values = element(content, "dl");
  values.className = "creation-scores";
  for (const key of startingKeys) {
    const {value, source} = scores[key];
    const group = element(values, "div");
    const label = element(group, "dt", text(key));
    element(label, "small", text(source)).className = "score-source";
    const number = element(group, "dd", value ?? "?");
    number.dataset.score = key;
    number.title = text("EditHint");
  }

  const complete = startingKeys.every(key => score(scores[key].value));
  const plan = complete ? previewRecalculation(actor, scores.Brawn.value, scores.Willpower.value) : null;
  if (!plan) element(content, "p", text("Missing")).className = "stat-warning";
  const preview = element(content, "div");
  preview.className = "stat-preview";
  const selected = new Set(plan?.rows.map(row => row.id));
  let updates;

  const result = await foundry.applications.api.DialogV2.wait({
    classes: ["starwarsffg", "themed", "ffg-recalculate"],
    window: {title: text("Title") + " - " + actor.name},
    position: {width: 540}, content,
    buttons: [
      {action: "cancel", type: "button", label: "COMMON.Cancel", default: true},
      {action: "apply", type: "button", icon: "fas fa-check", label: text("Apply"), disabled: true},
    ],
    render: (_event, dialog) => {
      if (!plan) return;
      const output = dialog.element.querySelector(".stat-preview");
      const apply = dialog.element.querySelector('button[data-action="apply"]');
      output.replaceChildren();
      if (!plan.errors.length) {
        const updateSelection = () => {
          updates = selectedUpdates(plan, selected);
          apply.disabled = !Object.keys(updates).length;
        };
        renderRows(output, plan, selected, updateSelection);
        updateSelection();
        const notes = [text("Preserve")];
        if (Object.keys(plan.history).length) notes.push(text("Remember"));
        if (plan.rows.every(row => row.total === row.current)) notes.push(text("Unchanged"));
        else if (output.querySelector("input")) notes.push(text("Selection"));
        element(output, "p", notes.join(" ")).className = "stat-note";
      }
      for (const message of [...plan.errors, ...plan.warnings]) element(output, "p", message).className = "stat-warning";
      dialog.setPosition({height: "auto"});
    },
  });
  if (result !== "apply" || !updates || !Object.keys(updates).length || !canRecalculate(sheet) || actor !== sheet.actor) return;
  const current = startingScores(actor, speciesOf(actor)[0]);
  const fresh = previewRecalculation(actor, current.Brawn.value, current.Willpower.value);
  if (JSON.stringify(plan) !== JSON.stringify(fresh) || fresh.speciesId !== species[0].id) {
    return ui.notifications.warn(text("Stale"));
  }
  if (await actor.update(updates)) ui.notifications.info(text("Done"));
}
