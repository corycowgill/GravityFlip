import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Game} from '../js/game.js';
import {LEVELS} from '../js/levels.js';
import {TILE} from '../js/tiles.js';
import {HINTS} from '../js/hints.js';
import {unlockedLevels} from '../js/progression.js';
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
function play(def,schedule){
 const game=new Game({input:{on(){},setEnabled(){}}});game.load(def);
 const stops=[],events=[],frames=[];let next=0;
 for(let f=0;f<3600&&game.state==='play';f++){
  if(schedule[next]&&f===Math.round(schedule[next][0]*.12)){
   stops.push({p:[game.player.x/TILE,game.player.y/TILE],o:game.dynObjs.map(o=>[o.x/TILE,o.y/TILE]),door:game.doorAnimTarget});
   game.flip(schedule[next++][1]);
  }
  game.update(1/120);events.push(...game.fx);game.fx.length=0;
  frames.push({p:[game.player.x/TILE,game.player.y/TILE],o:game.dynObjs.map(o=>[o.x/TILE,o.y/TILE]),door:game.doorAnimTarget});
 }
 return {game,stops,events,frames};
}
const levels=LEVELS.filter(l=>l.world===8);
assert.equal(levels.length,5);
for(const l of levels){
 assert.equal(HINTS[l.id].length,3);
 for(const route of ['clear','shard']){
  const r=play(l,plans[l.id][route]);assert.equal(r.game.state,'win',l.id+' '+route);
  if(route==='shard'){assert.equal(r.game.shards,r.game.shardsTotal);assert(r.game.flips<=l.par);}
 }
}
const elevator=play(levels[0],plans['8-1'].shard);
assert(elevator.frames.some(f=>f.p[1]<10&&f.o[0][1]<11&&Math.abs(f.p[1]+.6875-f.o[0][1])<.03),'Ride the rising crate');
assert(elevator.frames.some(f=>f.door===1&&f.o[0][0]===21&&f.o[0][1]===11),'The crate holds the dock plate');
assert.notEqual(play({...levels[0],gravityZones:[]},plans['8-1'].shard).game.state,'win','The anchor matters');
const bridge=play(levels[1],plans['8-2'].shard);
assert(bridge.stops[3].p[0]>19&&bridge.stops[3].o[0][1]===6,'Cross while the weight is supported');
assert(bridge.events.some(e=>e.type==='glass'));
assert(bridge.stops[5].door===1&&bridge.stops[5].o[0][1]===11,'Release the weight before returning');
assert.notEqual(play({...levels[1],layout:levels[1].layout.replaceAll('G','#')},plans['8-2'].shard).game.state,'win');
const delivery=play(levels[2],plans['8-3'].clear);
assert(delivery.frames.some(f=>f.o[0][0]<4&&f.o[0][1]>9),'Send it away first');
assert(delivery.frames.some(f=>f.o[0][0]>16&&f.o[0][1]===7),'Deliver beneath the barrier');
assert.notEqual(play(levels[2],[[800,'right']]).game.state,'win');
const relay=play(levels[3],plans['8-4'].clear);
assert.deepEqual(relay.stops.map(s=>s.door),[1,0,0,1]);
assert(relay.stops[1].p[0]>9,'Cross the first gate');
assert.notEqual(play({...levels[3],desync:null},plans['8-4'].clear).game.state,'win','The response delay creates the crossing window');
const shortcut=play(levels[4],plans['8-5'].shard);
assert(shortcut.events.some(e=>e.type==='bounce'));
assert(shortcut.events.some(e=>e.type==='glass'));
const safe=play(levels[4],[[800,'left'],[1600,'up'],[2400,'right'],[3200,'up'],[4000,'right']]);
assert.equal(safe.game.state,'win');assert.equal(safe.game.flips,5);
assert(!safe.events.some(e=>['bounce','glass'].includes(e.type)));
const before=LEVELS.filter(l=>l.world!==8);
for(let n=0;n<=before.length;n++){
 const cleared=new Set(before.slice(0,n).map(l=>l.id));const save={isCleared:id=>cleared.has(id)};
 const old=unlockedLevels(before,save),now=unlockedLevels(LEVELS,save);
 for(const id of old)assert(now.has(id),'Existing access preserved: '+id);
}
console.log('Five challenge labs: riding, bridge release, reverse delivery, delayed relay, 3-flip shortcut / 5-flip safe route, hints and unlocks passed.');
