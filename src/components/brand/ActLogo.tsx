interface ActLogoProps {
  size?: number;
  className?: string;
}

/**
 * Clean geometric ACT Vault shield emblem with connected network nodes.
 */
export function ActLogo({ size = 32, className = "" }: ActLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="ACT Vault Logo"
    >
      <defs>
        <linearGradient id="actVaultShieldGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="url(#actVaultShieldGrad)"
        stroke="#7dd3fc"
        strokeWidth="2"
        strokeOpacity="0.8"
      />
      <path
        d="M32 11 L49 18.5 L46.5 37 L32 52 L17.5 37 L15 18.5 Z"
        fill="rgba(255,255,255,0.16)"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <g stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round">
        <line x1="32" y1="24" x2="24.5" y2="36" />
        <line x1="32" y1="24" x2="39.5" y2="36" />
        <line x1="24.5" y1="36" x2="39.5" y2="36" />
      </g>
      <circle cx="32" cy="24" r="3.4" fill="#ffffff" />
      <circle cx="24.5" cy="36" r="3.4" fill="#ffffff" />
      <circle cx="39.5" cy="36" r="3.4" fill="#ffffff" />
    </svg>
  );
}
