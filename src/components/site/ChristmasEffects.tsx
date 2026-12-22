import { useEffect, useState, type CSSProperties } from "react";

/** Decorative only: never mounted on a player, Studio, or sign-in page. */
export function ChristmasEffects() {
  const [snowing, setSnowing] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setSnowing(!preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  return (
    <div className="lovan-christmas-effects" data-snowing={snowing}>
      <div className="lovan-fairy-lights" aria-hidden="true">
        {Array.from({ length: 20 }, (_, i) => <i key={i} />)}
      </div>
      <div className="lovan-snowfall" aria-hidden="true" data-testid="christmas-snow">
        {Array.from({ length: 52 }, (_, i) => (
          <span key={i} style={{
            "--snow-left": `${(i * 37 + 3) % 100}%`,
            "--snow-size": `${2 + (i % 5)}px`,
            "--snow-duration": `${12 + (i % 9) * 2}s`,
            "--snow-delay": `${-((i * 7) % 30)}s`,
            "--snow-drift": `${(i % 2 ? -1 : 1) * (24 + (i % 7) * 14)}px`,
            "--snow-opacity": `${0.3 + (i % 5) * 0.12}`,
          } as CSSProperties} />
        ))}
      </div>
      <button type="button" className="lovan-snow-control" onClick={() => setSnowing((value) => !value)}>
        <span aria-hidden="true">❄</span> {snowing ? "Pause snow" : "Start snow"}
      </button>
    </div>
  );
}
