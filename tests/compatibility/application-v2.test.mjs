import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import vm from "node:vm";
import { loadSystemModule } from "../load-system-module.mjs";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("actor and item sheets use the v14 Handlebars ApplicationV2 lifecycle", async () => {
  for (const path of [
    "modules/actors/actor-sheet-ffg-v2.js",
    "modules/items/item-sheet-ffg-v2.js",
  ]) {
    const source = await read(path);
    assert.match(source, /extends HandlebarsApplicationMixin\((?:Actor|Item)SheetV2\)/);
    assert.match(source, /static PARTS\s*=/);
  }
});

test("equipment sheet toolbar opens the workshop for owned, editable armor", async () => {
  class ItemSheetV2 {
    constructor({document, editable}) { this.item = document; this.options = {editable}; }
    get isEditable() { return this.options.editable; }
    _getFrameButtons() { return []; }
  }
  const foundry = {applications: {sheets: {ItemSheetV2}, api: {HandlebarsApplicationMixin: base => base}}};
  let opened;
  const {namespace: {ItemSheetFFGV2}} = await loadSystemModule("items/item-sheet-ffg-v2.js", vm.createContext({foundry}), {
    "items/item-sheet-ffg.js": {ItemSheetFFG: class {}},
    "helpers/kit-workshop-catalogue.js": {openKitWorkshop: sheet => { opened = sheet; }},
  });
  const armor = {type: "armour", isOwner: true, flags: {}};
  for (const [properties, editable, expected] of [
    [{}, true, true], [{parent: {documentName: "Actor"}}, true, true],
    [{isOwner: false}, true, false], [{}, false, false], [{flags: {readonly: true}}, true, false],
    [{pack: "equipment"}, true, false], [{parent: {pack: "adversaries"}}, true, false],
    [{type: "weapon"}, true, true], [{type: "gear"}, true, false],
  ]) {
    const sheet = new ItemSheetFFGV2({document: {...armor, ...properties}, editable});
    const button = sheet._getFrameButtons().find(({action}) => action === "ffgKitCatalogue");
    assert.equal(Boolean(button), expected, JSON.stringify(properties));
    if (button) {
      assert.equal(button.label, "SWFFG.KitWorkshop.FindKits");
      await ItemSheetFFGV2.DEFAULT_OPTIONS.actions[button.action].call(sheet);
      assert.equal(opened, sheet);
    }
  }
});

test("document sheets are registered through DocumentSheetConfig", async () => {
  const source = await read("modules/swffg-main.js");
  assert.match(source, /DocumentSheetConfig\.registerSheet\(Actor/);
  assert.match(source, /DocumentSheetConfig\.registerSheet\(Item/);
  assert.doesNotMatch(source, /collections\.(?:Actors|Items)\.registerSheet/);
  assert.doesNotMatch(source, /Sheet v1/);
});

test("system applications no longer depend directly on FormApplication", async () => {
  const paths = [
    "modules/popout-editor.js",
    "modules/groupmanager-ffg.js",
    "modules/popout-modifiers.js",
    "modules/ffg-destiny-tracker.js",
    "modules/items/item-editor.js",
    "modules/settings/ui-settings.js",
    "modules/importer/swa-importer.js",
    "modules/dice/roll-builder.js",
    "tests/ffg-tests.js",
  ];
  for (const path of paths) {
    const source = await read(path);
    assert.doesNotMatch(source, /extends FormApplication\b/);
    assert.match(source, /FormApplicationV2/);
  }
  const base = await read("modules/applications/form-application-v2.js");
  assert.match(base, /HandlebarsApplicationMixin\(ApplicationV2\)/);
});

test("legacy dialog call sites are hosted by DialogV2", async () => {
  const bridge = await read("modules/applications/legacy-dialog-v2.js");
  assert.match(bridge, /extends DialogV2/);
  const paths = [
    "modules/actors/actor-ffg-options.js",
    "modules/actors/actor-sheet-ffg.js",
    "modules/combat-ffg.js",
    "modules/groupmanager-ffg.js",
    "modules/helpers/character-creator.js",
    "modules/helpers/crew.js",
    "modules/items/item-ffg-options.js",
    "modules/items/item-sheet-ffg.js",
    "modules/swffg-main.js",
    "modules/swffg-migration.js",
  ];
  for (const path of paths) {
    const source = await read(path);
    assert.doesNotMatch(source, /\bnew Dialog\s*\(/);
  }
});


test("v14 removed application and collection aliases are not used", async () => {
  const tours = await read("modules/helpers/tours.js");
  const main = await read("modules/swffg-main.js");
  assert.doesNotMatch(tours, /\.bringToTop\s*\(/);
  assert.match(tours, /\.bringToFront\s*\(/);
  assert.doesNotMatch(main, /game\.macros\.entities/);
});

test("persisted field deletions use native V14 operators", async () => {
  const paths = [
    "modules/swffg-main.js",
    "modules/swffg-migration.js",
    "modules/popout-modifiers.js",
    "modules/actors/actor-sheet-ffg.js",
    "modules/helpers/actor-helpers.js",
    "modules/helpers/item-helpers.js",
    "modules/helpers/modifiers.js",
    "modules/items/item-editor.js",
    "modules/items/item-sheet-ffg.js",
    "modules/importer/import-helpers.js",
    "modules/migration/active-effects-v14.js",
  ];
  for (const path of paths) assert.doesNotMatch(await read(path), /[`"']-=\$?\{/);
  assert.match(await read("modules/compatibility/data-operators.js"), /ForcedDeletion/);
});


test("simple system prompts use DialogV2 factory methods directly", async () => {
  for (const path of [
    "modules/applications/sheet-options.js",
    "modules/helpers/crew.js",
    "modules/swffg-main.js",
  ]) {
    const source = await read(path);
    assert.match(source, /DialogV2\.(?:prompt|wait)\s*\(/);
    assert.doesNotMatch(source, /LegacyDialogV2/);
  }
  const template = await read("templates/dialogs/ffg-sheet-options.html");
  assert.doesNotMatch(template, /<form|dialog-buttons/);
});


test("V14 sheet options are exposed through native ApplicationV2 header controls", async () => {
  for (const path of ["modules/actors/actor-sheet-ffg-v2.js", "modules/items/item-sheet-ffg-v2.js"]) {
    const source = await read(path);
    assert.match(source, /_getHeaderControls\s*\(\)/);
    assert.match(source, /action:\s*["']ffgSheetOptions["']/);
    assert.match(source, /sheetoptions\?\.handler\(\)/);
  }
  for (const path of ["modules/actors/actor-ffg-options.js", "modules/items/item-ffg-options.js"]) {
    assert.doesNotMatch(await read(path), /data-appid|insertBefore/);
  }
});


test("combat choices use V2 adapters and typed initiative results", async () => {
  const source = await read("modules/combat-ffg.js");
  assert.match(source, /new LegacyDialogV2\s*\(/);
  assert.match(source, /DialogV2\.input\s*\(/);
  assert.match(source, /Number\(result\.initiative\)/);
});
