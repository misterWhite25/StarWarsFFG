import {expect, test as base} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

async function configureClient(page) {
  await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
  await page.addLocatorHandler(page.locator('.tour-center-step [data-action=exit], #tooltip.tour [data-action=exit]').first(),
    button => button.click());
}

const test = base.extend({
  clients: async ({browser, page, baseURL}, use) => {
    await configureClient(page);
    await openGame(page);
    const users = await page.evaluate(async () => {
      const prefix = 'E2E ' + foundry.utils.randomID(8);
      const data = ['A', 'B'].map(suffix => ({name: prefix + suffix, role: CONST.USER_ROLES.PLAYER}));
      return (await User.createDocuments(data)).map(user => ({id: user.id, name: user.name}));
    });
    const contexts = [];
    const clients = [];
    try {
      for (const user of users) {
        const context = await browser.newContext({baseURL, storageState: {cookies: [], origins: []}});
        contexts.push(context);
        const client = await context.newPage();
        await configureClient(client);
        await client.goto('/join');
        await expect(client.locator('#main-header h1')).toHaveText(process.env.FOUNDRY_TEST_WORLD_TITLE, {timeout: 20_000});
        await client.locator('#join-game-form select[name="userid" i]').selectOption({label: user.name});
        await client.locator('#join-game-form button[name="join"]').click();
        await client.waitForFunction(() => window.game?.ready, null, {timeout: 60_000});
        expect(await client.evaluate(() => ({
          world: game.world.id, id: game.user.id, isGM: game.user.isGM,
        }))).toEqual({world: process.env.FOUNDRY_TEST_WORLD, id: user.id, isGM: false});
        const save = client.getByRole('button', {name: 'Save Player Configuration', exact: true});
        if (await save.isVisible()) await save.click();
        clients.push(client);
      }
      await expect.poll(() => page.evaluate(ids => ids.every(id => game.users.get(id)?.active),
        users.map(user => user.id))).toBe(true);
      await use({gm: page, clients, users});
    } finally {
      await Promise.all(contexts.map(context => context.close()));
      await page.evaluate(ids => User.deleteDocuments(ids), users.map(user => user.id));
    }
  },
});

test.use({actionTimeout: 15_000});
test.setTimeout(120_000);

