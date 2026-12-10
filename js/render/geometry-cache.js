// Rebuild guidance only when the machinery or its visible cue changes.
export class GeometryCache {
 constructor(){this.values=[];}
 track(value){const i=this.cursor++;if(this.values[i]!==value){this.values[i]=value;this.changed=true;}}
 dirty(game,circuit,pulse){
  this.cursor=0;this.changed=false;
  this.track(game.player.x);this.track(game.player.y);
  this.track(game.player.vx);this.track(game.player.vy);
  this.track(game.player.gravity.x);this.track(game.player.gravity.y);
  this.track(game.level);this.track(game.state);this.track(game.deathInfo);
  this.track(circuit?.signature);this.track(circuit?.ready);this.track(circuit?.open);this.track(pulse);
  this.track(game.dynObjs.length);
  for(const o of game.dynObjs){this.track(o.x);this.track(o.y);this.track(o.desyncTimer);this.track(o.commandFlash);this.track(o.pendingGravity?.x);this.track(o.pendingGravity?.y);}
  this.track(game.lasers.length);for(const l of game.lasers)this.track(l.active);
  if(this.values.length!==this.cursor){this.values.length=this.cursor;this.changed=true;}
  return this.changed;
 }
}
