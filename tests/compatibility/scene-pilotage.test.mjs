import { SYSTEM_ID } from "../../modules/system-id.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

test('scene shortcuts isolate linked tokens and never retract other sources or used dice', async () => {
  let flags=[], next=0;
  const actor={uuid:'Actor.base',isOwner:true,getFlag:()=>flags,setFlag:async(_scope,_key,entries)=>{flags=entries;}};
  const tokens=['one','two'].map(uuid=>({uuid,actor}));
  const game={user:{id:'gm',isGM:true},i18n:{localize:k=>k}};
  const context=vm.createContext({game,structuredClone,canvas:{scene:{tokens}},foundry:{utils:{randomID:()=>String(++next)}}});
  const api=(await loadSystemModule('helpers/pilotage-mj.js',context)).namespace;
  const add=uuid=>api.addPilotageModifier(uuid,{boost:1,setback:0,sceneQuick:true});
  const [first,second]=await Promise.all(tokens.map(t=>add(t.uuid)));
  const other=await api.addPilotageModifier('one',{boost:1,setback:0,reason:'aid'});
  await api.retractSceneDie('one','boost',second.id);
  assert.equal(flags.length,3);
  await api.retractSceneDie('one','boost',first.id);
  await api.retractSceneDie('one','boost');
  assert.deepEqual([...flags.map(f=>f.id)],[second.id,other.id]);
  const transaction=await api.reservePilotage({_pilotageSubjectUuid:'two'});
  await api.retractSceneDie('two','boost',second.id);
  assert.equal(api.activeEntries('two').length,0);
  await api.restorePilotage(transaction);
  assert.equal(api.activeEntries('two')[0].id,second.id);
  game.user.isGM=false;
  await api.retractSceneDie('two','boost');
  assert.equal(api.activeEntries('two').length,1);
  await assert.rejects(()=>add('one'));
});

test('a roll request carries the selected linked token and rejects an unrelated actor', async()=>{
  const player={id:'player',active:true};
  const users=[player];users.get=id=>users.find(u=>u.id===id);
  const actor={id:'a',uuid:'Actor.a',name:'Pilot',system:{skills:{Perception:{}}},testUserPermission:()=>true};
  const token={uuid:'Scene.s.Token.t',actor};
  let reference;
  const game={user:{id:'gm',isGM:true},users,i18n:{localize:k=>k},ffg:{DiceHelpers:{
    rollSkillByKey:async ref=>{reference=ref;return {dicePool:{},addEventListener(){},async render(){}};}
  }}};
  const context=vm.createContext({game,Hooks:{once(){}},fromUuid:async id=>[token,actor].find(d=>d.uuid===id),
    document:{createElement:()=>({dataset:{},append(){},outerHTML:''})},
    ChatMessage:{create:async data=>({id:'m',author:game.user,getFlag:()=>data.flags[SYSTEM_ID].rollRequest})}});
  const api=(await loadSystemModule('helpers/roll-requests.mjs',context)).namespace;
  const request={skillKey:'Perception',recipients:[{userId:player.id,actorUuid:actor.uuid,tokenUuid:token.uuid}]};
  const message=await api.sendRollRequest(request);
  token.actor={uuid:'Actor.b'};
  await assert.rejects(()=>api.sendRollRequest(request));
  game.user=player;
  await assert.rejects(()=>api.openRequestedRoll(message));
  token.actor=actor;
  await api.openRequestedRoll(message);
  assert.equal(reference.tokenUuid,token.uuid);
});

test('shared actor prompts only for ambiguous owners and allows cancellation',async()=>{
  const owners=[{id:'one',name:'One',active:true},{id:'two',name:'Two',active:true}];
  const users=[...owners,{active:true,isGM:true,name:'GM'},{active:false,name:'Offline'},{active:true,name:'Observer'}];
  const actor={id:'a',uuid:'Actor.a',testUserPermission:user=>user.name!=='Observer'};
  let prompts=0,choice='two';
  const context=vm.createContext({game:{users,i18n:{localize:k=>k}},Hooks:{once(){}},
    foundry:{utils:{escapeHTML:String},applications:{api:{DialogV2:{prompt:async config=>{
      prompts++;
      assert.match(config.content,/One.*Two/);
      assert.doesNotMatch(config.content,/Offline|GM|Observer/);
      return choice && config.ok.callback(null,{form:{elements:{recipient:{value:choice}}}});
    }}}}}});
  const api=(await loadSystemModule('helpers/roll-requests.mjs',context)).namespace;
  assert.equal(await api.chooseRollRecipient(actor),owners[1]);
  choice=null;
  assert.equal(await api.chooseRollRecipient(actor),null);
  owners[0].character=actor;
  assert.equal(await api.chooseRollRecipient(actor),owners[0]);
  owners[0].active=false;
  assert.equal(await api.chooseRollRecipient(actor),owners[1]);
  assert.equal(prompts,2);
});