async function createStockScenario(gm, ids, kind) {
  return gm.evaluate(async ({ids, kind}) => {
    const suffix = foundry.utils.randomID(8);
    const vehicle = kind === 'vehicle';
    const ownership = Object.fromEntries(ids.map(id => [id, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER]));
    const shared = await Actor.create({name: 'Shared stock ' + suffix, type: 'character', ownership}, {renderSheet: false});
    try {
      const actors = await Actor.createDocuments(ids.map((id, i) => ({
        name: 'Kit target ' + suffix + ' ' + i,
        type: vehicle ? 'vehicle' : 'character',
        ownership: {[id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER, default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER},
        ...(vehicle ? {system: {stats: {customizationHardPoints: {value: 1}}}} : {
          items: [{name: 'Kit target armour', type: 'armour', system: {hardpoints: {value: 1}}}],
        }),
      })), {renderSheet: false});
      try {
        const {kitCargoData} = await import(`/systems/${game.system.id}/modules/helpers/kit-workshop.js`);
        const kit = {
          name: 'One kit ' + suffix,
          type: vehicle ? 'shipattachment' : 'itemattachment',
          system: {type: 'armour', hardpoints: {value: 1}, itemmodifier: []},
          effects: [],
        };
        // Use the ordinary stored kit snapshot with no need for an installed compendium.
        const sourceUuid = 'Item.' + foundry.utils.randomID();
        const [stock] = await shared.createEmbeddedDocuments('Item', [kitCargoData(kit, sourceUuid)]);
        return {sourceUuid, stockUuid: stock.uuid, actorIds: [shared.id, ...actors.map(actor => actor.id)],
          targetUuids: actors.map(actor => vehicle ? actor.uuid : actor.items.contents[0].uuid)};
      } catch (error) {
        await Actor.deleteDocuments(actors.map(actor => actor.id));
        throw error;
      }
    } catch (error) {
      await shared.delete();
      throw error;
    }
  }, {ids, kind});
}

for (const kind of ['armour', 'vehicle']) {
  test('two players competing for the last ' + kind + ' kit install it only once', async ({clients: session}) => {
    const {gm, clients, users} = session;
    const fixture = await createStockScenario(gm, users.map(user => user.id), kind);
    try {
      const attempts = await Promise.all(clients.map((client, i) => client.evaluateHandle(async ({targetUuid, stockUuid, sourceUuid}) => {
        const {requestStockInstallation} = await import(`/systems/${game.system.id}/modules/helpers/kit-workshop-stock.mjs`);
        const target = await fromUuid(targetUuid);
        const stock = await fromUuid(stockUuid);
        if (!target?.isOwner || !stock?.parent.isOwner) throw new Error('Invalid shared stock fixture');
        return async () => {
          try {
            await requestStockInstallation(target, stock, {sourceUuid, reviewed: true});
            return 'installed';
          } catch (error) {
            return error.localization?.key ?? error.message;
          }
        };
      }, {targetUuid: fixture.targetUuids[i], stockUuid: fixture.stockUuid, sourceUuid: fixture.sourceUuid})));
      // Both players hold a reference to the same unit before either starts the operation.
      const results = await Promise.all(attempts.map(attempt => attempt.evaluate(install => install())));
      expect(results.slice().sort()).toEqual(['SWFFG.KitWorkshop.StockMissing', 'installed']);
      const expected = results.map(result => Number(result === 'installed'));
      for (const client of [gm, ...clients]) {
        await expect.poll(() => client.evaluate(({stockUuid, targetUuids}) => ({
          stock: Boolean(fromUuidSync(stockUuid)),
          installed: targetUuids.map(uuid => {
            const target = fromUuidSync(uuid);
            return target.documentName === 'Actor'
              ? target.items.filter(item => item.type === 'shipattachment').length
              : target.system.itemattachment.length;
          }),
        }), fixture)).toEqual({stock: false, installed: expected});
      }
    } finally {
      await gm.evaluate(ids => Actor.deleteDocuments(ids), fixture.actorIds);
    }
  });
}

test('character and specialization purchases reach the second player with the right XP', async ({clients: session}) => {
  const {gm, clients, users} = session;
  const [player, observer] = clients;
  const id = await gm.evaluate(async ids => {
    const actor = await Actor.create({
      name: 'E2E XP ' + foundry.utils.randomID(8),
      type: 'character',
      ownership: {[ids[0]]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER, [ids[1]]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER},
      system: {experience: {available: 40, total: 40}},
      items: [{
        name: 'E2E Specialization',
        type: 'specialization',
        system: {talents: {talent0: {name: 'E2E Talent', islearned: false, description: 'Talent used in a Foundry test.'}}},
      }],
    }, {renderSheet: false});
    return actor.id;
  }, users.map(user => user.id));

  const read = client => client.evaluate(actorId => {
    const actor = game.actors.get(actorId);
    const tree = actor.items.find(item => item.type === 'specialization');
    return {
      xp: actor.system.experience.available,
      brawn: actor.system.characteristics.Brawn.value,
      learned: Boolean(tree.system.talents.talent0.islearned),
      log: (actor.flags[game.system.id]?.xpLog ?? []).map(entry => entry.xp.cost),
    };
  }, id);

  try {
    const initial = await read(player);
    const rankCost = (initial.brawn + 1) * 10;
    await player.evaluate(async actorId => { await game.actors.get(actorId).sheet.render({force: true}); }, id);
    await player.locator('[data-buy-action="characteristic"][data-buy-characteristic="Brawn"]').click();
    await player.locator('.dialog [data-action="done"]').click();
    await expect(player.locator('.dialog [data-action="done"]')).toHaveCount(0);
    await expect.poll(() => read(observer)).toEqual({
      xp: 40 - rankCost, brawn: initial.brawn + 1, learned: false, log: [rankCost],
    });

    await player.evaluate(async actorId => {
      const actor = game.actors.get(actorId);
      await actor.sheet.close();
      const tree = actor.items.find(item => item.type === 'specialization');
      await tree.sheet.render({force: true});
    }, id);
    await player.locator('#talent0 [data-buy-talent]').click();
    await player.locator('.dialog [data-action="yes"]').click();
    const final = {xp: 35 - rankCost, brawn: initial.brawn + 1, learned: true, log: [5, rankCost]};
    for (const client of [gm, player, observer]) await expect.poll(() => read(client)).toEqual(final);
  } finally {
    await gm.evaluate(actorId => game.actors.get(actorId).delete(), id);
  }
});

test('manual XP and a retried Force upgrade stay consistent across two players', async ({clients: session}) => {
  const {gm, clients, users} = session;
  const [player, observer] = clients;
  const id = await gm.evaluate(async ids => {
    const actor = await Actor.create({
      name: 'E2E Force and XP ' + foundry.utils.randomID(8),
      type: 'character',
      ownership: {[ids[0]]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER, [ids[1]]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER},
      system: {experience: {available: 40, total: 40}},
      items: [{
        name: 'E2E Sense',
        type: 'forcepower',
        system: {upgrades: {
          upgrade0: {name: 'Control', size: 'single', cost: '5', visible: true, islearned: false,
            'links-top-1': true, attributes: {attrForce: {modtype: 'Stat', mod: 'Soak', value: 1}}},
        }},
      }],
    }, {renderSheet: false});

    const [{activeEffectCreateData}, power] = await Promise.all([
      import(`/systems/${game.system.id}/modules/compatibility/active-effects.js`),
      actor.items.find(item => item.type === 'forcepower'),
    ]);
    await actor.createEmbeddedDocuments('ActiveEffect', [activeEffectCreateData({
      name: 'purchased-e2e-rank', changes: [{key: 'system.experience.available', type: 'add', value: -10}],
    })]);
    if (!power.effects.find(effect => effect.name === 'attrForce')) {
      await power.createEmbeddedDocuments('ActiveEffect', [activeEffectCreateData({
        name: 'attrForce', disabled: true, transfer: true,
        changes: [{key: 'system.stats.soak.value', type: 'add', value: 1}],
      })]);
    }
    return actor.id;
  }, users.map(user => user.id));

  const read = client => client.evaluate(actorId => {
    const actor = game.actors.get(actorId);
    const power = actor.items.find(item => item.type === 'forcepower');
    return {
      xp: actor.system.experience.available,
      total: actor.system.experience.total,
      learned: Boolean(power.system.upgrades.upgrade0.islearned),
      disabled: power.effects.find(effect => effect.name === 'attrForce').disabled,
      entries: (actor.flags[game.system.id]?.xpLog ?? []).map(entry => [entry.action, entry.xp.cost]),
    };
  }, id);

  try {
    await player.evaluate(async actorId => { await game.actors.get(actorId).sheet.render({force: true}); }, id);
    await player.locator('.sheet-tabs [data-tab="xp"]').click();
    await player.locator('.tab.xp.active .xp-adjustment').click();
    await player.locator('.dialog [name="adjustAmount"]').fill('-7');
    await player.locator('.dialog [name="adjustReason"]').fill('E2E adjustment');
    await player.locator('.dialog [data-action="one"]').click();
    const adjusted = {xp: 23, total: 33, learned: false, disabled: true, entries: [['adjusted', -7]]};
    await expect.poll(() => read(observer)).toEqual(adjusted);

    const veto = await player.evaluate(async actorId => {
      const actor = game.actors.get(actorId);
      await actor.sheet.close();
      await actor.items.find(item => item.type === 'forcepower').sheet.render({force: true});
      return Hooks.on('preUpdateActor', (document, changes) => {
        if (document.id === actorId && changes.flags?.[game.system.id]?.xpLog?.[0]?.action === 'purchased') return false;
      });
    }, id);

    const control = player.locator('#upgrade0 [data-buy-action="forcepower-upgrade"]');
    await control.click();
    await player.locator('.dialog [data-action="done"]').click();
    await expect(player.locator('#notifications .notification.error').filter({hasText: 'Control'})).toBeVisible();
    for (const client of [player, observer]) await expect.poll(() => read(client)).toEqual(adjusted);
    await expect(player.locator('.dialog [data-action="done"]')).toHaveCount(0);
    await player.evaluate(hookId => Hooks.off('preUpdateActor', hookId), veto);

    await control.click();
    await player.locator('.dialog [data-action="done"]').click();
    const purchased = {xp: 18, total: 33, learned: true, disabled: false, entries: [['purchased', 5], ['adjusted', -7]]};
    for (const client of [gm, player, observer]) await expect.poll(() => read(client)).toEqual(purchased);
  } finally {
    await gm.evaluate(actorId => game.actors.get(actorId).delete(), id);
  }
});
