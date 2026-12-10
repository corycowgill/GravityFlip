import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {Game} from '../js/game.js';
import {Save} from '../js/save.js';
import {LEVELS} from '../js/levels.js';
import {motionCue,previewLabel} from '../js/gravity-cue.js';
import {GeometryCache} from '../js/render/geometry-cache.js';
const input={on(){},setEnabled(){}},def=id=>LEVELS.find(l=>l.id===id);
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const step=(g,n)=>{for(let i=0;i<Math.round(n*120)&&g.state==='play';i++)g.update(1/120)};
function run(id,s){const g=new Game({input});g.load(def(id));let i=0;for(let f=0;f<5400&&g.state==='play';f++){if(s[i]&&f===Math.round(s[i][0]*.12))g.flip(s[i++][1]);g.update(1/120)}return g}
const conveyor=new Game({input});conveyor.load(def('5-1'));step(conveyor,1);const start=conveyor.player.x;
step(conveyor,12);assert.equal(conveyor.state,'play');assert.equal(conveyor.player.x,start);assert.equal(conveyor.flips,0);assert.equal(conveyor.shards,0);
assert.equal(run('5-1',[[12000,'right']]).state,'dead','The safe shelf must not bypass the spikes');
for(const id of ['4-1','5-1'])for(const route of ['clear','shard']){const g=run(id,plans[id][route]);assert.equal(g.state,'win');if(route==='shard'){assert.equal(g.shards,1);assert(g.flips<=g.def.par)}}
assert.equal(run('5-1',plans['5-1'].shard.map(([t,d])=>[t+10000,d])).state,'win','The player chooses when the conveyor challenge starts');
const noBelts={...def('5-1'),layout:def('5-1').layout.replaceAll('~','#')};
const beltless=new Game({input});beltless.load(noBelts);step(beltless,.7);beltless.flip('up');step(beltless,1.9);beltless.flip('down');step(beltless,.8);beltless.flip('right');step(beltless,3);assert.notEqual(beltless.state,'win','The solved route still needs belt transport');
const ack=new Game({input});ack.load(def('1-1'));assert.equal(ack.player.flipFlash,0);assert.equal(ack.flip('right'),'ok');step(ack,.05);const flash=ack.player.flipFlash;assert.equal(ack.flip('right'),null);assert.equal(ack.player.flipFlash,flash,'No-op input must not retrigger acknowledgement');assert.equal(ack.flip('up'),'ok');assert(ack.player.flipFlash>flash);
const lag=new Game({input});lag.load(def('4-1'));step(lag,.8);lag.flip('up');step(lag,.5);lag.flip('right');step(lag,.05);
assert(lag.dynObjs[0].commandFlash>0);assert.equal(lag.dynObjs[0].pendingGravity.x,1);
step(lag,.5);assert.equal(lag.dynObjs[0].commandFlash,0);
assert.equal(run('4-1',[[800,'up'],[3000,'right'],[4500,'down'],[6500,'right']]).state,'win','A late first command is recoverable by returning the weight to the plate');
const cue=motionCue({vx:300,vy:-400});assert.equal(cue.x,.6);assert.equal(cue.y,.8);assert.equal(motionCue({vx:0,vy:0}),null);
const cache=new GeometryCache();cache.dirty(lag,null,0);lag.player.vx+=100;assert(cache.dirty(lag,null,0),'Velocity changes invalidate the motion tail even at the same position');
function room(tile,distance=2){
 const rows=Array.from({length:17},(_,y)=>Array.from({length:30},(_,x)=>!x||x===29||!y||y===16?'#':'.'));
 rows[10][5]='@';rows[1][28]='E';if(tile)for(let y=1;y<16;y++)rows[y][5+distance]=tile;
 const g=new Game({input});g.load({...LEVELS[0],id:'probe',layout:rows.map(r=>r.join('')).join('\n')});return g;
}
for(const [tile,want,distance] of [['#','landing',3],['B','bounce',3],['G','glass-break',3],['G','glass-block',1],[null,'cutoff',2],['<','danger',3],['E','win',3]]){
 const g=room(tile,distance),before=g.snapshot(),p=g.preview('right',tile?1.2:.01);
 assert.equal(p.outcome,want);assert.deepEqual(g.snapshot(),before,'Preview never changes the real attempt');assert(p.points.length<=48);assert(previewLabel(p.outcome));
}
const db=new Map();globalThis.localStorage={getItem:k=>db.get(k)||null,setItem:(k,v)=>db.set(k,v)};
for(const id of ['4-1','5-1']){
 db.set(id,JSON.stringify({cleared:{[id]:true},shard:{[id]:true},par:{[id]:true},best:{[id]:1},runs:{[id]:{flips:1,time:1,samples:[[0,0,0,0]]}}}));
 const save=new Save(id);assert.equal(save.stars(id),3);assert.equal(save.getBest(id,def(id).revision),null);assert.equal(save.getRun(id,def(id).revision),null);
}
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:s,c)}});
const THREE=await import('../vendor/three/three.module.js'),{Guidance}=await import('../js/render/guidance.js');
const g=room('#',3),guidance=new Guidance(new THREE.Scene());guidance.update(g,.016);assert(!guidance.end.visible);assert(!guidance.endMark.visible);
g.previewDir='right';guidance.update(g,.016);assert(guidance.end.visible);assert(guidance.endMark.visible);assert.equal(guidance.prediction.outcome,'landing');
g.previewDir=null;guidance.update(g,.016);assert(!guidance.endMark.visible);assert(!guidance.dots.visible);
assert.equal(guidance.endMark.geometry.attributes.position.count,16,'Preview markers use one fixed buffer');
console.log('Stationary conveyor, delayed-command recovery/replacement, velocity cues/cache, typed bounded nonmutating previews and opt-in marker rendering passed.');
