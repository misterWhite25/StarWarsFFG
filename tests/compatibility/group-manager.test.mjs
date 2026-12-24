import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {loadSystemModule} from "../load-system-module.mjs";

async function setup() {
  const values = new Map([["pcListMode", "active"], ["dPoolLight", 2], ["dPoolDark", 3]]);
  const previews = [];
  const notifications = [];
  const createActor = (id, name, owned) => {
    const experience = {available: 5, total: 15};
    const actor = {
      id, name, type: "character", visible: true,
      system: {experience, obligationlist: {obligation: {type: "Debt", magnitude: 5}}},
      _source: {system: {experience}},
      updates: [],
      log: [],
      testUserPermission: (_user, permission) => owned && permission === "OWNER",
      getFlag: () => actor.log,
      async update(data) {
        actor.updates.push(data);
        experience.available = data["system.experience.available"];
        experience.total = data["system.experience.total"];
        actor.log = data[`flags.${SYSTEM_ID}.xpLog`];
        return actor;
      },
    };
    return actor;
  };
  const jan = createActor("jan", "Jan", false);
  const online = createActor("online", "Online", true);
  const offline = createActor("offline", "Offline", true);
  const actors = [jan, online, offline];
  actors.get = id => actors.find(actor => actor.id === id);
  const game = {
    actors, user: {isGM: true},
    users: {contents: [
      {active: true, isGM: false, character: online}, {active: true, isGM: false, character: online},
      {active: false, isGM: false, character: offline},
    ]},
    settings: {get: (_scope, key) => values.get(key), set: async (_scope, key, value) => values.set(key, value)},
    i18n: {localize: key => key, format: key => key},
  };
  let action = "grant";
  let amount = "10";
  const context = vm.createContext({
    game, CONFIG: {FFG: {}, logger: {error: assert.fail}},
    Hooks: {on() {}},
    foundry: {
      canvas: {layers: {CanvasLayer: class {}}},
      applications: {
        handlebars: {async renderTemplate(_path, data) { previews.push(data.recipients); return ""; }},
        api: {DialogV2: {async wait({buttons}) {
          const button = buttons.find(entry => entry.action === action);
          return button.callback ? button.callback(null, {form: {}}) : action;
        }}},
      },
    },
    FormData: class {get(key) { return key === "amount" ? amount : "Session"; }},
    ui: {notifications: {
      info: message => notifications.push(message),
      warn: message => notifications.push(message),
      error: assert.fail,
    }},
  });
  const {namespace} = await loadSystemModule("groupmanager-ffg.js", context, {
    "applications/form-application-v2.js": {FormApplicationV2: class {}},
    "helpers/chat.js": {getRollMessageOptions: assert.fail},
    "helpers/migration.js": {migrateDataToSystem: assert.fail},
  });
  const {namespace: destiny} = await loadSystemModule("helpers/reviewed-destiny.js", context);
  return {sheet: new namespace.GroupManager(), jan, online, offline, game, previews, notifications, values, destiny,
    choose: value => { action = value; }, amount: value => { amount = value; }};
}

test("the roster deduplicates connected actors and makes offline characters reachable to the GM", async () => {
  const {sheet, game} = await setup();
  assert.deepEqual(sheet.getData().characters.map(actor => actor.id), ["online"]);
  assert.equal(sheet.getData().obligations.length, 1);
  sheet.rosterMode = "owned";
  assert.deepEqual(sheet.getData().characters.map(actor => actor.id), ["offline", "online"]);
  sheet.rosterMode = "all";
  assert.deepEqual(sheet.getData().characters.map(actor => actor.id), ["jan", "offline", "online"]);
  assert.equal(sheet.getData().obligations.length, 1);
  game.user.isGM = false;
  assert.deepEqual(sheet.getData().characters.map(actor => actor.id), ["online"]);
});

test("XP is granted once per previewed character, in one update with the journal entry", async () => {
  const {sheet, jan, online, offline, previews, notifications, choose, amount} = await setup();
  await sheet._grantXP([]);
  assert.equal(previews.length, 0);
  choose("cancel");
  await sheet._grantXP(["jan"]);
  assert.equal(jan.updates.length, 0);
  choose("grant");
  amount("1.5");
  await sheet._grantXP(["jan"]);
  assert.equal(jan.updates.length, 0);
  assert.equal(notifications.at(-1), "SWFFG.GroupOverview.InvalidXP");
  amount("10");
  await sheet._grantXP(["jan", "jan", "offline"]);
  assert.deepEqual(Array.from(previews.at(-1), entry => entry.name), ["Jan", "Offline"]);
  assert.equal(online.updates.length, 0);
  for (const actor of [jan, offline]) {
    assert.equal(actor.updates.length, 1);
    assert.deepEqual(actor.system.experience, {available: 15, total: 25});
    assert.equal(actor.log[0].action, "granted");
    assert.equal(actor.log[0].description, "Session");
    assert.equal(actor.log[0].xp.cost, 10);
    assert.equal(actor.log[0].xp.available, 15);
  }
});

test("editing one Destiny counter and flipping a point use the same serialized pool", async () => {
  const {values, destiny} = await setup();
  await Promise.all([destiny.setDestinyPoolSide("light", 5), destiny.changeDestinyPool(1, -1)]);
  assert.equal(values.get("dPoolLight"), 6);
  assert.equal(values.get("dPoolDark"), 2);
  await assert.rejects(destiny.setDestinyPoolSide("dark", -1));
  assert.equal(values.get("dPoolDark"), 2);
});
