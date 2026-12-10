import {unlockedLevels} from './progression.js';
export function objective(level,save){
 const id=level.id;
 if(!save.isCleared(id))return 'Reach the exit. The shard is optional.';
 if(!save.data.shard[id])return save.data.par[id]?'Collect the shard. Your other stars stay saved.':`Collect the shard and finish within ${level.par} flips, without undo.`;
 if(!save.data.par[id])return `Finish with the shard in ${level.par} flips or fewer, without undo.`;
 return 'All 3 stars saved. Replay for a better route.';
}
export function nextStarLevel(levels,save){
 const available=unlockedLevels(levels,save);
 return levels.find(l=>available.has(l.id)&&save.isCleared(l.id)&&save.stars(l.id)<3)||levels.find(l=>available.has(l.id)&&!save.isCleared(l.id))||null;
}
export function replayAdvice(level,save,info){
 if(save.stars(level.id)===3)return 'All 3 stars are saved. This replay cannot remove them.';
 if(info.usedUndo)return `Practice run: collect the shard and use ${level.par} flips or fewer without undo.`;
 return 'NEXT: '+objective(level,save);
}
