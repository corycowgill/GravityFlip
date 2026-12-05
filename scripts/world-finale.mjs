import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../js/levels.js';
import { Game } from '../js/game.js';
import { Save } from '../js/save.js';
import { worldCompletion } from '../js/worlds.js';
const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const finale=LEVELS.find(l=>l.id==='7-6');
for(const route of ['clear','shard']){
 const g=new Game();g.load(finale);let next=0,glass=0,shield=false,opened=false;
 for(let frame=0;frame<5400&&g.state==='play';frame++){
  const schedule=plans[finale.id][route];
  if(schedule[next]&&frame===Math.round(schedule[next][0]*.12))g.flip(schedule[next++][1]);
  g.update(1/120);
  for(const e of g.fx)if(e.type==='glass')glass++;
  g.fx.length=0;
  shield ||= g.lasers.some(l=>l.active&&g._effectiveLaserEnd(l).blocked);
  opened ||= g.doorAnimTarget===1;
 }
 assert.equal(g.state,'win');assert(opened&&shield);
 assert.equal(glass,route==='shard'?2:1,'The mastery ascent must break its own hatch');
 assert.equal(g.shards,route==='shard'?g.shardsTotal:0);
}
const save=new Save('worlds');
const basics=LEVELS.filter(l=>l.world===1);
// The last numbered lab can be cleared while a cohort lab is still unfinished.
for(const l of basics.slice(1))save.setCleared(l.id);
assert.equal(worldCompletion(LEVELS,save,{id:basics.at(-1).id,firstClear:true}),null);
let win;
const game=new Game({save});game.load(basics[0]);game.onWin=info=>win=info;game._onWin();
assert.equal(win.firstClear,true);
const summary=worldCompletion(LEVELS,save,win);
assert.equal(summary.world,1);assert.equal(summary.labs,basics.length);
assert.equal(summary.nextId,LEVELS.find(l=>l.world===2).id);
assert.equal(summary.campaignComplete,false);assert.match(summary.preview,/TIMING/);
game.restart();game._onWin();assert.equal(win.firstClear,false);
assert.equal(worldCompletion(LEVELS,save,win),null,'Replays must not repeat first-clear celebrations');
for(const l of LEVELS){save.setCleared(l.id);save.setMedals(l.id,{shard:true,par:true});}
const final=worldCompletion(LEVELS,save,{id:finale.id,firstClear:true});
assert.match(final.preview,/PERFECT CAMPAIGN/);assert(final.campaignComplete);assert.equal(final.nextId,null);assert.equal(final.stars,final.maxStars);
save.resetProgress();assert.equal(worldCompletion(LEVELS,save,{id:finale.id,firstClear:true}),null);
console.log('Finale glass/anchor/shield routes, skipped-lab completion, replay suppression, campaign completion and reset passed.');
