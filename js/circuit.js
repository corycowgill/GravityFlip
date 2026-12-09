// Presentation-only shared-circuit state. Door groups are cached per level.
import {T, COLS} from './tiles.js';
const rooms=new WeakMap();
export function circuitState(game){
 const level=game.level;if(!level)return null;
 let room=rooms.get(level);
 if(!room){
  const plates=[],remaining=new Set();level.baseGrid.forEach((t,i)=>{if(t===T.PLATE)plates.push(i);if(t===T.DOOR)remaining.add(i)});
  const doors=[];
  while(remaining.size){
   const start=remaining.values().next().value,cells=[start];remaining.delete(start);
   for(let n=0;n<cells.length;n++)for(const next of[cells[n]-COLS,cells[n]+COLS,...(cells[n]%COLS?[cells[n]-1]:[]),...(cells[n]%COLS<COLS-1?[cells[n]+1]:[])])if(remaining.delete(next))cells.push(next);
   const xs=cells.map(i=>i%COLS),ys=cells.map(i=>Math.floor(i/COLS));
   doors.push({cells,left:Math.min(...xs),right:Math.max(...xs)+1,top:Math.min(...ys),bottom:Math.max(...ys)+1});
  }
  room={plates,doors};rooms.set(level,room);
 }
 if(!room.plates.length)return null;
 const pressed=room.plates.reduce((n,i)=>n+Number(game._activePlates.has(i)),0),total=room.plates.length;
 const ready=pressed===total,open=room.doors.length>0&&room.doors.every(d=>d.cells.every(i=>level.grid[i]!==T.DOOR));
 const phase=ready?(open?'OPEN':'OPENING'):(open?'CLOSING':`${total-pressed} MORE`);
 return {...room,pressed,total,ready,open,text:`PLATES ${pressed}/${total}  |  ${phase}`};
}
export class CircuitFeedback{
 constructor(){this.level=null;this.active=new Set();this.pulse=0;this.time=0;}
 update(game,dt){
  const state=circuitState(game);
  if(this.level!==game.level||game.elapsed<this.time){this.level=game.level;this.active=new Set(game._activePlates);this.pulse=0;}
  else if(this.active.size!==game._activePlates.size||[...this.active].some(i=>!game._activePlates.has(i))){this.active=new Set(game._activePlates);this.pulse=.8;}
  else if(!game.paused&&game.state==='play')this.pulse=Math.max(0,this.pulse-dt);
  this.time=game.elapsed;return state;
 }
}
