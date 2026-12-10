"use client";

import React, { useState } from "react";
import { ArrowRight, Mail, Plus, RefreshCw } from "lucide-react";
import { Badge, Button, Card } from "@astryxdesign/core";
import { AgentAvatar, type StudioPersona } from "./AgentAvatar";

export interface JarvisAgentNode {
  id: StudioPersona;
  name: string;
  role: string;
  modelLabel: string;
  statusText: string;
  detailText: string;
  accentHex: string;
  badge?: string;
  active: boolean;
  alerting?: boolean;
  ctaLabel: string;
  onAction: () => void;
}

interface JarvisCommandCoreProps {
  initials?: string;
  greeting: string;
  dateLabel: string;
  totalAudience: number;
  activeHeadline: string;
  agents: JarvisAgentNode[];
  directorActive: boolean;
  checkingInbox: boolean;
  refreshing: boolean;
  onCheckGmail: () => void;
  onRefreshStats: () => void;
  onCreateProject: () => void;
  onOpenDirector: () => void;
}

const NODE_POSITIONS: Record<
  Exclude<StudioPersona, "director">,
  { xPct: number; yPct: number; svgX: number; svgY: number; floatDelay: string }
> = {
  scout: { xPct: 16, yPct: 26, svgX: 160, svgY: 96, floatDelay: "0s" },
  cutter: { xPct: 84, yPct: 26, svgX: 840, svgY: 96, floatDelay: "0.7s" },
  script: { xPct: 16, yPct: 75, svgX: 160, svgY: 278, floatDelay: "1.3s" },
  thumbnail: { xPct: 84, yPct: 75, svgX: 840, svgY: 278, floatDelay: "0.4s" },
  publisher: { xPct: 50, yPct: 84, svgX: 500, svgY: 312, floatDelay: "1.0s" },
};

