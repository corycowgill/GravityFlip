// Campaign review: full saved routes plus bounded shortcut probes (--probe).
// The probe is diagnostic, not a proof that no shorter route exists.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Game} from '../js/game.js';
import {LEVELS} from '../js/levels.js';
import {Save} from '../js/save.js';
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const dirs=['right','left','up','down'];
function play(def,schedule){
 const g=new Game({input:{on(){},setEnabled(){}}});g.load(def);let i=0;const stops=[],events=[];
 const limit=Math.round(((schedule.at(-1)?.[0]||0)+6000)*.12);
 for(let f=0;f<limit&&g.state==='play';f++){
  if(schedule[i]&&f===Math.round(schedule[i][0]*.12)){
   stops.push({x:g.player.x/32,y:g.player.y/32,vx:g.player.vx,vy:g.player.vy,crate:g.dynObjs.map(o=>[o.x/32,o.y/32])});g.flip(schedule[i++][1]);
  }
  g.update(1/120);events.push(...g.fx);g.fx.length=0;
 }
 return {g,stops,events};
}
const level=id=>LEVELS.find(l=>l.id===id);
for(const l of LEVELS){
 for(const route of ['clear','shard']){
  const g=play(l,plans[l.id][route]).g;assert.equal(g.state,'win',l.id+' '+route);
  if(route==='shard'){assert.equal(g.shards,g.shardsTotal);assert(g.flips<=l.par);}
 }
}
const brakes=play(level('1-3'),plans['1-3'].clear);
assert(brakes.stops.every(p=>Math.abs(p.vx)<1&&Math.abs(p.vy)<1),'Every brake turn begins at rest');
assert.deepEqual(brakes.stops.slice(1).map(p=>[p.x,p.y]),[[11.3125,13.3125],[11.3125,9],[22.3125,9],[22.3125,4]]);
assert.equal(play(level('1-3'),plans['1-3'].clear).g.shards,0,'The shard is a separate planning choice');
assert.equal(plans['1-4'].clear.length,3);assert.equal(plans['1-4'].shard.length,4);
assert.equal(play(level('1-4'),[[800,'right']]).g.state,'dead','The first spike lesson still requires a ceiling crossing');
const beam=level('2-1').lasers[0];assert(beam.period*(1-beam.duty)>2,'The first beam has an observation-friendly dark interval');
const bypass=[[800,'right'],[1450,'up'],[2100,'right']];
assert.notEqual(play(level('8-1'),bypass).g.state,'win','Rolling the crate directly to its plate must not bypass the lift');
const removedBarrier=level('8-1').layout.split('\n').map(r=>r.split(''));
for(const y of [10,11])removedBarrier[y][12]='.';
assert.equal(play({...level('8-1'),layout:removedBarrier.map(r=>r.join('')).join('\n')},bypass).g.state,'win','The barrier closes the discovered bypass');
// Efficient alternate answers remain valid when they use the taught mechanic.
const bounce=play(level('5-2'),[[800,'right'],[2000,'down'],[3200,'right']]);
assert.equal(bounce.g.state,'win');assert(bounce.events.some(e=>e.type==='bounce'));
const ice=play(level('5-3'),[[800,'right'],[1450,'down']]);assert.equal(ice.g.state,'win');
assert.notEqual(play({...level('5-3'),layout:level('5-3').layout.replaceAll('I','#')},[[800,'right'],[1450,'down']]).g.state,'win','The short ice answer still needs ice');
const reversed=play(level('8-7'),[[800,'left'],[2800,'right'],[6200,'up'],[7400,'right'],[9000,'down'],[10500,'right']]);assert.equal(reversed.g.state,'win');assert.equal(reversed.g._activePlates.size,2);
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
for(const id of ['1-3','1-4','2-1','8-1']){
 storage.set(id,JSON.stringify({cleared:{[id]:true},shard:{[id]:true},par:{[id]:true},best:{[id]:1},runs:{[id]:{flips:1,time:1,samples:[[0,0,0,0]]}}}));
 const save=new Save(id);assert.equal(save.stars(id),3);assert.equal(save.getBest(id,level(id).revision),null);assert.equal(save.getRun(id,level(id).revision),null);
}
console.log('49-level clear/mastery review, rest stops, first hazards, elevator bypass closure, creative alternatives and legacy medals passed.');
if(process.argv.includes('--report')){
 console.log('| Lab | Clear | Shard | Par |');console.log('| --- | --- | --- | --- |');
 for(const l of LEVELS)console.log(`| ${l.id} | ${plans[l.id].clear.map(x=>x[1][0].toUpperCase()).join(' ')} | ${plans[l.id].shard.map(x=>x[1][0].toUpperCase()).join(' ')} | ${l.par} |`);
}
if(process.argv.includes('--probe')){
 for(const l of LEVELS){
  outer:for(let n=1;n<=Math.min(3,plans[l.id].clear.length-1);n++)for(let k=0;k<4**n;k++){
   let x=k,d=[];for(let j=0;j<n;j++){d.push(dirs[x%4]);x=Math.floor(x/4)}if(d.some((v,i)=>i&&v===d[i-1]))continue;
   for(const gap of [650,1200,2000]){const s=d.map((v,i)=>[800+i*gap,v]);const r=play(l,s);if(r.g.state==='win'){console.log('Review shorter clear:',l.id,JSON.stringify(s));break outer;}}
  }
 }
}
