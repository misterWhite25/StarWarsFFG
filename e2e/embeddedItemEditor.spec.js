import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

for (const type of ['itemmodifier', 'itemattachment']) {
  test('embedded editor displays and saves the description for ' + type, async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
    await openGame(page);
    const id = await page.evaluate(async type => {
      const component = {
        type, _id: foundry.utils.randomID(), name: 'Stun',
        system: {
          type: 'weapon', rank: 1, description: '<p>Original <strong>text</strong></p>',
          attributes: {}, itemmodifier: [], rarity: {value: 2}, price: {value: 100}, hardpoints: {value: 1},
        },
      };
      const weapon = await Item.create({type: 'weapon', name: 'Editor test', system: {[type]: [component]}},
        {renderSheet: false});
      return weapon.id;
    }, type);

    try {
      await page.evaluate(async ({id, type}) => {
        const {itemEditor} = await import(`/systems/${game.system.id}/modules/items/item-editor.js`);
        const sourceObject = game.items.get(id);
        await new itemEditor({
          sourceObject, clickedObject: sourceObject.system[type][0], typeChoices: {weapon: 'Weapon'},
        }).render(true);
      }, {id, type});
      const app = page.locator('.ffg-embedded-editor');
      const edit = app.locator('prose-mirror > button.toggle');
      const content = app.locator('prose-mirror .editor-content');
      await expect(content.locator('strong')).toHaveText('text');
      await expect(edit).toHaveAccessibleName(/.+/);
      for (const theme of ['theme-dark', 'theme-light']) {
        await app.evaluate((el, theme) => {
          el.classList.remove('theme-dark', 'theme-light');
          el.classList.add(theme);
        }, theme);
        await expect(content).toHaveCSS('font-weight', '400');
        const button = await edit.boundingBox();
        const body = await content.boundingBox();
        expect(button.x + button.width).toBeGreaterThan(body.x + body.width - 16);
        expect(button.y + button.height).toBeLessThanOrEqual(body.y);
      }

      await edit.click();
      await app.locator('[contenteditable="true"]').fill('Updated text');
      await app.locator('button[data-action="save"]').click();
      await expect.poll(() => page.evaluate(({id, type}) =>
        game.items.get(id).toObject().system[type][0].system.description, {id, type})).toContain('Updated text');
      await app.locator('nav [data-tab="base-mods"]').click();
      await expect(app.locator('.tab[data-tab="base-mods"]')).toBeVisible();
      await app.locator('nav [data-tab="basics"]').click();
      await expect(content).toHaveText('Updated text');
      await app.locator('.window-header [data-action="close"]').click();
      await expect(app).toHaveCount(0);
    } finally {
      await page.evaluate(id => game.items.get(id)?.delete(), id);
    }
  });
}

for (const type of ['itemmodifier', 'itemattachment']) {
  test('only incompatible stats require confirmation on type change for ' + type, async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
    await openGame(page);
    const id = await page.evaluate(async type => {
      const component = {
        type, _id: foundry.utils.randomID(), name: 'Scope', system: {
          type: 'weapon', rank: 1, description: '', attributes: {}, itemmodifier: [],
          rarity: {value: 2}, price: {value: 100}, hardpoints: {value: 1},
        },
      };
      const weapon = await Item.create({type: 'weapon', name: 'Type change', system: {[type]: [component]}},
        {renderSheet: false});
      return weapon.id;
    }, type);
    const app = page.locator('.ffg-embedded-editor');
    const select = app.locator('[name="system.type"]');
    const dialog = page.locator('.dialog.starwarsffg');
    const read = () => page.evaluate(({id, type}) => game.items.get(id).toObject().system[type][0].system, {id, type});
    const open = async () => page.evaluate(async ({id, type}) => {
      const {itemEditor} = await import(`/systems/${game.system.id}/modules/items/item-editor.js`);
      const sourceObject = game.items.get(id);
      await new itemEditor({sourceObject, clickedObject: sourceObject.system[type][0],
        typeChoices: {weapon: 'Weapon', armour: 'Armour', all: 'All'}}).render(true);
    }, {id, type});
    const close = async () => {
      await app.locator('.window-header [data-action="close"]').click();
      await expect(app).toHaveCount(0);
    };
    try {
      await open();
      await expect(app.locator('.fa-triangle-exclamation')).toHaveCount(0);
      await select.selectOption('armour');
      await expect.poll(async () => (await read()).type).toBe('armour');
      await expect(dialog).toHaveCount(0);
      await close();
      await page.evaluate(async ({id, type}) => {
        const weapon = game.items.get(id);
        const component = weapon.toObject().system[type][0];
        const stats = component.system;
        stats.attributes.shared = {modtype: 'Armor Stat', mod: 'encumbrance', value: -1};
        stats.attributes.general = {modtype: 'Stat', mod: 'Wounds', value: 1};
        const incompatible = {modtype: 'Armor Stat', mod: 'soak', value: 2};
        if (type === 'itemattachment') {
          stats.itemmodifier = [{type: 'itemmodifier', _id: foundry.utils.randomID(), name: 'Nested',
            system: {active: true, description: '', rank: 1, attributes: {bonus: incompatible}}}];
        } else stats.attributes.bonus = incompatible;
        await weapon.update({['system.' + type]: [component]});
      }, {id, type});
      await open();
      await select.selectOption('all');
      await expect.poll(async () => (await read()).type).toBe('all');
      await expect(dialog).toHaveCount(0);
      await expect(select).toHaveValue('all');
      const before = await read();
      for (const action of ['no', 'close', 'yes']) {
        await select.selectOption('weapon');
        await expect(dialog.locator('li')).toHaveCount(1);
        await expect(select).toHaveValue('all');
        expect(await read()).toEqual(before);
        await dialog.locator('[data-action="' + action + '"]').click();
        await expect(dialog).toHaveCount(0);
        if (action !== 'yes') {
          await expect(select).toHaveValue('all');
          expect(await read()).toEqual(before);
        }
      }
      await expect(select).toHaveValue('weapon');
      await close();
      const saved = await read();
      expect(saved.type).toBe('weapon');
      expect(saved.attributes.shared).toMatchObject({modtype: 'Weapon Stat', mod: 'encumbrance', value: -1});
      expect(saved.attributes.general).toEqual(before.attributes.general);
      const nested = saved.itemmodifier[0];
      if (type === 'itemattachment') expect(nested._id).toBe(before.itemmodifier[0]._id);
      expect((nested?.system ?? saved).attributes.bonus).toMatchObject({modtype: 'Weapon Stat', mod: 'damage', value: 2});
    } finally {
      await page.evaluate(id => game.items.get(id)?.delete(), id);
    }
  });
}
