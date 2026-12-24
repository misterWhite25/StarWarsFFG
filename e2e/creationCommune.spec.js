import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

async function increaseSkill(step, mode, key) {
  const row = step.locator('.skill[data-ability="' + key + '"]');
  await row.locator('[data-mode="' + mode + '"][data-direction="increase"]').click();
  // Each purchase rebuilds the preview and replaces the controls.
  await expect(row.locator('.careerskill-rank')).toHaveValue('1');
}

test('Création guidée - des huit étapes à la fiche de personnage', async ({page}) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    localStorage.setItem('core.noCanvas', 'true');
    localStorage.setItem('core.language', JSON.stringify('fr'));
    localStorage.setItem('core.maxFPS', '10');
  });
  await openGame(page);
  const core = 'swffg-compendium-bilingual-steelers-core_rule';
  const active = await page.evaluate(id => Boolean(game.modules.get(id)?.active), core);
  test.skip(!active, 'Requires the Steelers Core Rule module and Babele');
  await page.evaluate(() => {
    foundry.nue.Tour.activeTour?.exit();
    ui.sidebar.changeTab('actors', 'primary');
    if (!ui.sidebar.expanded) ui.sidebar.expand();
  });
  await expect(page.locator('#actors').getByRole('button', {name: 'Création manuelle'})).toBeVisible();
  const previewIds = () => page.evaluate(() => game.actors
    .filter(actor => actor.getFlag(game.system.id, 'wizardPreviewOwner')).map(actor => actor.id).sort());
  const previousPreviews = await previewIds();
  await page.locator('#ffgCharacterWizard').click();
  const wizard = page.locator('.charCreator');
  const step = wizard.locator('.tab.active');
  const next = wizard.locator('[data-direction="forward"]');
  await expect(step).toHaveAttribute('data-tab', 'background');
  await expect(step.locator('#culture option')).toHaveCount(5);
  await expect(step.locator('#starting-trait optgroup')).toHaveCount(4);
  await expect(wizard.locator('.wizard-header')).toBeVisible();

  const rules = step.getByLabel('Gamme de jeu');
  const budget = wizard.locator('.wizard-budget');
  const bonus = step.locator('#startingBonus');
  const startingObligation = await page.evaluate(() => game.settings.get(game.system.id, 'defaultObligation'));
  await expect(rules).toHaveValue('fad');
  await expect(budget.locator('dt').last()).toHaveText('Moralité');
  await rules.selectOption('aor');
  await expect(budget.locator('dt').last()).toHaveText('Devoir');
  await expect(bonus.locator('option[value="5xp"]')).toContainText('-5 en Devoir');
  await rules.selectOption('eote');
  await expect(budget.locator('dt').last()).toHaveText('Obligation');
  await expect(bonus.locator('option[value="5xp"]')).toContainText('+5 en Obligation');
  await step.locator('#startingBonus + .ss-main').click();
  await page.locator('.ss-option:visible').filter({hasText: '+5 XP de départ, +5 en Obligation'}).click();
  await expect(budget.locator('dd').last()).toHaveText(String(startingObligation + 5));

  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'species', {timeout: 20_000});
  await expect(next).toBeDisabled();
  const species = step.locator('#species tbody tr');
  await expect(species).toHaveCount(20);
  const human = await page.evaluate(async id => {
    const pack = game.packs.get(id + '.en-species');
    const items = await pack.getDocuments();
    const actor = items.find(item => /^(humain|human)$/i.test(item.name));
    return actor && {name: actor.name, uuid: actor.uuid};
  }, core);
  expect(human).toBeTruthy();
  await step.locator('input[type="search"]').fill(human.name);
  const humanRow = species.filter({has: page.locator('[data-source="' + human.uuid + '"]')});
  await humanRow.locator('.species-spend').click();
  const choices = step.locator('.wizard-species-choices');
  await expect(choices).toContainText('2 compétences hors carrière différentes');
  await expect(next).toBeDisabled();
  await choices.getByRole('button', {name: 'Choisir les compétences'}).click();
  const picker = page.locator('dialog.ffg-species-choices-dialog');
  await expect(picker.locator('select option:checked')).toHaveText(['Choisir…', 'Choisir…']);
  await picker.getByLabel('Compétence de départ 1').selectOption('Charm');
  await picker.getByLabel('Compétence de départ 2').selectOption('Brawl');
  await picker.locator('[data-action="ok"]').click();
  await expect(choices).toContainText('Charme (+1)');
  await expect(choices).toContainText('Pugilat (+1)');
  await expect(next).toBeEnabled();
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'career', {timeout: 20_000});
  await expect(step.locator('#careers tbody tr .career-spend').first()).toBeVisible();
  const chosenCareer = await page.evaluate(async id => {
    const actor = await game.packs.get(id + '.en-talents').getDocument('59c9e1b0e5a5fb4a');
    return actor && {name: actor.name, uuid: actor.uuid};
  }, core);
  expect(chosenCareer).toBeTruthy();
  await step.locator('input[type="search"]').fill(chosenCareer.name);
  await step.locator('.career-spend[data-source="' + chosenCareer.uuid + '"]').click();
  // Brawl was selected as a non-career grant, but is a bounty hunter career skill.
  await expect(wizard.locator('.wizard-species-conflict')).toContainText('Pugilat');
  await expect(next).toBeDisabled();

  await wizard.locator('[data-direction="back"]').click();
  const fixed = await page.evaluate(async id => {
    const source = await game.packs.get(id + '.en-species').getDocuments();
    const item = source.find(item => item.flags?.['swffg-compendium-bilingual']?.startingGrants?.key === 'csg-8-0');
    return {name: item.name, uuid: item.uuid,
      brawn: Number(item.system.attributes.Brawn.value), willpower: Number(item.system.attributes.Willpower.value)};
  }, core);
  await step.locator('input[type="search"]').fill(fixed.name);
  await step.locator('.species-spend[data-source="' + fixed.uuid + '"]').click();
  await expect(choices).toHaveCount(0);
  await expect(next).toBeEnabled();
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'career');
  await expect(wizard.locator('.wizard-species-conflict')).toHaveCount(0);
  const careerRanks = ['Athletics', 'Brawl', 'Perception', 'Vigilance'];
  for (const key of careerRanks) {
    await expect(next).toBeDisabled();
    await increaseSkill(step, 'career', key);
  }
  await expect(next).toBeEnabled();
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'specialization');
  const assassin = step.locator('#specializations tbody tr').filter({has: page.getByText('Assassin', {exact: true})});
  await assassin.locator('.specialization-spend').click();
  const specializationRanks = ['Melee', 'Stealth'];
  for (const key of specializationRanks) await increaseSkill(step, 'specialization', key);
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'xp_spend');
  const xp = budget.locator('dd').first();
  // Abednedo starts with 110 XP, plus the 5 XP obligation bonus.
  await expect(xp).toHaveText('115 / 115');
  await increaseSkill(step, 'purchase', 'Streetwise');
  await expect(xp).toHaveText('110 / 115');
  await step.locator('section.specializations details > summary').first().click();
  await expect(step.locator('.specialization-grid').first()).toBeVisible();
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'motivation');
  const suggestions = step.locator('#motivations .motivation-spend');
  await expect(suggestions.first()).toBeVisible();
  const choice = await suggestions.first().getAttribute('data-source');
  await suggestions.first().click();
  const selected = step.locator('#selected_motivations .motivation-refund');
  await expect(selected).toHaveCount(1);
  await selected.click();
  await expect(selected).toHaveCount(0);
  await step.locator('.motivation-spend[data-source="' + choice + '"]').click();
  await expect(selected).toHaveCount(1);
  await step.locator('.motivation-manual').click();
  const popup = page.locator('.ffg-motivation-dialog');
  await popup.locator('[name="motivationName"]').fill('Protéger la station');
  await popup.locator('[name="motivationType"]').fill('Solidarité');
  await popup.locator('[name="motivationDescription"]').fill('Sauver les habitants.');
  await popup.getByRole('button', {name: 'Ajouter une motivation'}).click();
  await expect(selected).toHaveCount(2);
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'gear', {timeout: 30_000});
  const equipment = await page.evaluate(() => game.packs.has('swffg-compendium-bilingual-steelers-equipment.en-items'));
  if (equipment) {
    const credits = budget.locator('dd').nth(1);
    const initialCredits = Number((await credits.innerText()).split('/')[0]);
    await step.locator('input[type="search"]').fill('Matraque');
    const baton = step.locator('#buy_gear tbody tr').filter({has: page.getByText('Matraque', {exact: true})});
    await baton.locator('.credit-spend').click();
    await expect(step.locator('#purchased_gear tbody tr')).toHaveCount(1);
    await expect(credits).toHaveText((initialCredits - 15) + ' / ' + initialCredits);
  }
  await wizard.locator('[data-direction="back"]').click();
  await expect(selected).toHaveCount(2);
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'gear');
  await next.click();
  await expect(step).toHaveAttribute('data-tab', 'review');
  await expect(step.locator('.wizard-review-identity dd')).toHaveText([fixed.name, chosenCareer.name, 'Assassin']);
  await expect(step.locator('.wizard-review-choices').getByText('5 XP', {exact: true})).toHaveCount(1);
  if (equipment) await expect(step.locator('.wizard-review-grid')).toContainText('Matraque');
  const characterName = step.getByRole('textbox', {name: 'Nom du personnage'});
  await expect(characterName).toHaveAttribute('placeholder', /Nouveau PJ de .+/);
  const name = 'Kaél "Vif" Naru';
  await characterName.fill('  ' + name + '  ');
  await wizard.locator('[data-direction="back"]').click();
  await expect(step).toHaveAttribute('data-tab', 'gear');
  await next.click();
  await expect(characterName).toHaveValue('  ' + name + '  ');
  await expect(step.locator('.wizard-review-motivations li')).toHaveCount(2);
  await expect(step.locator('.wizard-review-motivations')).toContainText('Sauver les habitants.');
  const known = await page.evaluate(() => game.actors.map(actor => actor.id));
  await wizard.getByRole('button', {name: 'Confirmer la création', exact: true}).click();
  await expect(wizard).toHaveCount(0, {timeout: 20_000});
  const saved = await page.evaluate(async ids => {
    const actor = game.actors.find(actor => !ids.includes(actor.id) &&
      actor.items.some(item => item.type === 'career') && actor.items.some(item => item.type === 'specialization'));
    if (!actor) throw Error('Missing character after confirmation');
    try {
      return {
        name: actor.name,
        tokenName: actor.prototypeToken.name,
        startingRanks: actor.getFlag(game.system.id, 'startingSkillRanks'),
        startingStats: actor.getFlag(game.system.id, 'automaticStats'),
        speciesId: actor.items.find(item => item.type === 'species').id,
        skills: Object.fromEntries(Object.entries(actor.system.skills).map(([key, skill]) => [key, skill.rank])),
        experience: actor.system.experience,
        inventory: actor.items.filter(item => item.type === 'weapon').map(item => item.name),
        motivations: actor.items.filter(item => item.type === 'motivation').map(item => [item.name, item.system.type]),
        obligation: actor.system.obligation.value,
      };
    } finally {
      await actor.sheet.close({animate: false});
      await actor.delete();
    }
  }, known);
  expect(saved.name).toBe(name);
  expect(saved.startingStats).toEqual({speciesId: saved.speciesId,
    creationBrawn: fixed.brawn, creationWillpower: fixed.willpower});
  expect(saved.tokenName).toBe(name);
  expect(saved.startingRanks).toEqual({career: careerRanks, specialization: specializationRanks});
  for (const key of [...careerRanks, ...specializationRanks, 'Streetwise', 'Knowledge: Xenology']) {
    expect(saved.skills[key], key).toBe(1);
  }
  expect(saved.experience).toMatchObject({available: 110, total: 115});
  if (equipment) expect(saved.inventory).toEqual(['Matraque']);
  expect(saved.motivations).toHaveLength(2);
  expect(saved.motivations).toContainEqual(['Protéger la station', 'Solidarité']);
  expect(saved.obligation).toBe(startingObligation + 5);
  await expect.poll(previewIds).toEqual(previousPreviews);
});
