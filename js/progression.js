// Opening controls stay sequential. Later cohorts let a player switch puzzles.
export function unlockedLevels(levels, save) {
  const unlocked = new Set(levels.filter(level => save.isCleared(level.id)).map(level => level.id));
  const worlds = [...new Set(levels.map(level => level.world))];
  let open = true;
  for (const world of worlds) {
    const labs = levels.filter(level => level.world === world);
    const groups = [];
    let start = 0;
    if (world === 1) {
      groups.push(labs.slice(0, 1), labs.slice(1, 2));
      start = 2;
    }
    for (let i = start; i < labs.length; i += 3) groups.push(labs.slice(i, i + 3));
    for (const group of groups) {
      if (open) for (const level of group) unlocked.add(level.id);
      const cleared = group.filter(level => save.isCleared(level.id)).length;
      // Supplemental labs preserve the clear threshold of the original group.
      const required = Math.min(2, group.filter(level => !level.bonus).length);
      open = open && cleared >= required;
    }
  }
  return unlocked;
}
