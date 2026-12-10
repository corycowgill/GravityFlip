export const directionName=g=>g.x>0?'RIGHT':g.x<0?'LEFT':g.y<0?'UP':'DOWN';
export function gravityCue(game){
 const p=game.player,g=p.gravity;
 // Read the field directly: cached player acceleration can be stale just after a flip.
 const effective=game.level.gravityAt(p.x+p.w/2,p.y+p.h/2,g);
 const field=effective!==g;
 return {selected:directionName(g),effective:directionName(effective),field,vector:effective};
}

// Velocity is independent of the selected force. Hide the tail near rest.
export function motionCue(player){
 const speed=Math.hypot(player.vx,player.vy);
 return speed<80?null:{x:player.vx/speed,y:-player.vy/speed,length:.5+Math.min(1,speed/900)*.8};
}
const PREVIEW_LABELS={landing:'LANDING',bounce:'BOUNCE CONTINUES','glass-break':'GLASS BREAKS — PATH CONTINUES','glass-block':'GLASS — NEEDS MORE SPEED',cutoff:'PREVIEW LIMIT — PATH CONTINUES',danger:'DANGER',win:'EXIT'};
export const previewLabel=outcome=>PREVIEW_LABELS[outcome]||'';
