import { SYSTEM_ID } from "../../modules/system-id.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSystemModule} from '../load-system-module.mjs';
import vm from 'node:vm';

test('manual editing is a local sheet choice and never disables shared actor effects', async()=>{
 const updates=[];
 const effect={disabled:false,updateSource(){throw Error('Must not suspend effects');},update(){throw Error('Must not persist effect changes');}};
 const actor={name:'Travis',system:{stats:{soak:{value:7}}},effects:[effect],items:[],update:async data=>updates.push(data),sheet:{render(){}}};
 const sheet={actor,object:actor},otherSheet={actor,object:actor};
 const control={id:'enableEditMode',name:'config.enableEditMode',dataset:{dtype:'Boolean'},checked:true};
 const context=vm.createContext({document:{createElement:()=>({})},game:{user:{id:'gm'},i18n:{localize:s=>s}},
 foundry:{applications:{handlebars:{renderTemplate:async()=>''},api:{DialogV2:{wait:async options=>options.buttons[0].callback(null,null,{element:{querySelectorAll:()=>[control]}})}}}}});
 const module = await loadSystemModule('actors/actor-ffg-options.js',context);
 const options=new module.namespace.default(sheet); options.options.enableEditMode={};
 await options.handler();assert.equal(sheet._manualEditMode,true);assert.equal(otherSheet._manualEditMode,undefined);
 assert.equal(effect.disabled,false);assert.equal(actor.system.stats.soak.value,7);
 assert.ok(updates.every(update=>!(`flags.${SYSTEM_ID}.config.enableEditMode` in update)));
 control.checked=false;await options.handler();assert.equal(sheet._manualEditMode,false);assert.equal(effect.disabled,false);
});

test('edit mode keeps translated labels and shows base values for imported and custom skills', async () => {
  const defaults = {
    Astrogation: {label: 'SWFFG.SkillsNameAstrogation', rank: 0, type: 'General'},
    Mechanics: {label: 'SWFFG.SkillsNameMechanics', rank: 0, type: 'General'},
  };
  const i18n = {localize: key => ({'SWFFG.SkillsNameMechanics': 'Mécanique'})[key] ?? key};
  const context = vm.createContext({CONFIG: {FFG: {skills: defaults}}, game: {i18n}, foundry: {utils: {
    deepClone: structuredClone,
    mergeObject: (base, source) => {
      for (const [id, skill] of Object.entries(source)) base[id] = {...base[id], ...skill};
      return base;
    },
  }}});
  const {actorSheetData} = (await loadSystemModule('helpers/actor-sheet-data.mjs', context)).namespace;
  const actor = {
    items: [],
    system: {
      characteristics: {Intellect: {label: 'Intelligence', value: 3}},
      skills: {
        Astrogation: {label: 'Astrogation', rank: 4, type: 'General'},
        Mechanics: {label: 'Mécanique', rank: 2, type: 'General'},
        Cybernetics: {label: 'Cybernétique', rank: 3, custom: true},
      },
      stats: {soak: {value: 7}},
    },
    _source: {system: {
      characteristics: {Intellect: {value: 2}},
      skills: {Astrogation: {label: '', rank: 1}, Cybernetics: {label: 'Cybernétique', rank: 2, custom: true}},
      stats: {soak: {value: 5}},
    }},
  };
  const sheet = actorSheetData(actor, {editMode: true}).system;
  assert.equal(sheet.skills.Astrogation.label, 'Astrogation');
  assert.equal(sheet.skills.Astrogation.rank, 1);
  assert.equal(sheet.skills.Astrogation.type, 'General');
  assert.equal(sheet.skills.Mechanics.label, 'Mécanique');
  assert.equal(sheet.skills.Mechanics.rank, 0);
  assert.equal(sheet.skills.Cybernetics.label, 'Cybernétique');
  assert.equal(sheet.skills.Cybernetics.rank, 2);
  assert.equal(sheet.characteristics.Intellect.label, 'Intelligence');
  assert.equal(sheet.characteristics.Intellect.value, 2);
  assert.equal(sheet.stats.soak.value, 5);
  assert.equal(actor.system.skills.Astrogation.rank, 4);
  assert.equal(actor._source.system.skills.Astrogation.label, '');
  assert.equal(defaults.Mechanics.label, 'SWFFG.SkillsNameMechanics');
});

test('actor and item options use defaults without writes and preserve stored false and zero', async () => {
  const context = vm.createContext({foundry:{applications:{api:{}}}});
  for (const path of ['actors/actor-ffg-options.js','items/item-ffg-options.js']) {
    const module = await loadSystemModule(path,context);
    const object = {flags:{},setFlag:assert.fail,update:assert.fail};
    const options = new module.namespace.default({object});
    await options.register('active',{default:true});
    assert.equal(options.options.active.value,true);
    object.flags[SYSTEM_ID] = {config:{active:false,limit:0}};
    await options.register('active',{default:true});
    await options.register('limit',{default:3});
    assert.equal(options.options.active.value,false);
    assert.equal(options.options.limit.value,0);
  }
});

test('the item dialog saves all selected options in one document update', async () => {
  const updates=[], controls=[
    {id:'active',name:'config.active',dataset:{dtype:'Boolean'},checked:false},
    {id:'mode',name:'config.mode',dataset:{},value:'2'}
  ];
  const item={uuid:'Item.test',name:'Test',flags:{},getFlag:()=>undefined,update:async data=>updates.push({...data}),sheet:{render(){}}};
  const context=vm.createContext({game:{i18n:{localize:key=>key}},fromUuid:async()=>item,
    document:{createElement:()=>({})},foundry:{applications:{handlebars:{renderTemplate:async()=>''},
    api:{DialogV2:{wait:async options=>options.buttons[0].callback(null,null,{element:{querySelectorAll:()=>controls}})}}}}});
  const module=await loadSystemModule('items/item-ffg-options.js',context);
  const options=new module.namespace.default({object:item,item});
  options.registerMany([{name:'active',options:{default:true}},{name:'mode',options:{default:'0'}}]);
  await options.handler();
  assert.deepEqual(updates,[{[`flags.${SYSTEM_ID}.config.active`]:false,[`flags.${SYSTEM_ID}.config.mode`]:'2'}]);
});
