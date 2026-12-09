export const directionName=g=>g.x>0?'RIGHT':g.x<0?'LEFT':g.y<0?'UP':'DOWN';
export function gravityCue(game){
 const p=game.player,g=p.gravity;
 // Read the field directly: cached player acceleration can be stale just after a flip.
 const effective=game.level.gravityAt(p.x+p.w/2,p.y+p.h/2,g);
 const field=effective!==g;
 return {selected:directionName(g),effective:directionName(effective),field,vector:effective};
}
