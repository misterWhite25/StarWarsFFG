import test from 'node:test';
import assert from 'node:assert/strict';
import {resetNewRollTarget} from '../../modules/helpers/roll-target-start.mjs';

test('an attack without a viewed scene preserves the pool even when the token layer already exists', async () => {
  const tokens = {setTargets: () => assert.fail('No scene to target')};
  const pool = {ability: 2, difficulty: 1};
  try {
    for (const canvas of [undefined, {ready: false, tokens}, {ready: true, scene: null, tokens}]) {
      globalThis.canvas = canvas;
      assert.equal(await resetNewRollTarget(pool, {skillName: 'Ranged: Light'}), pool);
    }
  } finally { delete globalThis.canvas; }
});

test('each new attack clears the old target before recalculating range and defence', async()=>{
  const targets=new Set(['old']);let clears=0;
  globalThis.canvas={ready:true,scene:{id:"scene"},tokens:{setTargets:(ids,options)=>{assert.deepEqual(ids,[]);assert.equal(options.mode,'replace');targets.clear();clears++;}}};
  const old={difficulty:4,setback:3,ability:3};
  const next={difficulty:2,setback:0,ability:3};
  const weaponContext={skillKey:'Ranged: Heavy',makePool:async()=>{assert.equal(targets.size,0);return next;}};
  assert.equal(await resetNewRollTarget(old,{skillName:'Ranged: Heavy',weaponContext}),next);
  assert.equal(clears,1);
  targets.add('new');
  assert.equal(await resetNewRollTarget(old,{skillName:'Ranged: Heavy',weaponContext}),next);
  assert.equal(clears,2);assert.equal(old.setback,3);
  delete globalThis.canvas;
});

test('weaponless combat skills also start empty; non-attacks preserve the current selection', async()=>{
  let clears=0;globalThis.canvas={ready:true,scene:{id:"scene"},tokens:{setTargets:()=>clears++}};
  const pool={difficulty:2};
  for(const skillName of ['Melee','Brawl','Lightsaber','Gunnery'])assert.equal(await resetNewRollTarget(pool,{skillName}),pool);
  assert.equal(clears,4);
  await resetNewRollTarget(pool,{skillName:'Astrogation'});
  await resetNewRollTarget(pool,{skillName:'Gunnery',nonAttack:true});
  assert.equal(clears,4);
  delete globalThis.canvas;
});