export default function JarvisCommandCore({
  initials = "AL",
  greeting,
  dateLabel,
  totalAudience,
  activeHeadline,
  agents,
  directorActive,
  checkingInbox,
  refreshing,
  onCheckGmail,
  onRefreshStats,
  onCreateProject,
  onOpenDirector,
}: JarvisCommandCoreProps) {
  const [selectedId, setSelectedId] = useState<StudioPersona>("director");

  const specialists = agents.filter(
    (a): a is JarvisAgentNode & { id: Exclude<StudioPersona, "director"> } =>
      a.id !== "director"
  );
  const selectedAgent =
    agents.find((a) => a.id === selectedId) || agents[0] || null;

  return (
    <Card
      elevation="low"
      padding={0}
      className="relative overflow-hidden rounded-2xl"
    >
      {/* CLEAN ASTRYX TOP HEADER */}
      <div
        className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
        style={{
          borderColor: "var(--color-border)",
          backgroundColor: "var(--color-background-surface)",
        }}
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1728] to-[#1BA1A8] text-sm font-black tracking-tight text-[#50D6D6] shadow-sm">
            {initials.slice(0, 3).toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              <span>{dateLabel}</span>
              <span>·</span>
              <Badge label="Studio ready" variant="success" />
            </div>
            <h1 className="mt-0.5 flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight text-primary sm:text-xl">
              <span>{greeting}</span>
              {totalAudience > 0 && (
                <Badge
                  label={`${totalAudience.toLocaleString()} followers`}
                  variant="yellow"
                />
              )}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            label={checkingInbox ? "Checking..." : "Check Brand Deals"}
            variant="secondary"
            size="sm"
            icon={<Mail className="h-3.5 w-3.5" />}
            onClick={onCheckGmail}
            isDisabled={checkingInbox}
          />
          <Button
            label="Sync Live"
            variant="secondary"
            size="sm"
            icon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
            }
            onClick={onRefreshStats}
            isDisabled={refreshing}
          />
          <Button
            label="New Project"
            variant="primary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={onCreateProject}
          />
        </div>
      </div>

      {/* STUDIO CREW CONSTELLATION STAGE (Adapts natively to Astryx Light & Dark!) */}
      <div
        className="hud-grid relative z-10 hidden h-[360px] w-full select-none md:block"
        style={{ backgroundColor: "var(--color-background-body)" }}
      >
        <svg
          viewBox="0 0 1000 370"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <circle
            cx="500"
            cy="140"
            r="138"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.10"
            strokeWidth="1"
            strokeDasharray="4 8"
          />
          <circle
            cx="500"
            cy="140"
            r="235"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.06"
            strokeWidth="1"
          />

          {specialists.map((agent) => {
            const pos = NODE_POSITIONS[agent.id];
            const isHighlighted =
              selectedId === agent.id || agent.active || agent.alerting;
            return (
              <g key={`beam-${agent.id}`}>
                <line
                  x1={500}
                  y1={140}
                  x2={pos.svgX}
                  y2={pos.svgY}
                  stroke={isHighlighted ? agent.accentHex : "currentColor"}
                  strokeOpacity={isHighlighted ? 0.45 : 0.14}
                  strokeWidth={isHighlighted ? 2 : 1.2}
                />
                {isHighlighted && (
                  <line
                    x1={500}
                    y1={140}
                    x2={pos.svgX}
                    y2={pos.svgY}
                    stroke={agent.accentHex}
                    strokeOpacity={0.9}
                    strokeWidth={2.2}
                    strokeDasharray="6 14"
                    strokeLinecap="round"
                    className={
                      agent.active || agent.alerting
                        ? "animate-jarvis-beam-fast"
                        : "animate-jarvis-beam"
                    }
                  />
                )}
                <circle
                  cx={pos.svgX}
                  cy={pos.svgY}
                  r={isHighlighted ? 4.5 : 3}
                  fill={isHighlighted ? agent.accentHex : "currentColor"}
                  fillOpacity={isHighlighted ? 1 : 0.25}
                />
              </g>
            );
          })}
        </svg>

        {/* CENTERPIECE: DIRECTOR */}
        <button
          type="button"
          onMouseEnter={() => setSelectedId("director")}
          onClick={onOpenDirector}
          style={{ left: "50%", top: "37%" }}
          className="group absolute -translate-x-1/2 -translate-y-1/2 focus:outline-none"
        >
          <div className="relative flex h-40 w-40 items-center justify-center">
            <svg
              viewBox="0 0 200 200"
              className="animate-jarvis-sweep pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx="100"
                cy="100"
                r="88"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.14"
                strokeWidth="1.2"
                strokeDasharray="4 6"
              />
              <path
                d="M 100 12 A 88 88 0 0 1 174 56"
                fill="none"
                stroke="#8b5cf6"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M 100 188 A 88 88 0 0 1 26 144"
                fill="none"
                stroke="#eab308"
                strokeWidth="2.6"
                strokeLinecap="round"
                opacity="0.85"
              />
            </svg>

            <div
              className="relative z-10 flex h-24 w-24 items-center justify-center rounded-full border shadow-md transition group-hover:scale-105"
              style={{
                backgroundColor: "var(--color-background-card)",
                borderColor: "var(--color-border-emphasized)",
              }}
            >
              <AgentAvatar
                persona="director"
                size={54}
                working={directorActive}
              />
            </div>

            <div
              className="absolute -bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border px-3 py-0.5 shadow-sm"
              style={{
                backgroundColor: "var(--color-background-card)",
                borderColor: "var(--color-border-emphasized)",
              }}
            >
              <span className="text-[11px] font-semibold text-primary">
                Director
              </span>
              <span className="ml-1.5 text-[10px] text-secondary">
                Head Agent
              </span>
            </div>
          </div>
        </button>

        {/* 5 SPECIALIST AGENT CARDS */}
        {specialists.map((agent) => {
          const pos = NODE_POSITIONS[agent.id];
          const isSelected = selectedId === agent.id;
          return (
            <button
              key={agent.id}
              type="button"
              onMouseEnter={() => setSelectedId(agent.id)}
              onClick={agent.onAction}
              style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
              className="group absolute -translate-x-1/2 -translate-y-1/2 focus:outline-none"
            >
              <div
                style={{
                  animationDelay: pos.floatDelay,
                  backgroundColor: "var(--color-background-card)",
                  borderColor:
                    isSelected || agent.alerting
                      ? agent.accentHex
                      : "var(--color-border)",
                  boxShadow: "var(--shadow-med)",
                }}
                className="animate-jarvis-float flex w-[224px] items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition duration-200 hover:scale-[1.03]"
              >
                <div className="relative shrink-0">
                  <AgentAvatar
                    persona={agent.id}
                    size={36}
                    working={agent.active || Boolean(agent.alerting)}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-semibold text-primary">
                      {agent.name}
                    </span>
                    {agent.badge && (
                      <Badge
                        label={agent.badge}
                        variant={
                          agent.alerting
                            ? "pink"
                            : agent.active
                            ? "info"
                            : "neutral"
                        }
                      />
                    )}
                  </div>
                  <div className="truncate text-[11px] font-medium text-primary opacity-85">
                    {agent.statusText}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-secondary">
                    {agent.modelLabel}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* COMPACT GRID FOR SMALLER WINDOWS */}
      <div
        className="relative z-10 grid grid-cols-2 gap-2.5 p-4 md:hidden"
        style={{ backgroundColor: "var(--color-background-body)" }}
      >
        {agents.map((agent) => (
          <button
            key={agent.id}
            type="button"
            onClick={agent.onAction}
            className="surface-card flex items-center gap-2.5 rounded-xl border p-2.5 text-left shadow-sm"
          >
            <AgentAvatar
              persona={agent.id}
              size={32}
              working={agent.active || Boolean(agent.alerting)}
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-primary">
                {agent.name}
              </div>
              <div className="truncate text-[10px] text-secondary">
                {agent.statusText}
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* BOTTOM CLEAN STATUS FOOTER */}
      <div
        className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3"
        style={{
          borderColor: "var(--color-border)",
          backgroundColor: "var(--color-background-surface)",
        }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-3.5 items-end gap-0.5">
            {[0, 0.2, 0.4, 0.15, 0.35].map((delay, idx) => (
              <span
                key={idx}
                style={{
                  animationDelay: `${delay}s`,
                  backgroundColor: selectedAgent?.accentHex || "#6366f1",
                }}
                className="animate-jarvis-eq h-full w-1 rounded-full opacity-90"
              />
            ))}
          </div>
          <div className="min-w-0 text-xs">
            <span className="font-semibold text-primary">
              {selectedAgent?.name || "Director"}
            </span>
            <span className="mx-1.5 text-secondary">·</span>
            <span className="text-secondary">
              {selectedAgent?.detailText || activeHeadline}
            </span>
          </div>
        </div>

        {selectedAgent && (
          <Button
            label={selectedAgent.ctaLabel}
            variant="secondary"
            size="sm"
            endContent={<ArrowRight className="h-3 w-3" />}
            onClick={selectedAgent.onAction}
          />
        )}
      </div>
    </Card>
  );
}
