import { SYSTEM_ID, SYSTEM_PATH } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import {foundryFile} from '../foundry-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {systemGuideTours} from '../../modules/helpers/system-guide-content.js';
import {systemI18n} from '../system-i18n.mjs';

const sourceUrl = name => new URL(`../../modules/helpers/${name}.js`, import.meta.url);

test('Steelers publishes independent tours with valid images and GM-only controls', async () => {
  assert.deepEqual(systemGuideTours.map(t => t.id), [
    'steelers-systeme', 'steelers-voyages', 'steelers-des', 'steelers-vehicules', 'steelers-talents', 'steelers-pilotage-mj', 'steelers-marche', 'steelers-combat-spatial', 'steelers-flottes',
    'steelers-inventaire', 'steelers-scene', 'steelers-partage',
  ]);
  assert.deepEqual(systemGuideTours.filter(t => t.restricted).map(t => t.id), ['steelers-pilotage-mj', 'steelers-flottes', 'steelers-scene', 'steelers-partage']);
  const images = new Set();
  const languages = await Promise.all([systemI18n('en'),systemI18n('fr')]);
  for (const tour of systemGuideTours) {
    for (const i18n of languages) {
      for (const key of [tour.title, tour.description]) assert.notEqual(i18n.localize(key), key);
    }
    assert(tour.display && tour.canBeResumed && !tour.closeWindows);
    assert(tour.description && tour.steps.length > 1);
    assert.equal(new Set(tour.steps.map(step => step.id)).size, tour.steps.length);
    assert(!JSON.stringify(tour).includes(String.fromCharCode(8212)));
    for (const step of tour.steps) {
      assert(step.title && !step.selector);
      for (const i18n of languages) {
        assert.notEqual(i18n.localize(step.title),step.title);
        const content=i18n.format(step.content,{systemPath:SYSTEM_PATH});
        assert(content.includes('ffg-guide-path'));
        assert(!content.includes('\\\"'));
        for (const [, file, alt] of content.matchAll(new RegExp(`<img src="${SYSTEM_PATH}/([^"]+)" alt="([^"]+)"`, "g"))) {
          assert(alt.trim());
          assert(content.includes(`href="${SYSTEM_PATH}/` + file + '"'), 'Missing full-size link for ' + file);
          images.add(file);
        }
      }
    }
  }
  assert(images.size >= 5);
  for (const file of images) {
    const bytes = await readFile(new URL(`../../${file}`, import.meta.url));
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', file);
  }
});

async function loadGuide(context) {
  context.game.i18n ??= await systemI18n('fr');
  const content = new vm.SourceTextModule(await readFile(sourceUrl('system-guide-content'), 'utf8'), {context});
  await linkSystemModule(content, () => {});
  await content.evaluate();
  const module = new vm.SourceTextModule(await readFile(sourceUrl('system-guide'), 'utf8'), {context});
  await linkSystemModule(module, () => content);
  await module.evaluate();
  return module.namespace;
}

