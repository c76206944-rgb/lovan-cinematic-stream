export function BrandLoader() {
  return (
    <div className="lovan-brand-loader" role="status" aria-live="polite" aria-label="LOVAN is loading">
      <div className="lovan-loader-art" aria-hidden="true">
        <svg className="lovan-loader-mark" viewBox="0 0 220 190" fill="none">
          <defs>
            <linearGradient id="lovanRed" x1="32" y1="12" x2="190" y2="180" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FF6848" />
              <stop offset=".48" stopColor="#F20B16" />
              <stop offset="1" stopColor="#8F0008" />
            </linearGradient>
            <filter id="lovanGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <path d="M75 12 L126 17 L126 126 L75 153 Z" fill="url(#lovanRed)" stroke="#ff332b" strokeWidth="2" />
          <path d="M75 12 L62 27 L51 154 L75 153 Z" fill="#a9000a" stroke="#ff332b" strokeWidth="2" />
          <g fill="#080808">
            <rect x="65" y="31" width="12" height="12" rx="2" transform="rotate(-4 65 31)" />
            <rect x="62" y="55" width="12" height="12" rx="2" transform="rotate(-4 62 55)" />
            <rect x="60" y="79" width="12" height="12" rx="2" transform="rotate(-4 60 79)" />
            <rect x="58" y="103" width="12" height="12" rx="2" transform="rotate(-4 58 103)" />
            <rect x="56" y="127" width="12" height="12" rx="2" transform="rotate(-4 56 127)" />
          </g>
          <path d="M70 151 L174 151 L170 181 L66 181 Z" fill="url(#lovanRed)" stroke="#ff332b" strokeWidth="2" />
          <path d="M16 121 C-1 92 45 63 107 57 C163 51 211 66 205 91 C199 116 132 137 74 135 C47 134 28 130 16 121Z" stroke="#ed111b" strokeWidth="5" filter="url(#lovanGlow)" />
          <path d="M16 121 C-1 92 45 63 107 57 C163 51 211 66 205 91 C199 116 132 137 74 135 C47 134 28 130 16 121Z" stroke="#ff4b31" strokeWidth="2.5" />
          <circle cx="205" cy="91" r="5" fill="#fff1cf" filter="url(#lovanGlow)" />
        </svg>
      </div>
      <div className="lovan-loader-wordmark" aria-hidden="true">
        <span className="lovan-loader-white">LO</span><span className="lovan-loader-red">VAN</span><span className="lovan-loader-site">.SITE</span>
      </div>
      <p className="lovan-loader-tagline">WATCH <i>•</i> ENJOY <i>•</i> DREAM</p>
      <div className="lovan-loader-status">
        <span className="lovan-loader-spinner" aria-hidden="true" />
        <span>Loading your entertainment...</span>
      </div>
    </div>
  );
}
