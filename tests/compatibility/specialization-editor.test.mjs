import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {loadSystemModule} from "../load-system-module.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
async function loadSheet(drawConnections = () => {}) {
  class Base {
    constructor({document, editable = true}) { this.document = this.item = document; this.options = {editable}; }
    get isEditable() { return true; }
    async _onRender() {}
    _preSyncPartState(_id, _next, prior, state) {
      const body = prior.querySelector('.sheet-body');
      state.scrollPositions = [['.sheet-body', body.scrollTop, body.scrollLeft]];
    }
    _syncPartState(_id, next, _prior, state) {
      if (state.focus) next.querySelector(state.focus)?.focus();
      for (const [selector, scrollTop, scrollLeft] of state.scrollPositions) {
        const element = selector ? next.querySelector(selector) : next;
        Object.assign(element, {scrollTop, scrollLeft});
      }
    }
    _replaceHTML(result, prior) {
      const state = {};
      this._preSyncPartState('sheet', result.sheet, prior, state);
      this._syncPartState('sheet', result.sheet, prior, state);
    }
  }
  class Legacy { _activateFFGListeners() {} }
  const context = vm.createContext({foundry: {applications: {sheets: {ItemSheetV2: Base}, api: {HandlebarsApplicationMixin: value => value}}}, $: value => value, CSS: {escape: value => value}});
  const module = new vm.SourceTextModule(fs.readFileSync(root + "modules/items/item-sheet-ffg-v2.js", "utf8"), {
    context,
    importModuleDynamically: async () => {
      const helper = new vm.SyntheticModule(["annotateTalentMechanisms"], function () { this.setExport("annotateTalentMechanisms", () => {}); }, {context});
      await linkSystemModule(helper, () => {}); await helper.evaluate(); return helper;
    },
  });
  await linkSystemModule(module, specifier => {
    if (specifier.endsWith("book-tree-presentation.js")) {
      return new vm.SyntheticModule(["installBookTreeConnections"], function () {
        this.setExport("installBookTreeConnections", drawConnections);
      }, {context});
    }
    if (specifier.endsWith("legacy-sheet-layout.js")) return new vm.SourceTextModule(fs.readFileSync(root+"modules/applications/legacy-sheet-layout.js","utf8"),{context});
    if (specifier.endsWith("kit-workshop-catalogue.js")) return new vm.SyntheticModule(["openKitWorkshop"], function () { this.setExport("openKitWorkshop", () => {}); }, {context});
    const legacy = specifier.endsWith("item-sheet-ffg.js");
    const names = legacy ? ["ItemSheetFFG"] : ["activateSheetPortrait", "activateEquipmentImagePreview"];
    return new vm.SyntheticModule(names, function () { for (const name of names) this.setExport(name, legacy ? Legacy : () => {}); }, {context});
  });
  await module.evaluate();
  return module.namespace.ItemSheetFFGV2;
}

test("An editable specialization can submit its document name; readonly sheets cannot", async () => {
  const Sheet = await loadSheet();
  const sheet = new Sheet({document: {type: "specialization", flags: {}}});
  let saved;
  sheet._updateObject = (_event, data) => { saved = data; };
  const data = {name: "Custom specialization", "data.universal": true};
  await Sheet._onSubmitForm.call(sheet, {}, {}, {object: data});
  assert.equal(saved.name, "Custom specialization");
  assert.equal(saved["data.universal"], true);
  assert.equal(data.name, "Custom specialization");
  saved = undefined; sheet.options.editable = false;
  await Sheet._onSubmitForm.call(sheet, {}, {}, {object: data});
  assert.equal(saved, undefined);
});

test("Connection controls are exposed only in an editable specialization's edit mode", async () => {
  const Sheet = await loadSheet();
  for (const [type, editing, editable, expected] of [["specialization", true, true, true], ["specialization", false, true, false], ["specialization", true, false, false], ["weapon", true, true, false]]) {
    const sheet = new Sheet({document: {type, flags: {}}, editable});
    const classes = new Set();
    sheet.element = {classList: {toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name)}};
    sheet._activateLegacyTabs = () => {};
    await sheet._onRender({data: {isEditing: editing}}, {});
    assert.equal(classes.has("ffg-book-editing"), expected);
  }
});

