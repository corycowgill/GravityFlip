// A world is complete only after every lab is cleared, including skipped cohort labs.
const PREVIEWS = {
  2: "NEXT: TIMING\nRead the warning. Cross between laser pulses.",
  3: "NEXT: OBJECTS\nPark weights on plates and use them as laser shields.",
  4: "NEXT: DESYNC\nYou move first. Plan for the weight that follows later.",
  5: "NEXT: CHAOS\nChain conveyors, springs and ice into a controlled landing.",
  6: "NEXT: FIELDS\nSome parts of the room keep their own down.",
  7: "NEXT: APPLIED PHYSICS\nCombine familiar tools to make the room work for you.",
  8: "NEXT: CHALLENGE LABS\nRide, release, reroute and relay familiar tools in five new experiments.",
};

export function worldCompletion(levels, save, info) {
  if (!info.firstClear) return null;
  const level = levels.find(l => l.id === info.id);
  if (!level) return null;
  const labs = levels.filter(l => l.world === level.world);
  if (!labs.every(l => save.isCleared(l.id))) return null;
  const next = levels.find(l => l.world > level.world && !save.isCleared(l.id));
  const campaignComplete = levels.every(l => save.isCleared(l.id));
  const campaignStars = levels.reduce((sum, l) => sum + save.stars(l.id), 0);
  return {
    world: level.world, name: level.worldName, labs: labs.length,
    stars: labs.reduce((sum, l) => sum + save.stars(l.id), 0), maxStars: labs.length * 3,
    nextId: next?.id || null, campaignComplete,
    preview: next ? PREVIEWS[next.world] : campaignComplete
      ? campaignStars === levels.length * 3
        ? `PERFECT CAMPAIGN\nAll ${levels.length * 3} stars earned. Every experiment complete.`
        : `ALL ${levels.length} LABS CLEARED\nRevisit your favourite puzzles to collect every star.`
      : "MORE TO DISCOVER\nRevisit unfinished labs to complete the other worlds.",
  };
}
