"use client";

import { useId } from "react";

const DELAYS = [
  [0.24, 1.45],
  [2.7, 0.65],
] as const;

/** Two stacked rack servers from the approved dashboard reference. */
export function ServerRackIllustration({ variant = 0 }: { variant?: number }) {
  const metal = `rack-metal-${useId().replace(/:/g, "")}`;
  const pattern = variant % 2;
  const duration = pattern === 0 ? "3s" : "4s";
  const delays = DELAYS[pattern];

  return (
    <svg aria-hidden="true" viewBox="0 0 128 84" className="server-rack h-auto shrink-0">
      <defs>
        <linearGradient id={metal} x2="0" y2="1">
          <stop stopColor="#e0e3e4" />
          <stop offset="1" stopColor="#c1c6c9" />
        </linearGradient>
      </defs>
      <g strokeLinejoin="round">
        <path d="M4 70H110L126 56V59L111 74H4Z" fill="#e8eae9" />
        {[0, 1].map((unit) => (
          <g key={unit} transform={`translate(0 ${unit ? 0 : 24})`}>
            <path d="M6 24L22 11H124L108 24Z" fill="#eceeed" stroke="#a2a8aa" strokeWidth="1" />
            <path d="M108 24L124 11V32L108 45Z" fill="#9ea5aa" stroke="#757d83" />
            <path d="M109 44L123 32" stroke="#4c5358" strokeWidth="2" />
            <path d="M8 45h99" stroke="#444a4d" strokeWidth="3" />
            <rect x="5" y="24" width="104" height="21" rx="1" fill={`url(#${metal})`} stroke="#81898c" />
            <path d="M9 25H105" stroke="white" />
            {[2, 102].map((x) => (
              <g key={x} transform={`translate(${x} 24)`}>
                <rect width="9" height="21" rx=".8" fill="#9ca3a6" stroke="#737b7f" />
                <circle cx="4.5" cy="5" r="1.6" fill="#545c60" />
                <circle cx="4.5" cy="16" r="1.6" fill="#545c60" />
              </g>
            ))}
            {[16, 46].map((x) => (
              <g key={x} transform={`translate(${x} 29)`}>
                <rect width="26" height="11" fill="#31383c" />
                <rect x="1" y="1" width="24" height="9" fill="#545d62" />
                <path d="M1 1.5H25" stroke="#869094" strokeWidth=".9" />
                <path d="M4 5.8H16" stroke="#2c3337" strokeWidth="2" strokeLinecap="butt" />
                <rect x="20" y="5" width="3" height="1.5" fill="#a3adb0" />
              </g>
            ))}
            <path d="M78 31h6m-6 3h6m-6 3h6" stroke="#858d90" strokeWidth="1.4" />
            <circle cx="90" cy="35" r="2.4" fill="#4a6958" />
            <g
              className="server-led"
              style={{ animationDuration: duration, animationDelay: `-${delays[unit]}s` }}
            >
              <circle cx="90" cy="35" r="2.15" fill="#21ff75" />
              <circle cx="90" cy="35" r="1.05" fill="#c4ffce" />
            </g>
            <circle cx="97" cy="35" r="1.55" fill="#768083" />
          </g>
        ))}
      </g>
    </svg>
  );
}
