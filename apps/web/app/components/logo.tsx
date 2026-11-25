/**
 * The FinSmartDoc mark: a page with one highlighted line, the cited passage. Same
 * drawing as app/icon.svg (the favicon); keep the two in step.
 */
export function LogoMark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#1f4f8a" />
      <path
        d="M9.5 6h9.5l5.5 5.5V25a1 1 0 0 1-1 1H9.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"
        fill="#fbfaf7"
      />
      <path d="M19 6v4.5a1 1 0 0 0 1 1h4.5z" fill="#b9c9de" />
      <rect x="11.5" y="13.25" width="8" height="1.6" rx=".8" fill="#9aabc2" />
      <rect x="11" y="16.6" width="10.5" height="2.8" rx=".6" fill="#f2c94c" />
      <rect x="11.5" y="21.15" width="6" height="1.6" rx=".8" fill="#9aabc2" />
    </svg>
  );
}

/** Mark plus name. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark className="h-[1.6em] w-[1.6em] shrink-0" />
      <span className="font-semibold tracking-[-0.01em] text-fg">FinSmartDoc</span>
    </span>
  );
}
