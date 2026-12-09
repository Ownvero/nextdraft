"use client";

import React from "react";

interface LogoProps {
  size?: number;
  className?: string;
}

/** Authentic Instagram gradient rounded-square brand icon */
export function InstagramLogo({ size = 20, className = "" }: LogoProps) {
  const id = React.useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="Instagram"
    >
      <defs>
        <radialGradient id={`${id}-ig`} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#fdf497" />
          <stop offset="10%" stopColor="#fdf497" />
          <stop offset="45%" stopColor="#fd5949" />
          <stop offset="65%" stopColor="#d6249f" />
          <stop offset="95%" stopColor="#285aeb" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill={`url(#${id}-ig)`} />
      <rect
        x="4.5"
        y="4.5"
        width="15"
        height="15"
        rx="4.2"
        stroke="#ffffff"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="12" r="3.6" stroke="#ffffff" strokeWidth="1.8" />
      <circle cx="16.4" cy="7.6" r="1.1" fill="#ffffff" />
    </svg>
  );
}

/** Authentic TikTok chromatic offset musical-note brand icon */
export function TikTokLogo({ size = 20, className = "" }: LogoProps) {
  const pathD =
    "M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1Z";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="TikTok"
    >
      <rect width="24" height="24" rx="6" fill="#09090b" />
      <rect
        x="0.5"
        y="0.5"
        width="23"
        height="23"
        rx="5.5"
        stroke="rgba(255,255,255,0.14)"
      />
      <g transform="translate(3.4 3.4) scale(0.72)">
        <path d={pathD} fill="#25F4EE" transform="translate(-0.9 -0.8)" />
        <path d={pathD} fill="#FE2C55" transform="translate(0.9 0.8)" />
        <path d={pathD} fill="#FFFFFF" />
      </g>
    </svg>
  );
}

/** Authentic YouTube red play-button brand icon */
export function YouTubeLogo({ size = 20, className = "" }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="YouTube"
    >
      <rect x="1.5" y="4.5" width="21" height="15" rx="4.2" fill="#FF0000" />
      <path d="M10 8.8L15.8 12L10 15.2V8.8Z" fill="#FFFFFF" />
    </svg>
  );
}

/** Official Google Gmail 2020 multi-color M icon */
export function GmailLogo({ size = 20, className = "" }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="Gmail"
    >
      <rect width="24" height="24" rx="6" fill="#ffffff" />
      <rect
        x="0.5"
        y="0.5"
        width="23"
        height="23"
        rx="5.5"
        stroke="rgba(0,0,0,0.08)"
      />
      <g transform="translate(3.2 5.4) scale(0.2)">
        <path
          d="M6 66h14V32L0 17v43c0 3.315 2.685 6 6 6Z"
          fill="#4285F4"
        />
        <path
          d="M68 66h14c3.315 0 6-2.685 6-6V17L68 32v34Z"
          fill="#34A853"
        />
        <path
          d="M68 6v26l20-15V9c0-7.42-8.47-11.65-14.4-7.2L68 6Z"
          fill="#FBBC04"
        />
        <path
          d="M20 32V6l24 18L68 6v26L44 50 20 32Z"
          fill="#EA4335"
        />
        <path
          d="M0 9v8l20 15V6l-5.6-4.2C8.47-2.65 0 1.58 0 9Z"
          fill="#C5221F"
        />
      </g>
    </svg>
  );
}

/** Official X (Twitter) geometric brand icon */
export function XLogo({ size = 20, className = "" }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="X"
    >
      <rect width="24" height="24" rx="6" fill="#09090b" />
      <rect
        x="0.5"
        y="0.5"
        width="23"
        height="23"
        rx="5.5"
        stroke="rgba(255,255,255,0.14)"
      />
      <path
        d="M16.99 5.5h2.29l-5.01 5.72L20.16 19h-4.61l-3.61-4.72L7.8 19H5.51l5.36-6.12L5.22 5.5h4.73l3.27 4.32 3.77-4.32Zm-.8 12.13h1.27L9.24 6.8H7.88l8.31 10.83Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/** Authentic Telegram paper-plane circle logo */
export function TelegramLogo({ size = 20, className = "" }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="Telegram"
    >
      <circle cx="12" cy="12" r="11" fill="#26A5E4" />
      <path
        d="M17.2 7.4L15.1 16.9c-.15.68-.56.85-1.13.53l-3.13-2.3-1.51 1.45c-.17.17-.31.31-.63.31l.22-3.18 5.8-5.24c.25-.22-.06-.35-.39-.13l-7.17 4.51-3.09-.96c-.67-.21-.68-.67.14-.99l12.08-4.66c.56-.2 1.05.13.91 1.16Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}
