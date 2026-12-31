import { useEffect, useState } from "react";

const INTRO_KEY = "lovan-intro-seen";

export function BrandIntro() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      if (sessionStorage.getItem(INTRO_KEY) === "1") return;
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch { /* Play normally if storage is unavailable. */ }
    setVisible(true);
    const timeout = window.setTimeout(() => setVisible(false), 10_000);
    return () => window.clearTimeout(timeout);
  }, []);
  if (!visible) return null;
  return (
    <div className="lovan-cinematic-intro" role="dialog" aria-label="LOVAN cinematic introduction">
      <div className="lovan-intro-red-glow" />
      <div className="lovan-intro-beam lovan-intro-beam-a" />
      <div className="lovan-intro-beam lovan-intro-beam-b" />
      <div className="lovan-intro-orbit" aria-hidden="true" />
      <div className="lovan-intro-brand">
        <img className="lovan-intro-emblem" src="/icon-512.png" alt="" />
        <div className="lovan-intro-wordmark"><span>LO</span><b>VAN</b><small>.SITE</small></div>
        <p className="lovan-intro-tagline">WATCH <i>•</i> ENJOY <i>•</i> DREAM</p>
      </div>
      <div className="lovan-intro-final-flare" />
      <div className="lovan-intro-progress" aria-hidden="true"><span /></div>
      <button type="button" className="lovan-intro-skip" onClick={() => setVisible(false)}>Skip intro</button>
    </div>
  );
}
