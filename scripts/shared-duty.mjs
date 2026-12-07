import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Game} from '../js/game.js';
import {LEVELS} from '../js/levels.js';
import {TILE} from '../js/tiles.js';
import {unlockedLevels} from '../js/progression.js';
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
function play(def,schedule){
 const g=new Game({input:{on(){},setEnabled(){}}});g.load(def);const stops=[],frames=[];let i=0;
 const record=()=>({p:[g.player.x/TILE,g.player.y/TILE],o:g.dynObjs.map(o=>[o.x/TILE,o.y/TILE]),door:g.doorAnimTarget,plates:g._activePlates.size});
 for(let f=0;f<3600&&g.state==='play';f++){
  if(schedule[i]&&f===Math.round(schedule[i][0]*.12)){stops.push(record());g.flip(schedule[i++][1]);}
  g.update(1/120);frames.push(record());g.fx.length=0;
 }
 return{g,stops,frames};
}
const handoff=LEVELS.find(l=>l.id==='8-6'),paired=LEVELS.find(l=>l.id==='8-7');
for(const def of [handoff,paired])for(const route of ['clear','shard']){
 const r=play(def,plans[def.id][route]);assert.equal(r.g.state,'win',def.id+' '+route);
 assert.equal(r.g.shards,route==='shard'?1:0);
 if(route==='shard')assert(r.g.flips<=def.par);
}
const h=play(handoff,plans['8-6'].shard);
assert.equal(h.stops[0].plates,1,'The player initially holds the release plate');
assert.deepEqual(h.stops[0].o,[[18,12]],'Wait until the crate passes the gate and lands');
assert.deepEqual(h.stops[1].o,[[3,12]],'Stepping aside returns the crate to the same plate');
assert.equal(h.stops[1].p[0],2);
assert.equal(h.stops[2].plates,1,'The crate holds the circuit after the player climbs away');
assert.notEqual(play(handoff,[[600,'left'],[1600,'up'],[2600,'right'],[4000,'down']]).g.state,'win','Leaving the plate too early traps the crate at its release gate');
assert.notEqual(play({...handoff,layout:handoff.layout.replace('C','.')},plans['8-6'].clear).g.state,'win','The player cannot abandon the plate without a replacement');
const d=play(paired,plans['8-7'].clear);
assert.equal(d.stops[1].plates,1,'One delivery is insufficient');
assert.deepEqual(d.stops[1].o[0],[18,6]);
assert.equal(d.stops[2].plates,2,'Both deliveries hold their plates together');
assert.deepEqual(d.stops[2].o,[[18,6],[10,12]]);
assert.notEqual(play(paired,[[800,'right']]).g.state,'win');
assert.notEqual(play(paired,[[800,'left']]).g.state,'win');
for(let n=0;n<2;n++){
 assert.notEqual(play({...paired,gravityZones:paired.gravityZones.filter((_,i)=>i!==n)},plans['8-7'].clear).g.state,'win','Each chute matters to the clear route');
 const char=n===0?'C':'H';assert.notEqual(play({...paired,layout:paired.layout.replace(char,'.')},plans['8-7'].clear).g.state,'win','Both weights are necessary');
}
const previous=LEVELS.filter(l=>!['8-6','8-7'].includes(l.id));
for(let n=0;n<=previous.length;n++){
 const cleared=new Set(previous.slice(0,n).map(l=>l.id));const save={isCleared:id=>cleared.has(id)};
 const before=unlockedLevels(previous,save),after=unlockedLevels(LEVELS,save);
 for(const id of before)assert(after.has(id),'New labs preserve access to '+id);
}
console.log('Player-to-crate plate handoff, early-release failure, two simultaneous plates, distinct weights, both chutes, optional shards and existing unlocks passed.');
