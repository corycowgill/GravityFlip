// Stress-test the published routes through normal game controls, without searching.
import {readFileSync,writeFileSync} from 'node:fs';
import {Game} from '../js/game.js';
import {LEVELS} from '../js/levels.js';
const saved=JSON.parse(readFileSync(new URL('./solutions.json',import.meta.url)));
const HZ=120,DT=1/HZ,JITTER=12;
const game=new Game({input:{on(){},setEnabled(){}}});
const quiet=()=>game.player.grounded&&Math.abs(game.player.vx)<4&&Math.abs(game.player.vy)<4&&!game.player.bufferDir&&game.dynObjs.every(o=>Math.abs(o.vx)<4&&Math.abs(o.vy)<4&&!o.pendingGravity)&&Math.abs(game.doorAnim-game.doorAnimTarget)<.01;
function replay(def,schedule,shard){
 game.load(def);let next=0;
 for(let f=0;f<schedule.at(-1)[0]+720&&game.state==='play';f++){
  if(schedule[next]&&f===schedule[next][0])game.flip(schedule[next++][1]);
  game.update(DT);game.fx.length=0;
 }
 return game.state==='win'&&(!shard||(game.shards===game.shardsTotal&&game.flips<=def.par));
}
function classify(def,route){
 const schedule=route.map(([t,d])=>[Math.round(t*.12),d,false]);game.load(def);let next=0,quietSince=-1;
 for(let f=0;next<schedule.length;f++){
  if(quiet()){if(quietSince<0)quietSince=f}else quietSince=-1;
  if(f===schedule[next][0]){schedule[next][2]=next>0&&(quietSince<0||f-quietSince<JITTER);game.flip(schedule[next++][1]);quietSince=-1;}
  game.update(DT);game.fx.length=0;
 }
 return schedule;
}
function errors(plan,offset){const result=[];plan.forEach(([f,d,relative],i)=>{const base=relative&&i?result[i-1][0]+f-plan[i-1][0]:f;result.push([Math.max(i?result[i-1][0]+1:1,base+offset[i]),d,relative])});return result;}
const report=[];let trials=0;
for(const def of LEVELS){const result={id:def.id,name:def.name,revision:def.revision,clear:null,shard:null};
 for(const kind of ['clear','shard']){
  const source=saved[def.id]?.[kind];let failure=null,count=0;
  if(!source?.length||source[0][0]<600||source.some((s,i)=>i&&s[0]-source[i-1][0]<300))failure='Missing route or input spacing below limits';
  else {
   const plan=classify(def,source),n=plan.length;
   const cases=[new Array(n).fill(0),new Array(n).fill(-12),new Array(n).fill(12)];
   for(let i=0;i<n;i++)for(const delta of[-12,12]){const e=new Array(n).fill(0);e[i]=delta;cases.push(e)}
   let seed=1234567+n;for(let k=0;k<240;k++)cases.push(plan.map(()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.round((seed/4294967296*2-1)*12)}));
   for(const e of cases){count++;trials++;if(!replay(def,errors(plan,e),kind==='shard')){failure='Timing offsets (120 Hz frames): '+JSON.stringify(e);break}}
  }
  result[kind]={passed:failure===null,trials:count,failure};
 }
 report.push(result);console.log(`${result.clear.passed&&result.shard.passed?'PASS':'FAIL'} ${def.id} clear=${result.clear.trials} shard=${result.shard.trials}`);
}
const passed=report.every(r=>r.clear.passed&&r.shard.passed);
const output={sourceCommit:process.env.AUDIT_SOURCE_COMMIT||null,levels:LEVELS.length,trials,passed,firstInputMs:600,nominalInputGapMs:300,jitterMs:100,randomSamplesPerRoute:240,results:report};
const args=process.argv.slice(2),json=args.indexOf('--json');if(json>=0)writeFileSync(args[json+1],JSON.stringify(output,null,2)+'\n');
console.log(`${passed?'PASS':'FAIL'}: ${LEVELS.length} levels, ${trials} replay trials. Timing validation is simulation evidence, not fresh-player playtesting.`);if(!passed){console.log(JSON.stringify(report.filter(r=>!r.clear.passed||!r.shard.passed)));process.exitCode=1;}
