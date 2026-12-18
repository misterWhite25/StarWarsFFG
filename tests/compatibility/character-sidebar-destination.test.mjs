import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

test('token sheet destinations are independent per user and keep GM pins separate', async () => {
  const gm = {id: 'gm', isGM: true};
  const firstPlayer = {id: 'first', isGM: false};
  const secondPlayer = {id: 'second', isGM: false};
  const makeActor = (id, owners, type = 'character') => ({
    id, name: id, type, flags: {}, items: [], system: {stats: {}, characteristics: {}},
    testUserPermission: (user, level) => level === 'OWNER' && (user.isGM || owners.includes(user.id)),
  });
  const owners = [firstPlayer.id, secondPlayer.id];
  const base = makeActor('character', owners);
  const token = {
    uuid: 'Scene.test.Token.character', documentName: 'Token', actorId: base.id,
    name: 'Selected token', actor: makeActor(base.id, owners),
  };
  const tokens = new Map([[token.uuid, token]]);
  const otherBase = makeActor('other', []);
  const actors = [base, otherBase];
  actors.get = id => actors.find(actor => actor.id === id);
  const registration = new Map();
  const preferences = new Map();
  const init = [];
  const hooks = new Map();
  const apps = new Map();
  class SidebarTab {
    active = false;
    activate() { this.active = true; }
    async render() {}
    async _prepareContext() { return {}; }
  }
  const game = {
    user: gm,
    i18n: {localize: key => key},
    actors,
    settings: {
      register(_system, key, config) { registration.set(key, config); },
      get(_system, key) {
        const config = registration.get(key);
        const owner = config.scope === 'user' ? game.user.id : 'world';
        return preferences.get(owner)?.get(key) ?? config.default;
      },
      async set(_system, key, value) {
        const config = registration.get(key);
        assert.equal(config.scope, 'user');
        if (!preferences.has(game.user.id)) preferences.set(game.user.id, new Map());
        preferences.get(game.user.id).set(key, value);
        config.onChange(value);
      },
    },
  };
  const ui = {};
  const context = vm.createContext({
    Hooks: {on(name, callback) { hooks.set(name, callback); }, once(name, callback) { if (name === 'init') init.push(callback); }},
    CONFIG: {ui: {sidebar: {TABS: {chat: {}}}}, FFG: {characteristics: {}}},
    foundry: {applications: {instances: apps, api: {HandlebarsApplicationMixin: base => base}, sidebar: {AbstractSidebarTab: SidebarTab}}},
    game, ui, fromUuidSync: uuid => tokens.get(uuid),
    document: {createElement: () => ({}), head: {append() {}}},
    URL: class { href = 'character-sidebar.css'; },
  });
  await loadSystemModule('helpers/character-sidebar.mjs', context);
  for (const callback of init) callback();

  const gmKey = 'gmTokenSheetDestination';
  const playerKey = 'playerTokenSheetDestination';
  for (const key of [gmKey, playerKey]) {
    assert.equal(registration.get(key)?.scope, 'user', key);
    assert.equal(registration.get(key).default, 'standard');
  }
  const tabsFor = user => {
    game.user = user;
    const sidebar = new context.CONFIG.ui.ffgCharacters();
    ui.ffgCharacters = sidebar;
    return sidebar;
  };

  preferences.set(gm.id, new Map([[gmKey, 'sidebar']]));
  const gmTab = tabsFor(gm);
  const pins = [];
  gmTab.setPinned = async (...pin) => { pins.push(pin); };
  assert.equal(gmTab.showSceneToken(token), true);
  assert.deepEqual(pins, [[base.id, true, token]]);

  const firstTab = tabsFor(firstPlayer);
  const playerPins = [];
  firstTab.setPinned = async (...pin) => { playerPins.push(pin); };
  assert.equal(firstTab.showSceneToken(token), false);

  preferences.set(firstPlayer.id, new Map([[playerKey, 'sidebar']]));
  assert.equal(firstTab.showSceneToken({...token, actor: makeActor(base.id, [])}), false);
  assert.equal(firstTab.showSceneToken({...token, actor: makeActor(base.id, owners, 'vehicle')}), false);
  assert.equal(firstTab.showSceneToken({...token, actorId: otherBase.id}), false);
  preferences.set('world', new Map([['enableCharacterSidebar', false]]));
  assert.equal(firstTab.showSceneToken(token), false);
  preferences.delete('world');

  assert.equal(firstTab.showSceneToken(token), true);
  assert.equal(firstTab.selected, base.id);
  assert.equal(firstTab.active, true);
  const view = await firstTab._prepareContext({});
  assert.equal(view.tokenUuid, token.uuid);
  assert.equal(view.character.name, token.name);
  assert.equal(view.hasTalents, false);
  assert.equal(view.hasEquipment, false);
  token.actor.items.push({type: 'weapon', system: {equippable: {equipped: false}}});
  token.actor.items.get = id => token.actor.items.find(item => item.id === id);
  token.actor.talentList = [{name: 'Increase a characteristic', itemId: 'creation'}];
  const empty = await firstTab._prepareContext({});
  assert.equal(empty.hasTalents, false);
  assert.equal(empty.hasEquipment, false);
  token.actor.talentList.push({name: 'Quick Draw', itemId: 'talent'});
  token.actor.items[0].system.equippable.equipped = true;
  firstTab.query = 'unmatched search';
  const filled = await firstTab._prepareContext({});
  assert.equal(filled.hasTalents, true);
  assert.equal(filled.hasEquipment, true);
  tokens.delete(token.uuid);
  const fallback = await firstTab._prepareContext({});
  assert.equal(fallback.tokenUuid, undefined);
  assert.equal(fallback.character.name, base.name);
  assert.equal(fallback.hasTalents, false);
  assert.equal(fallback.hasEquipment, false);

  const secondTab = tabsFor(secondPlayer);
  assert.equal(secondTab.showSceneToken(token), false);
  assert.equal(secondTab.active, false);
  assert.deepEqual(playerPins, []);
  assert.deepEqual(pins, [[base.id, true, token]]);

  let nextChoice;
  let dialog;
  context.foundry.applications.api.DialogV2 = {async wait(options) { dialog = options; return nextChoice; }};
  const elements = [];
  const title = {after: button => elements.unshift(button)};
  const lock = {
    get previousElementSibling() { return elements[0]; },
    before: button => elements.unshift(button),
  };
  const header = {
    ownerDocument: {
      createElement: tag => ({
        tag, attributes: {},
        get outerHTML() { return '<p>' + this.textContent + '</p>'; },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, callback) { this[name] = callback; },
      }),
    },
    querySelector: selector => ({
      '.window-title': title,
      '.ffg-edit-mode-toggle': lock,
      '.ffg-sheet-token-destination': elements[0],
    })[selector],
  };
  const fullSheet = {
    actor: base,
    element: {querySelector: selector => selector === '.window-header' ? header : null},
  };
  const renderSheet = hooks.get('renderActorSheetFFGV2');
  game.user = gm;
  renderSheet(fullSheet);
  assert.equal(elements.length, 0);
  game.user = firstPlayer;
  renderSheet({...fullSheet, actor: otherBase});
  assert.equal(elements.length, 0);
  renderSheet(fullSheet);
  renderSheet(fullSheet);
  assert.equal(elements.length, 1);

  const button = lock.previousElementSibling;
  assert.equal(button.tag, 'button');
  assert.match(button.className, /header-control.*fa-address-card/);
  assert.equal(button.attributes['aria-haspopup'], 'dialog');
  const sidebarSelect = {value: 'sidebar'};
  apps.set('test-sheet', fullSheet);
  ui.ffgCharacters = firstTab;
  firstTab.element = {querySelector: () => sidebarSelect};

  let propagated = true;
  const click = {stopPropagation() { propagated = false; }};
  nextChoice = null;
  await button.click(click);
  assert.deepEqual(Array.from(dialog.buttons, choice => [choice.action, choice.default]), [
    ['standard', false], ['sidebar', true],
  ]);
  assert.equal(preferences.get(firstPlayer.id).get(playerKey), 'sidebar');
  nextChoice = 'standard';
  await button.click(click);
  assert.equal(propagated, false);
  assert.equal(preferences.get(firstPlayer.id).get(playerKey), 'standard');
  assert.equal(sidebarSelect.value, 'standard');
  assert.equal(firstTab.showSceneToken(token), false);
  assert.equal(preferences.get(gm.id).get(gmKey), 'sidebar');
});
