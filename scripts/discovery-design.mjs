// Run with Node 22.15+; uses the vendored Three.js module for UI state checks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {Game} from '../js/game.js';
import {LEVELS} from '../js/levels.js';
import {Save} from '../js/save.js';
import {HINTS} from '../js/hints.js';
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const level=id=>LEVELS.find(l=>l.id===id);
function play(def,schedule){
 const g=new Game({input:{on(){},setEnabled(){}}});g.load(def);
 const events=[],stops=[];let next=0;
 for(let f=0;f<5400&&g.state==='play';f++){
  if(schedule[next]&&f===Math.round(schedule[next][0]*.12)){
   stops.push({snapshot:g.snapshot(),speed:Math.hypot(g.player.vx,g.player.vy)});
   g.flip(schedule[next++][1]);
  }
  g.update(1/120);events.push(...g.fx);g.fx.length=0;
 }
 return {g,events,stops};
}
for(const id of ['2-2','3-5','8-1','8-4'])for(const kind of ['clear','shard']){
 const r=play(level(id),plans[id][kind]);assert.equal(r.g.state,'win',id+' '+kind);
 assert.equal(r.g.shards,kind==='shard'?1:0);assert(r.g.flips<=r.g.def.par);
}
const harbour=play(level('2-2'),plans['2-2'].shard);
assert(harbour.stops[1].speed<1);
const waiting=new Game();waiting.load(level('2-2'));waiting.restore(harbour.stops[1].snapshot);
for(let i=0;i<1200;i++)waiting.update(1/120);
assert.equal(waiting.state,'play','The island is safe across five laser cycles');
assert.equal(waiting.player.x,harbour.stops[1].snapshot.p.x);
const shield=level('3-5'),ascent=play(shield,plans['3-5'].shard),ordinary=play(shield,plans['3-5'].clear);
assert(ascent.events.some(e=>e.type==='glass'));assert(!ordinary.events.some(e=>e.type==='glass'));
assert(ascent.g.player.y<ordinary.g.player.y,'The hatch creates an upper escape instead of a return descent');
for(const def of [{...shield,layout:shield.layout.replace('C','.')},{...shield,layout:shield.layout.replaceAll('G','#')}]){
 const r=play(def,plans['3-5'].shard).g;assert(!(r.state==='win'&&r.shards===1),'The shortcut needs both the shield and the hatch');
}
const elevator=level('8-1'),upper=play(elevator,plans['8-1'].shard);
const lower=play(elevator,[[800,'up'],[1400,'right'],[2400,'down'],[3500,'up'],[4300,'down'],[5100,'right']]);
assert.equal(lower.g.state,'win');assert.equal(lower.g.shards,1);assert(upper.g.elapsed<lower.g.elapsed);
assert.equal(upper.g.doorAnimTarget,1);assert(upper.g.player.y<lower.g.player.y);
const noDock=play({...elevator,gravityZones:[]},plans['8-1'].shard).g;
assert.notEqual(noDock.state,'win','The upper gate still depends on the dock remaining powered');
const relay=level('8-4'),drop=play(relay,plans['8-4'].shard);
assert(drop.events.some(e=>e.type==='glass'&&e.gx===20&&e.gy===7));
assert(drop.events.some(e=>e.type==='shard'&&e.gx===20&&e.gy===1));
for(const def of [{...relay,gravityZones:[]},{...relay,layout:relay.layout.replaceAll('G','#')}]){
 const r=play(def,plans['8-4'].shard).g;assert(!(r.state==='win'&&r.shards===1),'The optional drop uses the field and breakable floor');
}
assert(!play(relay,plans['8-4'].clear).events.some(e=>e.type==='glass'));
// Build actual HUD buttons and exercise their handlers without a GPU or DOM.
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:specifier,context)}});
const {UI}=await import('../js/ui.js'),THREE=await import('../vendor/three/three.module.js');
const db=new Map();globalThis.localStorage={getItem:k=>db.get(k)||null,setItem:(k,v)=>db.set(k,v)};
for(const portrait of [false,true]){
 const listeners=new Map(),input={on(k,fn){listeners.set(k,fn)},setEnabled(){}};
 const save=new Save('discovery-'+portrait),game=new Game({input,save});
 const ui=new UI({engine:{input},game,save,levels:LEVELS,audio:{pause(){},hover(){},click(){}},canvas:{style:{},addEventListener(){}}});
 const meta=JSON.parse(readFileSync(new URL('../assets/ui/font.json',import.meta.url)));
 for(const f of Object.values(meta.faces)){
  const pad=(meta.spread+1)/f.em,H=f.glyphs.H;
  f.capTop=H[5]+pad;f.cap=H[3]/f.em-2*pad;
  f.digit=Math.max(...'0123456789'.split('').map(c=>f.glyphs[c][6]));f.range=meta.spread/f.em;
 }
 // Title outlines are unnecessary for this state/handler test; text and buttons use real metrics.
 ui.font={...meta,tex:new THREE.Texture(),shapes:()=>({shapes:[],advance:.6})};
 ui._buildHud();ui._buildPause();ui._wireInput();ui.vw=portrait?4.62:15.38;
 ui.portrait=portrait;ui.safeTop=ui.safeSide=0;ui._layoutHud(ui.vw);
 ui.startLevel(level('2-6'));
 assert.equal(ui.pauseHintText,'');assert.equal(game.hintStep,0);
 assert(!('toastText' in ui),'No automatic level-hint panel is constructed');
 for(let i=0;i<600;i++)game.update(1/120);
 assert.equal(game.hintStep,0);assert.equal(ui.screen,null);
 ui.btnHint.onClick();assert(game.paused);assert.equal(ui.screen.name,'pause');
 assert(ui.pauseHint._str.includes(HINTS['2-6'][0]));assert.equal(game.hintStep,1);
 ui.btnPHint.onClick();assert(ui.pauseHint._str.includes(HINTS['2-6'][1]));
 ui.resume();assert(!game.paused);listeners.get('hint')();assert.equal(game.hintStep,2);
 assert(ui.pauseHint._str.includes(HINTS['2-6'][2]));
 ui.resume();game.state='dead';ui.btnHint.onClick();assert(game.paused,'Hints can be requested after failure');
 ui.startLevel(level('8-2'));assert.equal(game.hintStep,0);assert.equal(ui.pauseHintText,'');
 assert(!ui.btnHint.userData.gone);assert(ui.btnHint.enabled);
}
console.log('Safe laser waiting, shield/hatch escape, powered dock shortcut, field/glass drop, preserved clear routes and opt-in HUD/pause/keyboard hints passed.');
