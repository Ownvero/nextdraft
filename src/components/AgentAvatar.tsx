"use client";

import React from "react";

export type StudioPersona =
  | "director"
  | "scout"
  | "script"
  | "cutter"
  | "thumbnail"
  | "publisher";

interface AgentAvatarProps {
  persona: StudioPersona;
  size?: number;
  working?: boolean;
  className?: string;
}

const PERSONA_GLOW: Record<StudioPersona, string> = {
  director: "#b794f4",
  scout: "#6cc8ff",
  script: "#f7cf3d",
  cutter: "#f96f5d",
  thumbnail: "#f69ec4",
  publisher: "#63e675",
};

function FaceSvg({ persona, size }: { persona: StudioPersona; size: number }) {
  switch (persona) {
    case "director":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#b794f4" />
          <path d="M11.5 18.5 Q14 21 16.5 18.5" stroke="#160f29" strokeWidth="2.3" strokeLinecap="round" fill="none" />
          <path d="M23.5 18.5 Q26 21 28.5 18.5" stroke="#160f29" strokeWidth="2.3" strokeLinecap="round" fill="none" />
          <path d="M17.5 25 Q20 27 22.5 25" stroke="#160f29" strokeWidth="2.1" strokeLinecap="round" fill="none" />
        </svg>
      );
    case "scout":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#6cc8ff" />
          <circle cx="14.5" cy="18.5" r="2.2" fill="#0b1f2e" />
          <circle cx="25.5" cy="18.5" r="2.2" fill="#0b1f2e" />
          <path d="M16.5 25 Q20 27.5 23.5 25" stroke="#0b1f2e" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      );
    case "script":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#f7cf3d" />
          <line x1="12" y1="20" x2="17" y2="20" stroke="#241c04" strokeWidth="2.6" strokeLinecap="round" />
          <line x1="23" y1="20" x2="28" y2="20" stroke="#241c04" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );
    case "cutter":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#f96f5d" />
          <line x1="11.5" y1="16.5" x2="17" y2="19" stroke="#2a0b07" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="28.5" y1="16.5" x2="23" y2="19" stroke="#2a0b07" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M16.5 25.5 Q20 27.8 23.5 25" stroke="#2a0b07" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      );
    case "thumbnail":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#f69ec4" />
          <circle cx="14.5" cy="19.5" r="2.2" fill="#2c0b1b" />
          <path d="M27.5 17 L23 19.5 L27.5 22" stroke="#2c0b1b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    case "publisher":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0">
          <circle cx="20" cy="20" r="19" fill="#63e675" />
          <path d="M11.5 18.5 Q14 21 16.5 18.5" stroke="#08240c" strokeWidth="2.3" strokeLinecap="round" fill="none" />
          <path d="M23.5 18.5 Q26 21 28.5 18.5" stroke="#08240c" strokeWidth="2.3" strokeLinecap="round" fill="none" />
          <path d="M16.5 25 Q20 27.8 23.5 25" stroke="#08240c" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      );
  }
}

export function AgentAvatar({
  persona,
  size = 32,
  working = false,
  className = "",
}: AgentAvatarProps) {
  if (!working) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center ${className}`}>
        <FaceSvg persona={persona} size={size} />
      </span>
    );
  }

  const ringSize = size + 12;
  const glow = PERSONA_GLOW[persona];

  return (
    <span
      style={{ width: ringSize, height: ringSize }}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {/* Pulsing aura */}
      <span
        style={{ backgroundColor: glow }}
        className="absolute inset-1 animate-ping rounded-full opacity-25"
      />
      {/* Rotating active spinner arc */}
      <svg
        width={ringSize}
        height={ringSize}
        viewBox="0 0 48 48"
        className="animate-agent-orbit absolute inset-0"
      >
        <circle
          cx="24"
          cy="24"
          r="21"
          fill="none"
          stroke={glow}
          strokeOpacity="0.22"
          strokeWidth="2"
        />
        <path
          d="M 24 3 A 21 21 0 0 1 43 16"
          fill="none"
          stroke={glow}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
      <span className="animate-agent-bob relative z-10 inline-flex">
        <FaceSvg persona={persona} size={size} />
      </span>
    </span>
  );
}

export function DirectorOrbitalAvatar({
  persona = "director",
  active = false,
}: {
  persona?: StudioPersona;
  active?: boolean;
}) {
  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
      <svg
        viewBox="0 0 120 120"
        className={`absolute inset-0 h-full w-full ${
          active ? "animate-agent-orbit" : "animate-hud-spin"
        }`}
      >
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1.2"
          strokeDasharray="6 6"
        />
        <path
          d="M 60 12 A 48 48 0 0 1 104 41"
          fill="none"
          stroke="#b794f4"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M 60 108 A 48 48 0 0 1 16 79"
          fill="none"
          stroke="#facc15"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
      <svg
        viewBox="0 0 120 120"
        className="animate-hud-spin-rev absolute inset-0 h-full w-full"
      >
        <circle
          cx="60"
          cy="60"
          r="41"
          fill="none"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="1.2"
          strokeDasharray="24 14 8 14"
        />
      </svg>
      <div
        className={`absolute h-14 w-14 rounded-full bg-purple-400/15 blur-md ${
          active ? "animate-pulse" : ""
        }`}
      />
      <span className={`relative z-10 inline-flex ${active ? "animate-agent-bob" : ""}`}>
        <FaceSvg persona={persona} size={46} />
      </span>
    </div>
  );
}
