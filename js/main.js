// Gravity Flip Lab — entry point.
import { Engine } from "./engine.js";
import { Game } from "./game.js";
import { UI } from "./ui.js";
import { AudioFx } from "./audio.js";
import { LEVELS } from "./levels.js";
import { Save } from "./save.js";
import { Renderer3D } from "./render/renderer.js";

const canvas = document.getElementById("game");
const boot = document.getElementById("boot");      // plain-text fallback, only until WebGL is up (or if it can't start)
const engine = new Engine(canvas);
const audio = new AudioFx();
const save = new Save("gflab.v3");
const game = new Game({ save, input: engine.input });
const renderer = new Renderer3D(canvas);
const ui = new UI({ engine, game, audio, save, levels: LEVELS, canvas });

// Sound + haptics for everything the simulation reports.
const buzz = (p) => engine.input.vibrate(p);
renderer.onFx = (e) => {
  switch (e.type) {
    case "flip": audio.flip(); buzz(8); break;
    case "land": audio.land(); if (e.speed > 620) buzz(15); break;
    case "bounce": case "objBounce": audio.bounce(); buzz(20); break;
    case "glass": audio.shatter(); buzz(25); break;
    case "shard": audio.pickup(); buzz(18); ui.onShard(); break;
    case "die": audio.die(); buzz([60, 30, 60]); break;
    case "win": audio.win(); buzz([20, 40, 20, 40, 60]); break;
    case "plate": if (e.on) audio.click(); break;
    case "door": audio.door(e.open); break;
    case "laserOn": audio.laser(); break;
    case "thud": audio.thud(e.k); break;
  }
};
engine.input.on("flip", () => audio.resume());
engine.input.setEnabled(false);

function fail(err) {
  console.error(err);
  boot.textContent = "This game needs WebGL 2, which this browser or device couldn't start.";
  boot.classList.add("error");
  boot.classList.remove("hidden");
}

async function start() {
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
      if (engine.debug) {
        const info = renderer.renderer.info.render;
        ui.debugText = `${engine.fps.toFixed(0)} fps   ${info.calls} calls   ${(info.triangles / 1000).toFixed(0)}k tris   x${renderer.pixelRatio.toFixed(2)}`;
      }
      renderer.frame(game, alpha, dt);
    },
  });

  try {
    await renderer.loadAssets("assets/models/lab.glb");
  } catch (err) { return fail(err); }
  // The menu floats over a live view of the next level.
  game.load(LEVELS.find(l => !save.isCleared(l.id)) || LEVELS[0]);
  ui.loaded();
  ui.showMenu();
}
start();

document.addEventListener("visibilitychange", () => { if (document.hidden) engine.pause(); else engine.resume(); });
window.addEventListener("blur", () => engine.pause());
window.addEventListener("focus", () => engine.resume());

window.__gf = { engine, game, ui, save, renderer, LEVELS };
