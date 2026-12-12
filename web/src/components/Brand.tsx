import { useId } from 'react';

/**
 * The huddlex X mark: three layered strokes, a blue gradient blade crossed by a
 * mint blade with a coral cut. Colours are fixed brand colours, so the mark
 * reads the same on light, dark and the navy splash screen.
 */
export function BrandMark({ className = 'mark', title }: { className?: string; title?: string }) {
  const id = `hx${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg className={className} viewBox="-4 2 52 45" fill="none" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <path d="M36 4L14 38C12.5 40.2 14 43 16.6 43H23.5L45.5 9C47 6.8 45.5 4 42.9 4H36Z" fill="#00D4A8" />
      <path d="M32 14L44 33C45.3 35.1 43.8 38 41.3 38H34.5L25 23L32 14Z" fill="#FF6B57" />
      <path d="M8 6L30 40C31.5 42.2 30 45 27.4 45H20.5L-1.5 11C-3 8.8 -1.5 6 1.1 6H8Z" fill={`url(#${id})`} />
      <defs>
        <linearGradient id={id} x1="0" y1="6" x2="30" y2="45" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1E6BFF" />
          <stop offset="1" stopColor="#00A3FF" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** The wordmark: "huddle" in navy with a brand-gradient "x" (read aloud as "huddlex"). */
export function Wordmark({ className = 'wordmark' }: { className?: string }) {
  return <span className={className}>huddle<span className="wordmark__x">x</span></span>;
}

/** Mark + "huddlex" wordmark: the one logo used everywhere (app, public pages, emails). */
export function HuddleLogo({ small = false }: { small?: boolean }) {
  return (
    <>
      <BrandMark className={small ? 'mark mark--small' : 'mark'} />
      <Wordmark />
    </>
  );
}
