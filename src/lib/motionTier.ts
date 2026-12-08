export type MotionTier = "high" | "medium" | "low";

let cached: MotionTier | null = null;

export function isAndroid() {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
}

/**
 * Full “iPhone-class” fidelity everywhere.
 * Only `prefers-reduced-motion` drops to low — no mid-range demotion.
 */
export function getMotionTier(): MotionTier {
  if (cached) return cached;
  if (typeof window === "undefined") return "high";

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cached = "low";
    return cached;
  }

  cached = "high";
  return cached;
}

/**
 * Portfolio sand WebGL — same path as iPhone whenever motion is allowed.
 * (Static posters only for reduced-motion / no WebGL.)
 */
export function canUseSandWebGL(tier: MotionTier = getMotionTier()): boolean {
  if (tier === "low") return false;
  if (typeof document === "undefined") return true;
  try {
    const probe = document.createElement("canvas");
    return !!probe.getContext("webgl");
  } catch {
    return false;
  }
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
