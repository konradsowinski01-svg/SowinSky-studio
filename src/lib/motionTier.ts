export type MotionTier = "high" | "medium" | "low";

type NavigatorMem = Navigator & { deviceMemory?: number };

let cached: MotionTier | null = null;
let sandWebGLCached: boolean | null = null;

function isIOSLike() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS desktop UA
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

function isAndroid() {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
}

/** Mali / older Adreno often compile the sand shader then draw garbage (A51 etc.). */
function isFragileGpu(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return false;
    const renderer = (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "").toLowerCase();
    // Midgard / early Bifrost Mali, older Adreno — known broken smear/sand path.
    if (/mali-g?(71|72|51|52|31|76|77)\b/.test(renderer)) return true;
    if (/mali-t\d/.test(renderer)) return true;
    if (/adreno \(tm\) (3\d{2}|4\d{2}|5[0-3]\d)\b/.test(renderer)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Whether ProjectWarp should run the WebGL sand shader.
 * Android mid-range (Galaxy A51 / Mali-G72) compiles fine but outputs jagged
 * orange fringe + noise — prefer a clean 2D poster there.
 */
export function canUseSandWebGL(tier: MotionTier = getMotionTier()): boolean {
  if (sandWebGLCached !== null) return sandWebGLCached && tier !== "low";
  if (typeof window === "undefined") {
    sandWebGLCached = true;
    return tier !== "low";
  }
  if (isAndroid() || isFragileGpu()) {
    sandWebGLCached = false;
    return false;
  }
  sandWebGLCached = true;
  return tier !== "low";
}

/**
 * Quality ladder for continuous effects (canvas / WebGL / Lenis).
 * Apple Silicon / desktop keep full fidelity; Android mid-range
 * (Edge 50 class) gets medium/low so the page stays scrollable.
 */
export function getMotionTier(): MotionTier {
  if (cached) return cached;
  if (typeof window === "undefined") return "high";

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cached = "low";
    return cached;
  }

  // Flagship phones that already feel great — don't strip the look.
  if (isIOSLike()) {
    cached = "high";
    return cached;
  }

  const cores = navigator.hardwareConcurrency || 8;
  const mem = (navigator as NavigatorMem).deviceMemory;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  const weakCpu = cores <= 6;
  const weakRam = typeof mem === "number" && mem <= 4;
  const smallPhone = shortSide > 0 && shortSide < 430;

  if (isAndroid()) {
    // Keep Android off Lenis/`high` (compositor fights), but prefer
    // `medium` so portfolio sand WebGL + DNA still run. Only very weak
    // devices drop to static posters / light DNA.
    cached = weakCpu && weakRam ? "low" : "medium";
    return cached;
  }

  // Desktop (Windows/macOS/Linux): prefer `high`. Only demote clearly weak
  // machines — many Windows laptops report 4–8 cores and still handle the
  // sand shader fine; stripping them to static looked "broken".
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  if (weakCpu && weakRam) {
    cached = coarse || smallPhone ? "low" : "medium";
    return cached;
  }
  if (weakCpu || weakRam) {
    cached = "medium";
    return cached;
  }
  cached = "high";
  return cached;
}

/** Cap backing-store resolution for 2D/WebGL canvases. */
export function canvasDpr(tier: MotionTier = getMotionTier()): number {
  const raw = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  if (tier === "low") return 1;
  if (tier === "medium") return Math.min(raw, 1.25);
  return Math.min(raw, 2);
}

export function isTouchMotion(): boolean {
  return getMotionTier() !== "high";
}