test("toggling a specialization talent keeps the viewport and control focused before redrawing its links", async () => {
  const view = (active, top, rootTop, left) => {
    const tab = {active, dataset: {tab: 'talents'}, classList: {toggle(_name, enabled) { tab.active = enabled; }}};
    const body = {
      get scrollTop() { return top; },
      set scrollTop(value) { top = tab.active ? value : 0; },
      scrollLeft: left,
    };
    const input = {
      hasAttribute: attribute => attribute === 'data-manual-talent',
      closest: () => ({id: 'talent9'}),
      focus() { input.focused = true; },
    };
    return {
      tab, body, input, scrollTop: rootTop, scrollLeft: 0,
      querySelector: selector => ({
        '.sheet-body > .tab.active[data-tab]': tab.active ? tab : null,
        '.sheet-body': body,
        ':focus': input,
        '#talent9 [data-manual-talent]': input,
      })[selector],
      querySelectorAll: () => [tab],
    };
  };
  const old = view(true, 390, 25, 30);
  const next = view(false, 0, 0, 0);
  let redrawn = false;
  const Sheet = await loadSheet(() => {
    assert.equal(next.body.scrollTop, 390);
    assert.equal(next.body.scrollLeft, 30);
    assert.equal(next.scrollTop, 25);
    assert.equal(next.input.focused, true);
    redrawn = true;
  });
  const sheet = new Sheet({document: {type: 'specialization', flags: {}}});
  sheet._replaceHTML({sheet: next}, old, {});
  assert.equal(redrawn, true);
});

