import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function journal(theme, enrichHTML) {
  const enrichers = [];
  const game = {settings: {get: () => theme}, i18n: {lang: 'fr'}};
  const context = vm.createContext({game, CONFIG: {TextEditor: {enrichers}}, document: {
    createElement: tag => ({
      tag, classList: {add(...classes) { this.classes = classes; }},
      get outerHTML() { return '<span class="' + this.classList.classes.join(' ') + '">' + this.textContent + '</span>'; },
    }),
  }, foundry: {applications: {ux: {TextEditor: {enrichHTML}}}}});
  return {api: (await loadSystemModule('helpers/journal.js', context)).namespace, game, enrichers};
}

test('dice enrichment preserves both code formats, adjacent dice, theme glyphs and literal text', async () => {
  for (const theme of ['starwars', 'genesys']) {
    const {api, enrichers} = await journal(theme);
    api.register_dice_enricher();
    assert.equal(enrichers.length, 1);
    const {pattern, enricher} = enrichers[0];
    const text = '[aB][PROFICIENCY]:FORCEPIP:[restricted][Th]:triumph:[de] :forcepoint: [easy] [space] :average:';
    const rendered = text.replace(pattern, token => {
      const element = enricher([token]);
      assert.equal(element.tag, 'span');
      assert.equal(element.classList.classes[0], 'dietype');
      return element.classList.classes.slice(1).join('.') + '=' + element.textContent + '|';
    });
    const output = 'starwars.ability=d|starwars.proficiency=c|' + theme + '.forcepoint=Y|' + theme + '.remsetback=z|' +
      theme + '.threat=' + (theme === 'starwars' ? 't' : 'h') + '|' + theme + '.triumph=' + (theme === 'starwars' ? 'x' : 't') +
      '|' + theme + '.despair=' + (theme === 'starwars' ? 'y' : 'd') + '| :forcepoint: [easy] [space] ' + theme + '.difficulty=di|';
    assert.equal(rendered, output);
    api.register_oggdude_tag_enricher();
    const lineBreak = enrichers.find(entry => entry.pattern.test('text[BR]after'));
    assert.equal('first[BR]second[BR]'.replace(lineBreak.pattern, '\n'), 'first\nsecond\n');
  }
});

test('kit previews distinguish Advantage from Boost and preserve escaped prose', async () => {
  for (const theme of ['starwars', 'genesys']) {
    const {api} = await journal(theme);
    api.register_dice_enricher();
    const text = '&lt;note&gt; [AD][BO] [unknown]';
    const result = '&lt;note&gt; <span class="dietype ' + theme + ' advantage">a</span>' +
      '<span class="dietype starwars boost">b</span> [unknown]';
    assert.equal(api.renderDiceTokens(text), result);
    assert.equal(api.renderDiceTokens(text.replace('[AD]', ':advantage:')), result);
  }
});

test('roll and initiative dialogs share pending symbols, retry errors and follow the current language', async () => {
  const reads = [];
  let fail = true;
  const {api, game} = await journal('starwars', async token => {
    reads.push(token);
    if (fail && token === '[AD]') throw Error('unavailable');
    return game.i18n.lang + token;
  });
  const result = await Promise.allSettled([api.dialogDiceSymbols(), api.dialogDiceSymbols({initiative: true})]);
  assert.ok(result.every(row => row.status === 'rejected'));
  assert.equal(reads.length, 10);
  fail = false;
  const [roll, initiative] = await Promise.all([api.dialogDiceSymbols(), api.dialogDiceSymbols({initiative: true})]);
  assert.equal(reads.length, 11);
  assert.equal(roll.advantage, 'fr[AD]');
  assert.equal(initiative.force, 'fr[FO]');
  assert.equal(initiative.triumph, undefined);
  game.i18n.lang = 'en';
  assert.equal((await api.dialogDiceSymbols()).triumph, 'en[TR]');
});
