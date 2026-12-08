/** Shared cover decode — one network fetch per URL across warmHome + ProjectWarp. */

const cache = new Map<string, Promise<HTMLImageElement>>();

function loadOnce(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (typeof img.decode === "function") {
        void img.decode().then(
          () => resolve(img),
          () => resolve(img),
        );
        return;
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error(`cover failed: ${src}`));
    img.src = src;
  });
}

/** Load (or reuse) a cover. Retries once on failure. */
export function loadCoverImage(src: string): Promise<HTMLImageElement> {
  const hit = cache.get(src);
  if (hit) return hit;

  const task = loadOnce(src).catch(() =>
    // Brief pause then one retry — flaky mobile connections drop parallel loads.
    new Promise<HTMLImageElement>((resolve, reject) => {
      window.setTimeout(() => {
        loadOnce(src).then(resolve, reject);
      }, 280);
    }),
  );

  cache.set(src, task);
  task.catch(() => {
    cache.delete(src);
  });
  return task;
}

/** Prefetch without throwing — used by warmHome. */
export function prefetchCover(src: string): Promise<void> {
  return loadCoverImage(src).then(
    () => undefined,
    () => undefined,
  );
}