test("The name editor stays out of the book header and is gated by permission and edit mode", () => {
  const template = fs.readFileSync(root + "templates/items/ffg-specialization-sheet.html", "utf8");
  const header = template.slice(template.indexOf("<header"), template.indexOf("</header>"));
  assert.doesNotMatch(header, /<input/);
  assert.match(template, /{{#unless isReadOnly}}{{#if data\.isEditing}}[\s\S]*?<input name="name" type="text" value="{{item\.name}}"[\s\S]*?{{\/if}}{{\/unless}}/);
  const css = fs.readFileSync(root + "styles/v14-sheets.css", "utf8");
  assert.match(css, /\.ffg-specialization-tree \.specialization-talent \.talent-connections \{display:none;/);
  assert.match(css, /\.ffg-specialization-tree\.ffg-book-editing \.specialization-talent \.talent-connections \{display:block;/);
});

test("existing talent links share the acquired rank budget across trees and unlock adjacent slots", async () => {
  const {namespace} = await loadSystemModule('helpers/advancement.js', vm.createContext({}), {
    'helpers/actor-helpers.js': {xpLogEarn: assert.fail, xpLogSpend: assert.fail}
  });
  const direct = {id: 'direct', name: 'Endurci', type: 'talent', system: {ranks: {ranked: true, current: 1}}};
  const owned = {name: 'Endurci', isRanked: true, islearned: false};
  const first = {id: 'first', type: 'specialization', system: {talents: {talent5: owned, talent9: {name: 'Suite', 'links-top-1': true}}},
    flags: {[SYSTEM_ID]: {existingTalentSlots: {talent5: direct.id}}}};
  const second = {id: 'second', type: 'specialization', system: {talents: {talent5: owned}}};
  const trees = [first, second];
  assert.equal(namespace.specializationTalentLinkOptions(first, 'talent5', trees, [direct]).length, 1);
  assert.equal(namespace.specializationTalentLinkOptions(second, 'talent5', trees, [direct]).length, 0);
  const progress = namespace.advancementTree(first, trees, {standaloneTalents: [direct]});
  assert.equal(progress.automatic.has('talent5'), true);
  assert.equal(progress.local.has('talent5'), false);
  assert.equal(progress.open.has('talent9'), true);
  assert.equal(namespace.advancementTree(first, trees).learned.has('talent5'), false);
  direct.system.ranks.current = 2;
  assert.equal(namespace.specializationTalentLinkOptions(second, 'talent5', trees, [direct]).length, 1);
});

test("only a GM in character edit mode can link and unlink an acquired talent without spending XP", async () => {
  const events = [];
  let action = 'link';
  const user = {isGM: false};
  const context = vm.createContext({
    foundry: {
      appv1: {sheets: {ItemSheet: class {}}},
      applications: {api: {DialogV2: {wait: async dialog => {
        events.push(dialog.buttons.map(button => button.action));
        return dialog.buttons.find(button => button.action === action).callback(null, {form: {}});
      }}}},
    },
    game: {user, i18n: {localize: key => key, format: key => key}},
    document: {createElement: () => ({append() {}})},
    FormData: class { get() { return 'direct'; } },
    ui: {notifications: {warn: assert.fail}},
  });
  const talent = {id: 'direct', type: 'talent', name: 'Endurci', system: {ranks: {ranked: true, current: 1}}};
  const links = {};
  const exp = {available: 0, total: 0};
  const owner = {isOwner: true, sheet: {_manualEditMode: true}, system: {experience: exp}};
  const updates = [];
  const item = {
    id: 'tree', type: 'specialization', actor: owner,
    flags: {[SYSTEM_ID]: {existingTalentSlots: links}},
    system: {talents: {talent1: {name: 'Endurci', isRanked: true}}},
    async update(fields) {
      updates.push(Object.entries(fields)[0]);
      const [path, value] = updates.at(-1);
      if (path.endsWith('.-=talent1')) delete links.talent1;
      else links.talent1 = value;
    },
  };
  owner.items = [item, talent];
  const modules = new Map([
    ['../helpers/sheet-text-cache.mjs', ['enrichedSheetText', 'enrichTreeDescriptions']],
    ['../helpers/item-view-data.mjs', ['summarizeItemQualities', 'careerSkillChoices', 'modifierChoicesForSkills']],
    ['../applications/legacy-dialog-v2.js', ['LegacyDialogV2']],
    ['../compatibility/data-operators.js', ['deleteDataField']],
    ['../helpers/actor-helpers.js', ['default', 'xpLogSpend', 'xpLogEarn']],
    ['./actor-helpers.js', ['xpLogSpend', 'xpLogEarn']],
    ['../helpers/equipment-kits.mjs', ['kitDescription']],
    ['../helpers/item-attachments.js', ['applyItemAttachment', 'transferItemEffects']],
    ['./item-helpers.js', ['default']],
    ['./item-editor.js', ['forcePowerEditor', 'itemEditor']],
  ]);
  const module = new vm.SourceTextModule(fs.readFileSync(root + 'modules/items/item-sheet-ffg.js', 'utf8'), {context});
  const realAdvancement = new vm.SourceTextModule(fs.readFileSync(root + 'modules/helpers/advancement.js', 'utf8'), {context});
  const specialization = new vm.SourceTextModule(fs.readFileSync(root + 'modules/helpers/specialization-purchases.js', 'utf8'), {context});
  await linkSystemModule(module, specifier => {
    if (specifier === '../helpers/specialization-purchases.js') return specialization;
    if (specifier === './advancement.js') return realAdvancement;
    if (specifier === '../helpers/advancement.js') return realAdvancement;
    const names = modules.get(specifier) ?? ['default'];
    return new vm.SyntheticModule(names, function () {
      for (const name of names) this.setExport(name, assert.fail);
    }, {context});
  });
  await module.evaluate();
  const sheet = new module.namespace.ItemSheetFFG();
  sheet.isEditable = true;
  sheet.item = item;
  await sheet._linkExistingSpecializationTalent('talent1');
  user.isGM = true;
  owner.sheet._manualEditMode = false;
  await sheet._linkExistingSpecializationTalent('talent1');
  assert.equal(events.length, 0);
  owner.sheet._manualEditMode = true;
  await sheet._linkExistingSpecializationTalent('talent1');
  assert.equal(links.talent1, talent.id);
  action = 'unlink';
  await sheet._linkExistingSpecializationTalent('talent1');
  assert.equal(links.talent1, undefined);
  assert.deepEqual(updates, [
    [`flags.${SYSTEM_ID}.existingTalentSlots.talent1`, 'direct'],
    [`flags.${SYSTEM_ID}.existingTalentSlots.-=talent1`, null],
  ]);
  assert.deepEqual(owner.system.experience, {available: 0, total: 0});
  assert.equal(talent.system.ranks.current, 1);
  assert.equal(item.system.talents.talent1.islearned, undefined);
});
