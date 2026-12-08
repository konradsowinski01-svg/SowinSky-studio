export type MotionTier = "high" | "medium" | "low";

type NavigatorMem = Navigator & { deviceMemory?: number };

let cached: MotionTier | null = null;
/** Cached GPU sand capability (independent of motion tier). */
let sandGpuOk: boolean | null = null;

function isIOSLike() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS desktop UA
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

export function isAndroid() {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
}

function readGpuRenderer(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return "";
    return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "").toLowerCase();
  } catch {
    return null;
  }
}

/** Mid-range chips: shader links, then jagged garbage or freezes Chrome (A51, Edge 50 Fusion). */
function isFragileGpu(renderer: string): boolean {
  if (/mali-g?(71|72|51|52|31|76|77)\b/.test(renderer)) return true;
  if (/mali-t\d/.test(renderer)) return true;
  // Adreno through 5xx, early 6xx, and 710–725 (SD 7s Gen 2 / Edge 50 Fusion).
  if (/adreno \(tm\) (3\d{2}|4\d{2}|5\d{2}|6[0-3]\d|71\d|72\d)\b/.test(renderer)) return true;
  return false;
}

/** True flagship Android GPUs only — mid “7xx” like Adreno 710 still melts / glitches. */
function isStrongAndroidGpu(renderer: string): boolean {
  // Adreno 640–650 (older flagships) or 730+ (SD 8 Gen 1+)
  if (/adreno \(tm\) (6[4-9]\d|7[3-9]\d|[8-9]\d{2}|[1-9]\d{3})\b/.test(renderer)) return true;
  // Mali-G78 / G715+ / Immortalis (not every G71x mid-range)
  if (/mali-g7[89]\b/.test(renderer)) return true;
  if (/mali-g7[1-9]\d\b/.test(renderer)) return true;
  if (/mali-g[89]\d*\b/.test(renderer)) return true;
  if (/immortalis/.test(renderer)) return true;
  if (/xclipse/.test(renderer)) return true;
  return false;
}

function sandGpuCapable(): boolean {
  if (sandGpuOk !== null) return sandGpuOk;
  if (typeof window === "undefined") {
    sandGpuOk = true;
    return true;
  }

  const renderer = readGpuRenderer();
  // No WebGL at all → static posters.
  if (renderer === null) {
    sandGpuOk = false;
    return false;
  }

  if (renderer && isFragileGpu(renderer)) {
    sandGpuOk = false;
    return false;
  }

  if (isAndroid()) {
    const cores = navigator.hardwareConcurrency || 0;
    const mem = (navigator as NavigatorMem).deviceMemory;
    // Privacy-blocked renderer string: only trust clearly strong devices.
    const gpuOk = renderer ? isStrongAndroidGpu(renderer) : false;
    const ramOk = typeof mem !== "number" || mem >= 6;
    const cpuOk = cores >= 8;
    sandGpuOk = gpuOk && ramOk && cpuOk;
    return sandGpuOk;
  }

  sandGpuOk = true;
  return true;
}

/**
 * Whether ProjectWarp should run the WebGL sand shader.
 * Strong Android (Adreno 640+ / Mali-G78+ / Xclipse) gets sand; A51-class
 * stays on clean 2D posters.
 */
export function canUseSandWebGL(tier: MotionTier = getMotionTier()): boolean {
  if (tier === "low") return false;
  return sandGpuCapable();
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
