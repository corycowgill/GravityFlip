import assert from 'node:assert/strict';
import{Game}from'../js/game.js';import{LEVELS}from'../js/levels.js';
import{circuitState,CircuitFeedback}from'../js/circuit.js';
import{readFileSync}from'node:fs';
const plans=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const make=id=>{const g=new Game({input:{on(){},setEnabled(){}}});g.load(LEVELS.find(l=>l.id===id));return g};
assert.equal(circuitState(make('1-1')),null);
const single=circuitState(make('3-3'));assert.equal(single.total,1);assert.equal(single.text,'PLATES 0/1  |  1 MORE');
const tall=circuitState(make('8-1'));assert.equal(tall.doors.length,2);assert.deepEqual(tall.doors.map(d=>d.cells.length).sort((a,b)=>a-b),[1,6]);
assert.equal(circuitState(make('8-6')).doors.length,2);
const g=make('8-7'),feedback=new CircuitFeedback(),seen=new Set();let next=0,changes=0;
for(let f=0;f<3600&&g.state==='play';f++){
 const s=plans['8-7'].clear;if(s[next]&&f===Math.round(s[next][0]*.12))g.flip(s[next++][1]);g.update(1/120);
 const state=feedback.update(g,1/120);seen.add(state.text);if(feedback.pulse===.8)changes++;
 if(state.pressed===1){assert(!state.ready);assert(!state.open)}
}
assert.equal(g.state,'win');assert(seen.has('PLATES 0/2  |  2 MORE'));assert(seen.has('PLATES 1/2  |  1 MORE'));assert(seen.has('PLATES 2/2  |  OPENING'));assert(seen.has('PLATES 2/2  |  OPEN'));assert.equal(changes,2);
const relay=make('8-4'),phases=new Set();let input=0;
for(let frame=0;frame<1400&&relay.state==='play';frame++){
 const s=plans['8-4'].clear;if(s[input]&&frame===Math.round(s[input][0]*.12))relay.flip(s[input++][1]);
 relay.update(1/120);phases.add(circuitState(relay).text);relay.fx.length=0;
}
assert(phases.has('PLATES 0/1  |  CLOSING'),'Releasing a plate describes the retracting shutter truthfully');
// Feedback is derived from the restored simulation, not a second circuit state.
const r=make('8-6'),fx=new CircuitFeedback();fx.update(r,0);const initial=r.snapshot();
for(let n=0;n<100;n++){r.update(1/120);fx.update(r,1/120)}
assert.equal(circuitState(r).pressed,1);r.paused=true;const pulse=fx.pulse;fx.update(r,10);assert.equal(fx.pulse,pulse);
r.paused=false;r.restore(initial);fx.update(r,0);assert.equal(fx.pulse,0);assert.equal(circuitState(r).pressed,0);
r.restart();fx.update(r,0);assert.equal(fx.pulse,0);
r.load(LEVELS[0]);assert.equal(fx.update(r,0),null);
console.log('Circuit counts, actual shutter state, grouped gates, partial/open text, transient cues, pause, restore, restart and room reset passed.');
