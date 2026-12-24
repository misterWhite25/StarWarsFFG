import {element} from './dialog-elements.js';
import {explainStats} from "./stat-explanations.js";

const text = key => game.i18n.localize("SWFFG.UI.Calculation." + key);

const signed = value => value > 0 ? "+" + value : String(value);
const numeric = value => typeof value === "number" && Number.isFinite(value);

function modifier(parent, source) {
  const line = element(parent, "div", null, "calc-effect");
  const {kind, value, operationLabel, name} = source;
  const amount = element(line, "span", null, "calc-amount");
  if (kind === "add" && numeric(value)) {
    amount.textContent = signed(value);
    if (value !== 0) amount.className += value < 0 ? " negative" : " positive";
  } else if (kind === "multiply" && numeric(value)) {
    amount.textContent = "×" + value;
  } else {
    amount.textContent = [operationLabel, value].join(" ").trim();
  }
  element(line, "span", name);
}

function showEffects(cell, sources) {
  const effects = sources.filter(source => source.kind !== "add" || source.value !== 0);
  if (!effects.length) {
    element(cell, "span", "-", "calc-none").title = text("Data.NoActiveModifier");
  } else if (effects.length === 1) {
    modifier(cell, effects[0]);
  } else {
    const details = element(cell, "details");
    const summary = element(details, "summary");
    const label = game.i18n.format("SWFFG.UI.Calculation.Effects", {count: effects.length});
    if (effects.every(source => source.kind === "add" && numeric(source.value))) {
      const total = effects.reduce((sum, source) => sum + source.value, 0);
      modifier(summary, {kind: "add", value: total, name: label});
    } else {
      element(summary, "span", label);
    }
    const breakdown = element(details, "div", null, "calc-breakdown");
    for (const effect of effects) modifier(breakdown, effect);
  }
}

function showTable(parent, title, rows, warnings) {
  const table = element(parent, "table");
  const head = element(element(table, "thead"), "tr");
  for (const label of [title, text("Data.Base"), game.i18n.localize("SWFFG.TabModifiers"), game.i18n.localize("SWFFG.UI.Interface.Total")]) {
    element(head, "th", label).scope = "col";
  }
  const body = element(table, "tbody");
  for (const row of rows) {
    const tr = element(body, "tr");
    const label = element(tr, "th", row.label);
    label.scope = "row";
    // Both saved and automatic calculations put their actual starting value first.
    const [base, ...effects] = row.sources;
    const unknownBase = base?.value === text("Data.Unspecified");
    const baseCell = element(tr, "td", unknownBase ? "?" : base?.value ?? "-", "calc-base");
    if (base?.name) baseCell.title = unknownBase ? base.value : base.name;
    showEffects(element(tr, "td", null, "calc-modifiers"), effects);
    element(tr, "td", row.total ?? "-", "calc-total");

    for (const note of row.notes) {
      if (note === text("RecordedBaseNote")) continue;
      if (note === text("Data.UnexplainedTotal")) {
        element(label, "span", text("Incomplete"), "calc-incomplete").title = note;
      } else warnings.add(note);
    }
  }
}

export async function showCalculationDetails(actor) {
  const content = document.createElement("div");
  const rows = explainStats(actor);
  const warnings = new Set();
  for (const [prefix, title] of [["stats.", text("Statistics")], ["characteristics.", game.i18n.localize("SWFFG.TabCharacteristics")]]) {
    const section = rows.filter(row => row.path.startsWith(prefix));
    if (section.length) showTable(content, title, section, warnings);
  }
  for (const warning of warnings) element(content, "p", warning, "calc-warning");
  if (rows.some(row => row.notes.includes(text("RecordedBaseNote")))) {
    const help = element(content, "details", null, "calc-help");
    element(help, "summary", text("BaseHelp"));
    element(help, "p", text("RecordedBaseExplanation"));
  }
  return foundry.applications.api.DialogV2.wait({
    classes: ["starwarsffg", "themed", "ffg-calculation-dialog"],
    window: {title: game.i18n.localize("SWFFG.UI.Actor.CalculationDetails") + " - " + actor.name},
    position: {width: 660}, content,
    buttons: [{action: "close", type: "button", label: game.i18n.localize("SWFFG.ButtonClose")}],
  });
}