test('register once, keep independent progress, and only mark the introduction seen after a successful start', async () => {
  const values = new Map(), tours = new Map(), starts = [];
  let fail = true;
  class Tour {
    static tourInProgress = false;
    constructor(config) { this.config = config; this.steps = config.steps; this.stepIndex = -1; }
    async start() { if (fail) throw Error('start failed'); starts.push(this.config.id); }
  }
  const context = vm.createContext({
    console: {error() {}}, ui: {notifications: {error() {}}},
    foundry: {nue: {Tour}, applications: {instances: new Map()}},
    game: {user: {isGM: false}, system: {version: '1'},
      tours: {has: k => tours.has(k), get: k => tours.get(k), register(scope, id, tour) {
        const key = `${scope}.${id}`;
        assert(!tours.has(key));
        tours.set(key, tour);
      }},
      settings: {register: (_s, k, o) => values.set(k, o.default), get: (_s, k) => values.get(k), set: (_s, k, v) => values.set(k, v)}},
  });
  const guide = await loadGuide(context);
  guide.registerSystemGuide();
  guide.registerSystemGuideTours();
  const vehicles = tours.get(`${SYSTEM_ID}.steelers-vehicules`);
  vehicles.stepIndex = 2;
  guide.registerSystemGuideTours();
  assert.equal(tours.size, systemGuideTours.length);
  assert.equal(tours.get(`${SYSTEM_ID}.steelers-vehicules`), vehicles);
  await guide.showSystemGuideAfterUpdate();
  assert.equal(values.get('systemGuideSeenVersion'), '');
  fail = false;
  await guide.showSystemGuideAfterUpdate();
  await guide.showSystemGuideAfterUpdate();
  assert.equal(values.get('systemGuideSeenVersion'), '1');
  context.game.system.version = '2';
  Tour.tourInProgress = true;
  await guide.showSystemGuideAfterUpdate();
  assert.equal(values.get('systemGuideSeenVersion'), '1');
  Tour.tourInProgress = false;
  await guide.showSystemGuideAfterUpdate();
  assert.deepEqual(starts, ['steelers-systeme', 'steelers-systeme']);
  assert.equal(vehicles.stepIndex, 2);
  const pilotage = tours.get(`${SYSTEM_ID}.steelers-pilotage-mj`);
  await pilotage.start();
  assert.equal(starts.length, 2);
  context.game.user.isGM = true;
  await pilotage.start();
  assert.equal(starts.at(-1), 'steelers-pilotage-mj');
});

test('real Foundry v14 resumes the right tour, recovers stale progress and restores management on failure', async t => {
  const file = foundryFile('client/nue/tour.mjs');
  if (!file) return t.skip('Local Foundry v14 runtime unavailable');
  const nativeSource = await readFile(file, 'utf8');
  let stored = {[SYSTEM_ID]: {'system-guide': 3, 'steelers-vehicules': 8}}, shown = 0, restored = 0;
  const tours = new Map();
  const context = vm.createContext({
    structuredClone, console: {debug() {}, error() {}}, _loc: v => v, ui: {notifications: {error() {}}},
    game: {user: {isGM: true}, tooltip: {clearPending() {}, deactivate() {}},
      tours: {has: k => tours.has(k), get: k => tours.get(k), register(scope, id, tour) {
        assert.equal(tour.id, id);
        tour.namespace = scope; tour._reloadProgress(); tours.set(tour.key, tour);
      }},
      settings: {get: () => structuredClone(stored), set: async (_s, _k, v) => { stored = structuredClone(v); }}},
    foundry: {utils: {deepClone: structuredClone}, applications: {instances: new Map([
      ['tours-management', {render() {}, maximize() { restored++; }}],
    ])}},
  });
  vm.runInContext('Number.between = (value, min, max) => value >= min && value <= max;', context);
  const native = new vm.SourceTextModule(nativeSource, {context});
  await linkSystemModule(native, () => {}); await native.evaluate();
  const Tour = native.namespace.default;
  context.foundry.nue = {Tour};
  Tour.prototype._renderStep = async function () {
    shown++;
    this.targetElement = {classList: {add() {}}, remove() {}, querySelector() {}, querySelectorAll: () => []};
  };
  (await loadGuide(context)).registerSystemGuideTours();
  const intro = tours.get(`${SYSTEM_ID}.steelers-systeme`), vehicles = tours.get(`${SYSTEM_ID}.steelers-vehicules`);
  assert.equal(intro.stepIndex, -1); // Progress from the retired guide does not enter the new introduction.
  assert.equal(vehicles.stepIndex, 8);
  await vehicles.start();
  assert.equal(vehicles.stepIndex, 0);
  await vehicles.next(); vehicles.exit();
  await intro.start(); intro.exit();
  await vehicles.start();
  assert.equal(vehicles.stepIndex, 1);
  assert.equal(shown, 4);
  assert.equal(stored[SYSTEM_ID]['steelers-systeme'], 0);
  vehicles.exit();
  Tour.prototype._renderStep = async () => { throw Error('render blocked'); };
  await assert.rejects(vehicles.start(), /render blocked/);
  assert.equal(restored, 1);
});

