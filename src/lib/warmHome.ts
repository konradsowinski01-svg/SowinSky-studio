/**
 * Prefetch home images (and lightly DNA) while the gate is up.
 * Keep this cheap on Android — WebGL nudges + parallel decode froze Edge 50 Fusion
 * so hard the black #/w screen never dismissed.
 */

import { logoParts } from "../data/logo";
import { projects } from "../data/site";
import { isAndroid } from "./motionTier";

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
      // decode() on mid Android can stall the main thread — skip it there.
      if (!isAndroid() && typeof img.decode === "function") {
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
 * Idempotent. Always resolves so reveal never hangs.
 */
export function warmHome(onProgress?: (p: WarmProgress) => void): Promise<void> {
  if (warmDone) {
    onProgress?.({ done: 1, total: 1 });
    return Promise.resolve();
  }
  if (warmPromise) return warmPromise;

  warmPromise = (async () => {
    const images = homeImageUrls();
    const android = isAndroid();
    // Android: covers only, sequential — avoid saturating Chrome + GPU.
    // Desktop: covers + DNA fetch in parallel.
    const jobs: Array<() => Promise<void>> = images.map((src) => () => loadImage(src));
    if (!android) {
      jobs.push(() =>
        fetch(DNA_SRC)
          .then((r) => r.arrayBuffer())
          .then(() => undefined)
          .catch(() => undefined),
      );
    }

    const total = Math.max(1, jobs.length);
    let done = 0;
    const bump = () => {
      done += 1;
      onProgress?.({ done, total });
    };

    if (android) {
      for (const job of jobs) {
        try {
          await job();
        } catch {
          /* ignore */
        }
        bump();
        // Yield between images so CardIntro timers / tap stay responsive.
        await new Promise<void>((r) => window.setTimeout(r, 0));
      }
    } else {
      await Promise.all(
        jobs.map((job) =>
          job().then(bump, () => {
            bump();
          }),
        ),
      );
    }

    warmDone = true;
    onProgress?.({ done: total, total });
  })();

  return warmPromise;
}

/** Wait for warm, but never block reveal longer than `ms`. */
export function warmHomeOrTimeout(ms = 2200): Promise<void> {
  const budget = isAndroid() ? Math.min(ms, 600) : ms;
  return Promise.race([
    warmHome(),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, budget);
    }),
  ]);
}
