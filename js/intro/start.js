// Shared Hallucinated Games studio animation, with an accessible skip control.
export async function playStudioIntro() {
  const dialog = document.getElementById("studio-intro");
  const intro = window.HallucinatedIntro;
  const params = new URLSearchParams(location.search);
  if (!intro || !dialog?.showModal || params.has("nointro") || params.get("intro") === "0") return;
  return new Promise(resolve => {
    let frame = 0, timeout = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      dialog.removeEventListener("close", finish);
      dialog.removeEventListener("click", skip);
      dialog.removeEventListener("keydown", key);
      if (dialog.open) dialog.close();
      resolve();
    };
    const skip = event => { event.stopPropagation(); finish(); };
    const key = event => {
      event.stopPropagation();
      if (["Escape", "Enter", " "].includes(event.key)) { event.preventDefault(); finish(); }
    };
    dialog.addEventListener("click", skip);
    dialog.addEventListener("keydown", key);
    dialog.addEventListener("close", finish);
    try {
      dialog.showModal();
      timeout = setTimeout(finish, 6500);
      const canvas = dialog.querySelector("canvas"), ctx = canvas.getContext("2d");
      if (!ctx) { finish(); return; }
      const draw = t => {
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
        canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
        intro.renderFrame(ctx, t, canvas.width, canvas.height);
      };
      intro.ensureFonts().then(() => {
        if (!dialog.open) return;
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
          draw(3.6);
          clearTimeout(timeout);
          timeout = setTimeout(finish, 1600);
          return;
        }
        const start = performance.now();
        const animate = now => {
          if (!dialog.open) return;
          try {
            const t = (now - start) / 1000;
            if (t >= intro.DURATION) { finish(); return; }
            draw(t);
            frame = requestAnimationFrame(animate);
          } catch { finish(); }
        };
        frame = requestAnimationFrame(animate);
      }).catch(finish);
    } catch { finish(); }
  });
}