async function startupFixture(sizes={}) {
  const values=new Map(),tours=new Map(),starts=[],nativeStarts=[],timers=[];
  class Tour {
    static STATUS={UNSTARTED:'unstarted'};
    static tourInProgress=false;
    constructor(config){this.config=config;this.steps=config.steps;this.stepIndex=-1;}
    async start(){starts.push(this.config.id);Tour.tourInProgress=true;}
    async _renderStep(){this.targetElement=null;}
  }
  tours.set('core.welcome',{status:Tour.STATUS.UNSTARTED,start(){assert.equal(Tour.tourInProgress,false);nativeStarts.push('welcome');Tour.tourInProgress=true;}});
  const game={user:{isGM:true},system:{version:'test-version'},settings:{
    register:(_scope,key,config)=>values.set(key,config.default),
    get:(scope,key)=>scope==='core'&&key==='nue.shownTips'?true:values.get(key),
    set:async(_scope,key,value)=>values.set(key,value)
  },tours:{has:key=>tours.has(key),get:key=>tours.get(key),register:(scope,id,tour)=>tours.set(scope+'.'+id,tour)}};
  for(const key of ['actors','scenes','items','journal'])game[key]=new Map(sizes[key]?[['existing',{}]]:[]);
  const context=vm.createContext({game,console:{error(){}},ui:{notifications:{error(){}}},
    foundry:{nue:{Tour},applications:{instances:new Map()},utils:{getRoute:value=>value,fetchWithTimeout:async()=>({json:async()=>({})})}},
    window:{setTimeout:callback=>timers.push(callback)},canvas:{animatePan:async()=>{}}
  });
  const guide=await loadGuide(context);guide.registerSystemGuide();guide.registerSystemGuideTours();
  return {guide,context,game,Tour,tours,values,starts,nativeStarts,timers};
}

test('a fresh world reserves startup for the native delayed welcome and keeps the guide available',async t=>{
  const file = foundryFile('client/nue/nue-manager.mjs');
  if (!file) return t.skip('Local Foundry v14 runtime unavailable');
  const source = await readFile(file, 'utf8');
  const f=await startupFixture();
  await f.guide.showSystemGuideAfterUpdate();
  assert.deepEqual(f.starts,[]);assert.equal(f.values.get('systemGuideSeenVersion'),'');
  assert.ok(f.tours.has(`${SYSTEM_ID}.steelers-systeme`));
  const Scene={canUserCreate:()=>true,implementation:{
    fromImport:async()=>({id:'NUEDEFAULTSCENE0',updateSource(){},dimensions:{rect:{center:{x:0,y:0}}}}),
    create:async scene=>{f.game.scenes.set(scene.id,scene);return scene;}
  }};
  const mocks={
    '../helpers/hooks.mjs':{on(){}},
    '../documents/chat-message.mjs':{},
    '@client/documents/scene.mjs':Scene
  };
  const native=new vm.SourceTextModule(source,{context:f.context});
  await linkSystemModule(native, specifier=>{
    assert.ok(Object.hasOwn(mocks,specifier),'Unexpected native welcome import: '+specifier);
    return new vm.SyntheticModule(['default'],function(){this.setExport('default',mocks[specifier]);},{context:f.context});
  });
  await native.evaluate();f.game.nue=new native.namespace.default();f.game.nue.initialize();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.timers.length,1);assert.equal(f.nativeStarts.length,0);
  f.timers.shift()();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.nativeStarts,['welcome']);assert.deepEqual(f.starts,[]);
});

test('an existing world does not postpone the guide merely because welcome was never started',async()=>{
  for(const key of ['actors','scenes','items','journal']){
    const f=await startupFixture({[key]:1});
    await f.guide.showSystemGuideAfterUpdate();
    assert.deepEqual(f.starts,['steelers-systeme'],key);
    assert.equal(f.values.get('systemGuideSeenVersion'),'test-version',key);
  }
  const f=await startupFixture();f.tours.get('core.welcome').status='completed';
  await f.guide.showSystemGuideAfterUpdate();assert.deepEqual(f.starts,['steelers-systeme']);
});

test('closing a guide during native step rendering leaves no target to decorate',async()=>{
  const f=await startupFixture();
  await assert.doesNotReject(f.tours.get(`${SYSTEM_ID}.steelers-systeme`)._renderStep());
});
