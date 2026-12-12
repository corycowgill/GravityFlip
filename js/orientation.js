// The turning room.
//
// With the rotating view on, the camera rolls so that whichever wall is the
// floor sits at the bottom of the screen, and a swipe or key press means
// "towards that side of the screen", not "towards that side of the map".
// The simulation never knows: it still works in the room's own directions,
// and these helpers translate at the two edges (input in, labels out).
//
// Vectors are in room coordinates: x to the right, y down.
const VEC = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
export const nameOf = (v) => (v.y > 0 ? "down" : v.y < 0 ? "up" : v.x < 0 ? "left" : "right");

// A direction on the screen -> the room direction it points at while `gravity` is the floor.
export function screenToRoom(screenDir, gravity) {
  const g = gravity;
  switch (screenDir) {
    case "down": return nameOf(g);
    case "up": return nameOf({ x: -g.x, y: -g.y });
    case "right": return nameOf({ x: g.y, y: -g.x });
    case "left": return nameOf({ x: -g.y, y: g.x });
  }
  return screenDir;
}

// A room direction -> where it points on the screen while `gravity` is the floor.
export function roomToScreen(roomDir, gravity) {
  const v = typeof roomDir === "string" ? VEC[roomDir] : roomDir;
  for (const s of ["down", "up", "left", "right"]) if (screenToRoom(s, gravity) === nameOf(v)) return s;
  return nameOf(v);
}

// Camera roll, in radians, that puts `gravity` at the bottom of the screen
// (positive turns the room clockwise as you look at it).
export const spinFor = (gravity) => Math.atan2(gravity.x, gravity.y);
