/**
 * Preload heavy home assets while #/w “Dotknij” / Preloader is on screen,
 * so reveal doesn't hitch on covers, DNA mesh, or a cold GPU.
 */

import { logoParts } from "../data/logo";
import { projects } from "../data/site";

const DNA_SRC = `${import.meta.env.BASE_URL}dna-helix.obj`;
const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`;

export type WarmProgress = { done: number; total: number };

let warmPromise: Promise<void> | null = null;
let warmDone = false;

export function isHomeWarm(): boolean {
  return warmDone;
}

function loadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (typeof img.decode === "function") {
        void img.decode().then(
          () => resolve(),
          () => resolve(),
        );
        return;
      }
      resolve();
    };
    img.onerror = () => resolve();
    img.src = src;
  });
}

function nudgeGpu(): Promise<void> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 8;
      const gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: false,
        powerPreference: "default",
      });
      if (gl) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    } catch {
      /* ignore */
    }
    // Yield so decode/layout work can land before reveal.
    requestAnimationFrame(() => resolve());
  });
}

function homeImageUrls(): string[] {
  const urls: string[] = [];
  for (const project of projects) {
    if (project.cover) urls.push(asset(project.cover));
  }
  for (const part of logoParts) {
    urls.push(part.src, part.src2x);
  }
  return [...new Set(urls)];
}

/**
 * Idempotent. Safe to call from CardIntro + Preloader + App.
 * Always resolves (errors are swallowed) so reveal never hangs.
 */
export function warmHome(onProgress?: (p: WarmProgress) => void): Promise<void> {
  if (warmDone) {
    onProgress?.({ done: 1, total: 1 });
    return Promise.resolve();
  }
  if (warmPromise) return warmPromise;

  warmPromise = (async () => {
    const images = homeImageUrls();
    const jobs: Array<() => Promise<void>> = [
      ...images.map((src) => () => loadImage(src)),
      () =>
        fetch(DNA_SRC)
          .then((r) => r.text())
          .then(() => undefined)
          .catch(() => undefined),
      () => nudgeGpu(),
    ];
    const total = jobs.length;
    let done = 0;
    const bump = () => {
      done += 1;
      onProgress?.({ done, total });
    };

    // Parallel — browser HTTP/2 multiplexes; keep main thread free via promises.
    await Promise.all(
      jobs.map((job) =>
        job().then(bump, () => {
          bump();
        }),
      ),
    );
    warmDone = true;
    onProgress?.({ done: total, total });
  })();

  return warmPromise;
}

/** Wait for warm, but never block reveal longer than `ms`. */
export function warmHomeOrTimeout(ms = 2200): Promise<void> {
  return Promise.race([
    warmHome(),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms);
    }),
  ]);
}
