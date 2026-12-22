import { useEffect, useId, useState, type CSSProperties } from "react";

/** Decorative only: never mounted on a player, Studio, or sign-in page. */
export function ChristmasEffects() {
  const lightId = useId().replace(/:/g, "");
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
        <svg viewBox="0 0 1200 100" preserveAspectRatio="none" focusable="false">
          <defs>
            {['red', 'green', 'white'].map((color) => (
              <radialGradient id={`${lightId}-${color}`} key={color} cx="35%" cy="25%" r="75%">
                <stop offset="0%" stopColor="var(--holiday-snow)" />
                <stop offset="35%" stopColor={`var(--bulb-${color})`} />
                <stop offset="100%" stopColor={`var(--bulb-${color}-dark)`} />
              </radialGradient>
            ))}
          </defs>
          <path className="lovan-light-wire" d="M-10 9 Q300 103 600 45 Q900 104 1210 9" />
          <path className="lovan-light-wire-twist" d="M-10 13 Q300 98 600 49 Q900 99 1210 13" />
          {Array.from({ length: 24 }, (_, i) => {
            const x = 18 + i * 50;
            const y = x < 600 ? 9 + 94 * (x / 600) * (1 - x / 600) + 36 * (x / 600) ** 2 : 45 + 118 * ((x - 600) / 600) * (1 - (x - 600) / 600) - 36 * ((x - 600) / 600) ** 2;
            const color = ['red', 'white', 'green'][i % 3] ?? 'red';
            return <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? -18 : 15})`}>
              <path className="lovan-bulb-socket" d="M-5 -2H5V9H-5Z" />
              <path className={`lovan-bulb lovan-bulb-${color}`} fill={`url(#${lightId}-${color})`} d="M-5 9C-10 16-9 28 0 34C9 28 10 16 5 9Z" />
              <path className="lovan-bulb-shine" d="M-3 12Q-6 19-3 23" />
            </g>;
          })}
        </svg>
      </div>
      <div className="lovan-snowfall" aria-hidden="true" data-testid="christmas-snow">
        {Array.from({ length: 52 }, (_, i) => (
          <span key={i} style={{
            "--snow-left": `${(i * 37 + 3) % 100}%`,
            "--snow-size": `${12 + (i % 6) * 4}px`,
            "--snow-duration": `${12 + (i % 9) * 2}s`,
            "--snow-delay": `${-((i * 7) % 30)}s`,
            "--snow-drift": `${(i % 2 ? -1 : 1) * (24 + (i % 7) * 14)}px`,
            "--snow-opacity": `${0.3 + (i % 5) * 0.12}`,
            "--snow-turn": `${i % 2 ? -180 : 180}deg`,
          } as CSSProperties}>
            <svg viewBox="-50 -50 100 100" focusable="false">
              {Array.from({ length: 6 }, (_, arm) => (
                <g key={arm} transform={`rotate(${arm * 60})`}>
                  <path d="M0 0V-46 M0-12L-12-24 M0-12L12-24 M0-23L-14-37 M0-23L14-37 M0-34L-8-42 M0-34L8-42 M-6-18L-6-25 M6-18L6-25 M-8-31L-8-38 M8-31L8-38" />
                </g>
              ))}
              <path d="M0-7L6-3.5V3.5L0 7L-6 3.5V-3.5Z" />
            </svg>
          </span>
        ))}
      </div>
      <button type="button" className="lovan-snow-control" onClick={() => setSnowing((value) => !value)}>
        <span aria-hidden="true">❄</span> {snowing ? "Pause snow" : "Start snow"}
      </button>
    </div>
  );
}
