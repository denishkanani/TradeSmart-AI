export interface CinematicBullVisualProps {
  compact?: boolean;
}

/**
 * High-craft geometric emerald bull visual with atmospheric lighting,
 * compositor-only subtle CSS motion, and automatic reduced-motion static fallback.
 */
export function CinematicBullVisual({ compact = false }: CinematicBullVisualProps) {
  return (
    <div
      className={[
        'relative flex h-full flex-col justify-between overflow-hidden rounded-xl border border-[var(--ts-border-emerald)] bg-[#060B11]',
        compact ? 'min-h-[210px]' : 'min-h-[260px] lg:min-h-[300px]',
      ].join(' ')}
    >
      {/* Atmospheric Emerald Radial Studio Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_46%,rgba(16,185,129,0.24),rgba(6,11,17,0.94)_64%)]"
      />
      <div
        aria-hidden="true"
        className="ts-bull-ambient pointer-events-none absolute -right-12 top-1/2 h-64 w-64 -translate-y-1/2 rounded-full bg-emerald-500/15 blur-3xl"
      />

      {/* Precision Candlestick Grid Backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 320"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id="bull-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="600" height="320" fill="url(#bull-grid)" />
        <g stroke="#10B981" strokeWidth="1.5" opacity="0.5">
          <line x1="65" y1="220" x2="65" y2="272" />
          <rect x="59" y="232" width="12" height="24" fill="#10B981" fillOpacity="0.35" />
          <line x1="105" y1="190" x2="105" y2="246" />
          <rect x="99" y="202" width="12" height="28" fill="#10B981" fillOpacity="0.45" />
          <line x1="145" y1="164" x2="145" y2="214" />
          <rect x="139" y="176" width="12" height="26" fill="#10B981" fillOpacity="0.55" />
          <line x1="495" y1="96" x2="495" y2="164" />
          <rect x="489" y="110" width="12" height="36" fill="#00E676" fillOpacity="0.5" />
          <line x1="535" y1="70" x2="535" y2="132" />
          <rect x="529" y="84" width="12" height="34" fill="#00E676" fillOpacity="0.65" />
        </g>
      </svg>

      {/* Geometric Wireframe Charging Bull SVG */}
      <div
        aria-hidden="true"
        className="ts-bull-float relative z-10 flex flex-1 items-center justify-center p-5"
      >
        <svg
          viewBox="0 0 380 220"
          className="h-44 w-full max-w-[350px] sm:h-52 drop-shadow-[0_0_24px_rgba(16,185,129,0.36)]"
          fill="none"
        >
          <defs>
            <linearGradient id="bull-emerald-stroke" x1="20" y1="20" x2="360" y2="200" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#34D399" />
              <stop offset="55%" stopColor="#00E676" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
            <linearGradient id="bull-fill" x1="60" y1="30" x2="300" y2="195" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#06090F" stopOpacity="0.72" />
            </linearGradient>
          </defs>

          {/* Angular Charging Bull Silhouette: raised muscular shoulder hump, lowered head, sweeping horns */}
          <path
            d="M42 132 L68 92 L118 76 L176 58 L234 52 L268 74 L296 76 L312 104 L292 126 L268 124 L256 146 L274 196 L250 196 L232 152 L198 152 L170 196 L146 196 L158 148 L112 150 L92 196 L70 196 L84 146 L52 140 L34 166 L26 160 Z"
            fill="url(#bull-fill)"
            stroke="url(#bull-emerald-stroke)"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Sweeping Horns */}
          <path
            d="M270 72 C276 44, 304 24, 336 22 C314 34, 296 52, 286 76"
            stroke="#6EE7B7"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M256 68 C260 46, 276 32, 298 28"
            stroke="#34D399"
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Algorithmic Facet Mesh */}
          <g stroke="#34D399" strokeWidth="1" strokeOpacity="0.58">
            <line x1="118" y1="76" x2="158" y2="148" />
            <line x1="176" y1="58" x2="158" y2="148" />
            <line x1="176" y1="58" x2="232" y2="152" />
            <line x1="234" y1="52" x2="232" y2="152" />
            <line x1="234" y1="52" x2="268" y2="124" />
            <line x1="268" y1="74" x2="268" y2="124" />
            <line x1="68" y1="92" x2="158" y2="148" />
            <line x1="118" y1="76" x2="232" y2="152" />
            <line x1="268" y1="74" x2="312" y2="104" />
          </g>

          {/* Eye Glow Node & Structural Vertices */}
          <circle cx="288" cy="92" r="3.4" fill="#00E676" />
          <g fill="#6EE7B7">
            <circle cx="118" cy="76" r="2.2" />
            <circle cx="176" cy="58" r="2.2" />
            <circle cx="234" cy="52" r="2.2" />
            <circle cx="232" cy="152" r="2.2" />
            <circle cx="158" cy="148" r="2.2" />
          </g>
        </svg>
      </div>

      <div className="relative z-10 flex items-center justify-between border-t border-emerald-500/15 bg-[#060B11]/85 px-4 py-2.5 text-xs">
        <span className="font-medium text-emerald-300">TradeSmart AI Identity</span>
        <span className="text-[var(--ts-text-subtle)]">NSE · BSE Terminal Visual</span>
      </div>
    </div>
  );
}
