export type MotionTier = "high" | "medium" | "low";

let cached: MotionTier | null = null;
let sandSupport: boolean | null = null;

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

const SAND_VERTEX = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0., 1.);
}`;

const SAND_FRAGMENT_PROBE = `
precision mediump float;
void main() {
  gl_FragColor = vec4(1., 0., 0., 1.);
}`;

/**
 * One-shot WebGL capability probe. Previous code opened a fresh context per
 * ProjectWarp (×4) and never released them — browsers cap ~8 contexts, so
 * only the first tile kept a live GL path / cover upload.
 */
export function canUseSandWebGL(tier: MotionTier = getMotionTier()): boolean {
  if (tier === "low") return false;
  if (sandSupport !== null) return sandSupport;
  if (typeof document === "undefined") {
    sandSupport = true;
    return true;
  }

  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    const gl = probe.getContext("webgl", {
      failIfMajorPerformanceCaveat: false,
      powerPreference: "default",
    });
    if (!gl) {
      sandSupport = false;
      return false;
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, SAND_VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, SAND_FRAGMENT_PROBE);
    let ok = false;
    if (vs && fs) {
      const prog = gl.createProgram();
      if (prog) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        ok = !!gl.getProgramParameter(prog, gl.LINK_STATUS);
        gl.deleteProgram(prog);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    sandSupport = ok;
    return ok;
  } catch {
    sandSupport = false;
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