test('queued double undo retracts one die without requesting a roll and cancelled requests send nothing',async()=>{
  const events={},callbacks=[],errors=[],sent=[];
  let ready,removals=0,choices=0,recipient=null;
  const panel={setAttribute(){},addEventListener(key,fn){events[key]=fn;},querySelector:()=>({value:'Perception'})};
  const actor={type:'character',uuid:'Actor.a',items:[],system:{skills:{Perception:{label:'Perception'}},stats:{}}};
  const token={id:'t',uuid:'Scene.s.Token.t',actor};
  const tokens={controlled:[{document:token}],placeables:[]};
  const game={user:{isGM:true,getFlag:(_,key)=>key==='scenePilotage'},users:[],settings:{get(){}},
    i18n:{localize:k=>k,format:k=>k},ffg:{rollRequests:{
      choosePlayer:async()=>{choices++;return recipient;},send:async request=>sent.push(request)
    }}};
  const context=vm.createContext({game,CONFIG:{FFG:{}},foundry:{utils:{escapeHTML:String}},
    canvas:{ready:true,tokens,activeLayer:tokens,scene:{tokens:new Map([['t',token]])}},
    Hooks:{once(name,fn){if(name==='ready')ready=fn;},on(){}},
    document:{createElement:()=>panel,body:{append(){}},querySelector:()=>null},
    window:{addEventListener(){}},requestAnimationFrame:fn=>callbacks.push(fn),
    ui:{notifications:{warn:message=>errors.push(message),info(){}}}});
  await loadSystemModule('helpers/scene-pilotage.mjs',context,{
    'helpers/npc-command.mjs':{prepareSceneRoll(){},talentReferencesHtml:()=>'',forcePowerReferencesHtml:()=>'',replaceReferenceContent(){},loadCombatReference(){}},
    'helpers/pilotage-mj.js':{sceneModifiers:()=>new Map(),addPilotageModifier:async()=>({id:'boost1'}),retractSceneDie:async()=>{removals++;}}
  });
  ready();
  callbacks.shift()();
  const click=dataset=>events.click({target:{closest:()=>({dataset,hasAttribute:()=>false})}});
  await click({plus:'boost'});
  await new Promise(setImmediate);
  await Promise.all([click({undo:''}),click({undo:''})]);
  await new Promise(setImmediate);
  assert.equal(removals,1);
  assert.equal(choices,0);
  await click({roll:'',request:'true'});
  assert.equal(choices,1);
  assert.equal(sent.length,0);
  recipient={id:'two',name:'Two'};
  await click({skill:'Perception',request:'true'});
  assert.equal(sent[0].recipients[0].userId,'two');
  assert.equal(sent[0].recipients[0].tokenUuid,token.uuid);
  assert.deepEqual(errors,[]);
});

test('one flag read per actor isolates linked tokens and ignores stale effects on each refresh',async()=>{
  const context=vm.createContext({structuredClone});
  const {sceneModifiers}=(await loadSystemModule('helpers/pilotage-mj.js',context)).namespace;
  let reads=0;
  const pending={subjectUuid:'one',state:'pending',boost:1,setback:0};
  const actor={getFlag(){reads++;return [pending,{...pending,subjectUuid:'two',boost:2},
    {...pending,state:'used'},{...pending,subjectUuid:'removed'},{...pending,subjectUuid:'other'}];}};
  const tokens=['one','two'].map(uuid=>({actor,document:{uuid}}));
  tokens.push({actor:{getFlag:()=>[]},document:{uuid:'other'}});
  const results=sceneModifiers(tokens);
  assert.equal(reads,1);
  assert.deepEqual([...results.keys()],['one','two']);
  assert.deepEqual([...results.get('one')],[pending]);
  assert.equal(results.get('two')[0].boost,2);
  pending.state='used';
  assert.equal(sceneModifiers(tokens).has('one'),false);
  assert.equal(reads,2);
});
