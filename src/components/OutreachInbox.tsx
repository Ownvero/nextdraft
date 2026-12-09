"use client";

import React, { useState } from "react";
import { Mail, RefreshCw, Send, Trash2 } from "lucide-react";
import { Badge, Button } from "@astryxdesign/core";
import { AgentAvatar } from "./AgentAvatar";
import type { AlertReplyOption, ProactiveAlert } from "@/lib/types";

interface OutreachInboxProps {
  alerts: ProactiveAlert[];
  gmailConfigured: boolean;
  checkingInbox: boolean;
  onCheckGmail: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

function formatAlertDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const isToday = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return isToday
    ? `Today ${time}`
    : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

export default function OutreachInbox({
  alerts,
  gmailConfigured,
  checkingInbox,
  onCheckGmail,
  onRefresh,
  onToast,
}: OutreachInboxProps) {
  const [openAlertId, setOpenAlertId] = useState<string | null>(null);
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null);
  const [subjectDraft, setSubjectDraft] = useState("");
  const [bodyDraft, setBodyDraft] = useState("");
  const [sendingId, setSendingId] = useState<string | null>(null);

  const openReply = (alert: ProactiveAlert, opt?: AlertReplyOption) => {
    setOpenAlertId(alert.id);
    if (opt) {
      setSelectedOptId(opt.id);
      setSubjectDraft(opt.subject);
      setBodyDraft(opt.body);
    } else {
      setSelectedOptId("custom");
      const baseSubj = alert.originalSubject || alert.title;
      setSubjectDraft(
        baseSubj.startsWith("Re:") ? baseSubj : `Re: ${baseSubj}`
      );
      setBodyDraft("");
    }
  };

  const handleSendViaGmail = async (alert: ProactiveAlert) => {
    if (!alert.fromEmail || !bodyDraft.trim() || sendingId) return;
    setSendingId(alert.id);
    try {
      const res = await fetch("/api/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reply",
          alertId: alert.id,
          toEmail: alert.fromEmail,
          subject: subjectDraft,
          body: bodyDraft,
          inReplyTo: alert.emailMessageId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Send failed");
      await onRefresh();
      setOpenAlertId(null);
      onToast(`Reply sent to ${alert.fromName || alert.fromEmail}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not send email");
    } finally {
      setSendingId(null);
    }
  };

  const handleMarkMailto = async (alertId: string) => {
    await fetch("/api/proactive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark-replied", alertId }),
    });
    await onRefresh();
    setOpenAlertId(null);
    onToast("Opened in Mail & marked replied");
  };

  const handleDeleteAlert = async (alertId: string) => {
    await fetch("/api/proactive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", alertId }),
    });
    if (openAlertId === alertId) setOpenAlertId(null);
    await onRefresh();
    onToast("Removed from inbox");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-primary">
            Incoming Brand Emails
          </h2>
          {alerts.length > 0 && (
            <Badge label={String(alerts.length)} variant="neutral" />
          )}
        </div>
        <Button
          label={checkingInbox ? "Checking..." : "Check Gmail Now"}
          variant="secondary"
          size="sm"
          icon={
            <RefreshCw
              className={`h-3.5 w-3.5 ${checkingInbox ? "animate-spin" : ""}`}
            />
          }
          onClick={onCheckGmail}
          isDisabled={checkingInbox}
        />
      </div>

      {alerts.length === 0 ? (
        <div className="hud-panel rounded-2xl p-6 text-center text-xs text-secondary">
          No brand emails captured yet.
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const isOpen = openAlertId === alert.id;
            const statusVariant =
              alert.status === "unread"
                ? "pink"
                : alert.status === "replied"
                ? "success"
                : "neutral";
            const statusLabel =
              alert.status === "unread"
                ? "New"
                : alert.status === "replied"
                ? "Replied"
                : "Dismissed";

            return (
              <div key={alert.id} className="hud-panel rounded-2xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <AgentAvatar persona="thumbnail" size={28} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-primary">
                          {alert.title}
                        </h3>
                        <Badge label={statusLabel} variant={statusVariant} />
                      </div>
                      <div className="mt-0.5 text-xs text-secondary">
                        {alert.fromName && (
                          <span className="text-primary">{alert.fromName}</span>
                        )}
                        {alert.fromEmail ? ` (${alert.fromEmail})` : ""}
                        {alert.createdAt ? ` · ${formatAlertDate(alert.createdAt)}` : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAlert(alert.id)}
                    title="Delete"
                    className="rounded-lg p-1.5 text-secondary hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-primary">
                  {alert.summary}
                </p>

                {alert.originalSnippet && (
                  <div className="mt-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-secondary">
                    &ldquo;{alert.originalSnippet}&rdquo;
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {alert.options.map((opt) => {
                    const active = isOpen && selectedOptId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => openReply(alert, opt)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          active
                            ? "border-[var(--color-border-emphasized)] bg-[var(--color-overlay-hover)] text-primary"
                            : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-primary hover:border-[var(--color-border-emphasized)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => openReply(alert)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      isOpen && selectedOptId === "custom"
                        ? "border-[var(--color-border-emphasized)] bg-[var(--color-overlay-hover)] text-primary"
                        : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:border-[var(--color-border-emphasized)] hover:text-primary"
                    }`}
                  >
                    Custom Reply
                  </button>
                </div>

                {isOpen && (
                  <div className="mt-3 space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3">
                    <input
                      value={subjectDraft}
                      onChange={(e) => setSubjectDraft(e.target.value)}
                      placeholder="Subject"
                      className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2.5 py-1.5 text-xs font-medium text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                    <textarea
                      rows={5}
                      value={bodyDraft}
                      onChange={(e) => setBodyDraft(e.target.value)}
                      placeholder="Write your reply..."
                      className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] p-2.5 text-xs leading-relaxed text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setOpenAlertId(null)}
                        className="text-xs text-secondary hover:text-primary"
                      >
                        Cancel
                      </button>
                      <div className="flex flex-wrap items-center gap-2">
                        {alert.fromEmail && (
                          <a
                            href={`mailto:${encodeURIComponent(
                              alert.fromEmail
                            )}?subject=${encodeURIComponent(
                              subjectDraft
                            )}&body=${encodeURIComponent(bodyDraft)}`}
                            onClick={() => handleMarkMailto(alert.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs font-medium text-primary hover:border-[var(--color-border-emphasized)]"
                          >
                            <Mail className="h-3.5 w-3.5" /> Open in Mail
                          </a>
                        )}
                        {gmailConfigured && alert.fromEmail && (
                          <button
                            type="button"
                            onClick={() => handleSendViaGmail(alert)}
                            disabled={sendingId === alert.id || !bodyDraft.trim()}
                            className="hud-cta inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                          >
                            {sendingId === alert.id ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            Send via Gmail
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
