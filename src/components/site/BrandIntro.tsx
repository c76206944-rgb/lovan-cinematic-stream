import { useEffect, useState } from "react";

const INTRO_KEY = "lovan-intro-seen";

export function BrandIntro() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(INTRO_KEY) === "1") return;
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch { /* The intro still works when browser storage is unavailable. */ }
    setVisible(true);
    const timeout = window.setTimeout(() => setVisible(false), 10_000);
    return () => window.clearTimeout(timeout);
  }, []);

  if (!visible) return null;

  return (
    <div className="lovan-cinematic-intro" role="dialog" aria-label="LOVAN cinematic introduction">
      <div className="lovan-intro-light lovan-intro-light-one" />
      <div className="lovan-intro-light lovan-intro-light-two" />
      <div className="lovan-intro-smoke" />
      <div className="lovan-intro-film lovan-intro-film-one" />
      <div className="lovan-intro-film lovan-intro-film-two" />
      <div className="lovan-intro-reel" aria-hidden="true">
        <span /><span /><span /><span /><span /><span />
      </div>
      <div className="lovan-intro-logo" aria-hidden="true">
        <svg viewBox="0 0 220 190" className="lovan-intro-symbol">
          <defs>
            <linearGradient id="lovanIntroRed" x1="35" y1="10" x2="190" y2="180" gradientUnits="userSpaceOnUse">
              <stop stopColor="#ff7956" /><stop offset=".48" stopColor="#f10c18" /><stop offset="1" stopColor="#8b0008" />
            </linearGradient>
            <filter id="lovanIntroGlow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <path d="M75 12 L126 17 L126 126 L75 153 Z" fill="url(#lovanIntroRed)" stroke="#ff332b" strokeWidth="2" />
          <path d="M75 12 L62 27 L51 154 L75 153 Z" fill="#a9000a" stroke="#ff332b" strokeWidth="2" />
          <g fill="#080808"><rect x="65" y="31" width="12" height="12" rx="2"/><rect x="62" y="55" width="12" height="12" rx="2"/><rect x="60" y="79" width="12" height="12" rx="2"/><rect x="58" y="103" width="12" height="12" rx="2"/><rect x="56" y="127" width="12" height="12" rx="2"/></g>
          <path d="M70 151 L174 151 L170 181 L66 181 Z" fill="url(#lovanIntroRed)" stroke="#ff332b" strokeWidth="2" />
          <path className="lovan-intro-orbit" d="M16 121 C-1 92 45 63 107 57 C163 51 211 66 205 91 C199 116 132 137 74 135 C47 134 28 130 16 121Z" stroke="#ff3429" strokeWidth="4" filter="url(#lovanIntroGlow)" />
          <circle cx="205" cy="91" r="5" fill="#fff0d0" filter="url(#lovanIntroGlow)" />
        </svg>
      </div>
      <div className="lovan-intro-wordmark" aria-hidden="true"><span>LO</span><b>VAN</b><small>.SITE</small></div>
      <p className="lovan-intro-tagline" aria-hidden="true">WATCH <i>•</i> ENJOY <i>•</i> DREAM</p>
      <div className="lovan-intro-play" aria-hidden="true"><span /></div>
      <div className="lovan-intro-progress" aria-hidden="true"><span /></div>
      <button type="button" className="lovan-intro-skip" onClick={() => setVisible(false)}>Skip intro</button>
    </div>
  );
}
