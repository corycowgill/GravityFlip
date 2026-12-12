// Gravity Flip Lab — entry point.
import { playStudioIntro } from "./intro/start.js";
import { Engine } from "./engine.js";
import { Game } from "./game.js";
import { UI } from "./ui.js";
import { AudioFx } from "./audio.js";
import { LEVELS } from "./levels.js";
import { Save } from "./save.js";
import { Renderer3D } from "./render/renderer.js";
import { roomToScreen } from "./orientation.js";

const canvas = document.getElementById("game");
const boot = document.getElementById("boot");      // plain-text fallback, only until WebGL is up (or if it can't start)
const engine = new Engine(canvas);
const save = new Save("gflab.v3");
const audio = new AudioFx(save);
const game = new Game({ save, input: engine.input });
const renderer = new Renderer3D(canvas);
const ui = new UI({ engine, game, audio, save, levels: LEVELS, canvas });

// Sound + haptics for everything the simulation reports.
const buzz = (p) => { if (save.setting("haptics", true)) engine.input.vibrate(p); };
const dirName = (g) => (g.y > 0 ? "down" : g.y < 0 ? "up" : g.x < 0 ? "left" : "right");
renderer.onFx = (e) => {
  switch (e.type) {
    // in the turning room the sound follows the move you made (turn left, turn right, flip over), not the map
    case "flip": audio.flip(game.screenRelative ? roomToScreen(e.to, e.from) : dirName(e.to)); buzz(8); break;
    case "land": audio.land(e.speed); if (e.speed > 620) buzz(15); break;
    case "bounce": case "objBounce": audio.bounce(); buzz(20); break;
    case "glass": audio.shatter(); buzz(25); break;
    case "shard": audio.pickup(); buzz(18); ui.onShard(); break;
    case "die": audio.die(); buzz([60, 30, 60]); break;
    case "win": audio.win(); buzz([20, 40, 20, 40, 60]); break;
    case "plate": if (e.on) audio.plate(); break;
    case "door": audio.door(e.open); break;
    case "laserOn": audio.laser(); break;
    case "thud": audio.thud(e.k); break;
  }
};
// The soundtrack follows the game: one piece for the menus, one per world,
// muffled behind the pause screen, sagging in slow motion and on death.
function scoreMusic() {
  const inLevel = ui.inLevel && game.def;
  audio.setTrack((inLevel && audio.trackForWorld(game.def.world)) || "menu");
  const live = inLevel && !game.paused;
  audio.setState(!!(inLevel && game.paused && ui.screen && ui.screen.name === "pause"), !!(live && game.slow && game.state === "play"), !!(live && game.state === "dead"));
}
// The turning room is a setting: the view rolls so the floor is always at the bottom
// of the screen, and presses are read relative to what you see.
function applyViewSetting() {
  game.screenRelative = renderer.rotateView = save.setting("rotate", true);
}
applyViewSetting();
audio.preload("menu");
engine.input.setEnabled(false);

function fail(err) {
  console.error(err);
  boot.textContent = "This game needs WebGL 2, which this browser or device couldn't start.";
  boot.classList.add("error");
  boot.classList.remove("hidden");
}

async function start() {
  const studioIntro = playStudioIntro();
  try {
    renderer.initGL();
    await ui.init();
    renderer.setUI(ui);
  } catch (err) { return fail(err); }
  boot.classList.add("hidden");

  // The loop runs from here on; until the models arrive it draws the
  // interface's own loading screen.
  engine.start({
    update: (dt) => { if (game.level) game.update(dt); },
    render: (alpha, dt) => {
      if (document.getElementById("studio-intro").open) return;
      if (engine.debug) {
        const info = renderer.renderer.info.render;
        ui.debugText = `${engine.fps.toFixed(0)} fps   ${info.calls} calls   ${(info.triangles / 1000).toFixed(0)}k tris   x${renderer.pixelRatio.toFixed(2)}`;
      }
      scoreMusic();
      applyViewSetting();
      renderer.frame(game, alpha, dt);
    },
  });

  try {
    await Promise.all([renderer.loadAssets("assets/models/lab.glb"), studioIntro]);
  } catch (err) { return fail(err); }
  // The menu floats over a live view of the next level.
  game.load(LEVELS.find(l => !save.isCleared(l.id)) || LEVELS[0]);
  ui.loaded();
  ui.showMenu();
}
start();

// Leaving the tab or the window mid-level pauses the game rather than freezing it.
document.addEventListener("visibilitychange", () => { if (document.hidden) { ui.pause(); engine.pause(); } else engine.resume(); });
window.addEventListener("blur", () => ui.pause());

window.__gf = { engine, game, ui, save, renderer, audio, LEVELS };
