import { useEffect, useState } from "react";
import { logoParts } from "../data/logo";
import { warmHome } from "../lib/warmHome";
import styles from "./Preloader.module.css";

const mark = logoParts[0];
const markMask = `image-set(url("${mark.src}") 1x, url("${mark.src2x}") 2x)`;

type Props = {
  onDone: () => void;
};

export function Preloader({ onDone }: Props) {
  const [progress, setProgress] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let frame = 0;
    let display = 0;
    let target = 8;
    let finished = false;
    const start = performance.now();
    // Fake floor so the bar never sits at 0 while the first request is in flight.
    const minDuration = 900;

    const tick = (now: number) => {
      const elapsed = now - start;
      // Ease display toward target; keep a little motion even between bumps.
      display += (target - display) * 0.12;
      if (Math.abs(target - display) < 0.2) display = target;
      setProgress(Math.round(display));

      if (finished && display >= 99.5 && elapsed >= minDuration) {
        setProgress(100);
        setLeaving(true);
        window.setTimeout(onDone, 480);
        return;
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    void warmHome((p) => {
      const ratio = p.total > 0 ? p.done / p.total : 1;
      target = Math.max(target, Math.round(ratio * 100));
      if (p.done >= p.total) {
        target = 100;
        finished = true;
      }
    }).finally(() => {
      target = 100;
      finished = true;
    });

    // Safety: never park on the gate forever.
    const safety = window.setTimeout(() => {
      target = 100;
      finished = true;
    }, 4500);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(safety);
    };
  }, [onDone]);

  const pct = String(progress).padStart(3, "0");

  return (
    <div className={`${styles.root} ${leaving ? styles.leaving : ""}`} aria-busy="true" aria-live="polite">
      <div className={styles.sheet} />
      <div className={styles.panel}>
        <div
          className={styles.mark}
          aria-hidden="true"
          style={{ aspectRatio: `${mark.width} / ${mark.height}` }}
        >
          <span
            className={styles.markGhost}
            style={{ WebkitMaskImage: markMask, maskImage: markMask }}
          />
          <span
            className={styles.markFill}
            style={{
              clipPath: `inset(0 ${100 - progress}% 0 0)`,
              WebkitMaskImage: markMask,
              maskImage: markMask,
            }}
          />
        </div>
        <div className={styles.labels}>
          <span>LOAD</span>
        </div>
        <p className={styles.count}>
          <span>{pct}</span>
          <span className={styles.pct}>%</span>
        </p>
        <div className={styles.bar} style={{ transform: `scaleX(${progress / 100})` }} />
      </div>
    </div>
  );
}
