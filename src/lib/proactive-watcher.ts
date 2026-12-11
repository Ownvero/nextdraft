import { spawn } from "node:child_process";
import path from "node:path";
import { callLlm } from "./llm";
import { scrubSecretsFromText } from "./redact";
import { addLead, makeId, readBrainFiles, readDb, writeDb } from "./store";
import type { AlertReplyOption, ProactiveAlert } from "./types";
import { childEnv, execTool, pythonInstallHint, resolvePython } from "./platform";



interface RawGmailMessage {
  messageId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  date: string;
  body: string;
}

const DEAL_KEYWORDS = [
  "sponsor",
  "sponsorship",
  "partnership",
  "partner with",
  "brand deal",
  "brand inquiry",
  "collaboration",
  "collab",
  "campaign",
  "paid",
  "pay you",
  "work together",
  "working together",
  "budget",
  "pricing",
  "quote",
  "promote",
  "promotion",
  "business inquiry",
  "business enquiry",
  "opportunity",
  "dedicated video",
  "media kit",
  "rate card",
  "rates",
  "influencer",
  "creator program",
  "ambassador",
  "gifting",
  "pr package",
  "deliverables",
  "brief",
  "book you",
  "hire you",
  "ugc",
  "youtube integration",
  "instagram reel",
  "tiktok campaign",
];

const IGNORE_SENDER_HINTS = [
  "noreply",
  "no-reply",
  "newsletter",
  "notifications@",
  "alerts@",
  "receipts@",
  "billing@",
  "mailer-daemon",
  "digest@",
  "updates@",
];

function looksLikeBrandPartnership(email: RawGmailMessage): boolean {
  const senderLower = email.fromEmail.toLowerCase();
  if (IGNORE_SENDER_HINTS.some((h) => senderLower.includes(h))) return false;
  const text = `${email.subject} ${email.body.slice(0, 1200)}`.toLowerCase();
  let hits = 0;
  for (const kw of DEAL_KEYWORDS) {
    if (text.includes(kw)) hits++;
  }
  return hits >= 1;
}

function runPythonGmail(payload: Record<string, unknown> & { gmailAppPassword: string }): Promise<Record<string, unknown>> {
  const scriptPath = path.join(process.cwd(), "scripts", "gmail_watcher.py");
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const python = resolvePython();
    if (!python) {
      reject(new Error(`Python 3 is needed for the Gmail watcher: ${pythonInstallHint()}.`));
      return;
    }
    const child = spawn(python.command, [...python.args, scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: childEnv({ NODE_ENV: "production", PYTHONIOENCODING: "utf-8" }),
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Gmail connection timed out"));
    }, 25_000);

    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf-8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf-8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout.trim() || "{}") as Record<string, unknown>;
        if (parsed.error) return reject(new Error(String(parsed.error)));
        if (code !== 0) return reject(new Error(stderr.trim() || "Gmail script failed"));
        resolve(parsed);
      } catch {
        reject(new Error(stderr.trim() || stdout.trim() || "Invalid response from Gmail script"));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  }).catch((err: unknown) => {
    const reason = err instanceof Error ? err.message : "Gmail request failed";
    throw new Error(scrubSecretsFromText(reason, undefined, [payload.gmailAppPassword]));
  });
}

/**
 * Desktop notification. Text is passed through environment variables, never
 * spliced into a script, because it comes from untrusted email subjects.
 */
export async function sendDesktopNotification(title: string, body: string) {
  const safeTitle = title.replace(/["\\]/g, "").slice(0, 80);
  const safeBody = body.replace(/["\\]/g, "").replace(/\s+/g, " ").slice(0, 180);
  try {
    if (process.platform === "darwin") {
      await execTool("osascript", [
        "-e",
        `display notification "${safeBody}" with title "${safeTitle}" sound name "Glass"`,
      ]);
    } else if (process.platform === "win32") {
      const script = [
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -AssemblyName System.Drawing",
        "$n = New-Object System.Windows.Forms.NotifyIcon",
        "$n.Icon = [System.Drawing.SystemIcons]::Information",
        "$n.Visible = $true",
        "$n.ShowBalloonTip(8000, $env:ND_TITLE, $env:ND_BODY, 'Info')",
        "Start-Sleep -Seconds 9",
        "$n.Dispose()",
      ].join("; ");
      await execTool("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
        env: childEnv({ ND_TITLE: safeTitle, ND_BODY: safeBody }),
        timeout: 20_000,
      });
    } else {
      await execTool("notify-send", ["--app-name=Nextdraft", "--", safeTitle, safeBody], { timeout: 5_000 });
    }
  } catch {
    // Non-fatal if notifications are unavailable or restricted
  }
}

export async function sendTelegramPing(
  token: string,
  chatId: string,
  text: string
) {
  if (!token || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
      }),
    });
  } catch {
    // Non-fatal
  }
}

function extractJson<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const s = cleaned.indexOf("{");
    const e = cleaned.lastIndexOf("}");
    if (s !== -1 && e > s) {
      try {
        return JSON.parse(cleaned.slice(s, e + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function triagePartnershipEmail(
  email: RawGmailMessage
): Promise<ProactiveAlert> {
  const brain = readBrainFiles()
    .filter((f) => f.name === "sponsorships" || f.name === "voice")
    .map((f) => `## ${f.filename}\n${f.content}`)
    .join("\n\n");

  const dbForProfile = readDb();
  const creatorName = dbForProfile.settings.profile?.creatorName?.trim() || "Creator";
  const studioName = dbForProfile.settings.profile?.studioName?.trim() || "Creator Studio";

  const systemPrompt = [
    `You are ${studioName}'s Proactive Partnerships Agent.`,
    "A brand just emailed the creator. Summarize the opportunity concisely and write 3 distinct, ready-to-send reply options in the creator's natural voice using their sponsorship rates.",
    "Return ONLY valid JSON with this exact schema (no markdown fences):",
    `{"brand":"Brand Name","estimatedDeal":"$1,500 - $2,500","summary":"1-2 crisp sentences explaining what they want and why it's worth replying.","options":[{"id":"opt-1","label":"Send Rates & Media Kit","subject":"Re: ...","body":"Short human email under 90 words"},{"id":"opt-2","label":"Ask for Brief & Budget","subject":"Re: ...","body":"Short human email under 75 words"},{"id":"opt-3","label":"Polite Pass / Counter","subject":"Re: ...","body":"Short human email under 65 words"}]}`,
    brain ? `\n# CREATOR BRAND BRAIN\n${brain}` : "",
  ].join("\n\n");

  const userPrompt = [
    `From: ${email.fromName} <${email.fromEmail}>`,
    `Subject: ${email.subject}`,
    `Body:\n${email.body.slice(0, 1800)}`,
  ].join("\n");

  let brand = email.fromName || email.fromEmail.split("@")[0] || "Brand";
  let estimatedDeal = "$1,500+";
  let summary = `${brand} emailed about "${email.subject}". Want me to follow up with one of these replies?`;
  let options: AlertReplyOption[] = [
    {
      id: "opt-1",
      label: "Ask for Brief & Budget",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: `Hey ${email.fromName.split(" ")[0] || "there"},\n\nAppreciate you reaching out! This sounds like a solid fit for my audience across YouTube, IG Reels, and TikTok.\n\nCould you share the campaign brief, target deliverables, and budget range you're working with so I can put together a tailored concept?\n\nBest,\n${creatorName}`,
    },
    {
      id: "opt-2",
      label: "Send Starting Rates",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: `Hey ${email.fromName.split(" ")[0] || "there"},\n\nThanks for reaching out - I'd love to explore a partnership.\n\nFor reference, my starting packages are $1,500 for a dedicated YouTube integration or $2,000 for a cross-platform short-form bundle (YT Short + IG Reel + TikTok). Happy to send over my media kit if that aligns!\n\nBest,\n${creatorName}`,
    },
    {
      id: "opt-3",
      label: "Polite Pass",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: `Hey ${email.fromName.split(" ")[0] || "there"},\n\nThanks so much for thinking of me! My content calendar is packed for this month, so I'll have to pass on this round, let's stay in touch for future campaigns.\n\nBest,\n${creatorName}`,
    },
  ];

  try {
    const llmRes = await callLlm({
      agent: "outreach",
      systemPrompt,
      userPrompt,
      maxTokens: 1100,
    });
    const parsed = extractJson<{
      brand?: string;
      estimatedDeal?: string;
      summary?: string;
      options?: AlertReplyOption[];
    }>(llmRes.text);
    if (parsed?.brand) brand = parsed.brand;
    if (parsed?.estimatedDeal) estimatedDeal = parsed.estimatedDeal;
    if (parsed?.summary) summary = parsed.summary;
    if (Array.isArray(parsed?.options) && parsed.options.length > 0) {
      options = parsed.options.slice(0, 3).map((o, i) => ({
        id: o.id || `opt-${i + 1}`,
        label: o.label || `Option ${i + 1}`,
        subject:
          o.subject ||
          (email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`),
        body: o.body || "",
      }));
    }
  } catch {
    // Fallback options above keep proactive alert instant and resilient
  }

  // Also stage as a Lead in Outreach
  const lead = addLead({
    brand,
    contactName: email.fromName,
    contactEmail: email.fromEmail,
    category: "Inbound Partnership",
    estimatedDeal,
    pitchAngle: email.subject,
    emailSubject: options[0].subject,
    emailBody: options[0].body,
    status: "draft",
  });

  const alert: ProactiveAlert = {
    id: makeId("alert"),
    kind: "brand_deal",
    title: `Brand Deal: ${brand}`,
    summary,
    fromName: email.fromName,
    fromEmail: email.fromEmail,
    originalSubject: email.subject,
    originalSnippet: email.body.slice(0, 320),
    emailMessageId: email.messageId,
    leadId: lead.id,
    options,
    status: "unread",
    createdAt: new Date().toISOString(),
  };

  const db = readDb();
  db.alerts.unshift(alert);
  if (!db.seenEmailIds.includes(email.messageId)) {
    db.seenEmailIds.push(email.messageId);
  }
  writeDb(db);

  // Fire proactive Mac + Telegram alerts immediately!
  const cfg = db.settings.proactive;
  if (cfg.macNotifications) {
    await sendDesktopNotification(
      `${studioName} - ${alert.title}`,
      `${alert.summary} Open Studio to pick a 1-click reply.`
    );
  }
  if (cfg.telegramBotToken && cfg.telegramChatId) {
    await sendTelegramPing(
      cfg.telegramBotToken,
      cfg.telegramChatId,
      `🔔 *New Brand Partnership: ${brand}*\n\n${summary}\n\nOpen http://localhost:3000 to pick one of 3 drafted replies.`
    );
  }

  return alert;
}

export async function checkProactiveFollowUps(): Promise<ProactiveAlert[]> {
  const db = readDb();
  const creatorName = db.settings.profile?.creatorName?.trim() || "Creator";
  const studioName = db.settings.profile?.studioName?.trim() || "Creator Studio";
  const created: ProactiveAlert[] = [];
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  const now = Date.now();

  for (const lead of db.leads) {
    if (lead.status !== "sent") continue;
    const ageMs = now - new Date(lead.createdAt).getTime();
    if (ageMs < threeDaysMs) continue;

    const alreadyAlerted = db.alerts.some(
      (a) => a.kind === "follow_up" && a.leadId === lead.id
    );
    if (alreadyAlerted) continue;

    const alert: ProactiveAlert = {
      id: makeId("alert"),
      kind: "follow_up",
      title: `Follow up with ${lead.brand}?`,
      summary: `It's been 3+ days since you pitched ${lead.brand} with no reply yet. Want me to send a quick polite bump?`,
      fromName: lead.contactName,
      fromEmail: lead.contactEmail,
      originalSubject: lead.emailSubject,
      leadId: lead.id,
      options: [
        {
          id: "fu-1",
          label: "Send Polite Bump",
          subject: lead.emailSubject.startsWith("Re:")
            ? lead.emailSubject
            : `Re: ${lead.emailSubject}`,
          body: `Hey ${lead.contactName.split(" ")[0] || "there"},\n\nJust floating this back to the top of your inbox in case it got buried! Still filming this episode soon and would love to loop ${lead.brand} in if there's budget this month.\n\nBest,\n${creatorName}`,
        },
        {
          id: "fu-2",
          label: "Offer Quick Short-Form Test",
          subject: lead.emailSubject.startsWith("Re:")
            ? lead.emailSubject
            : `Re: ${lead.emailSubject}`,
          body: `Hey ${lead.contactName.split(" ")[0] || "there"},\n\nQuick follow-up - if a full integration is tight right now, I'm also open to starting with a single IG Reel / YouTube Short test to prove ROI first. Let me know!\n\nBest,\n${creatorName}`,
        },
      ],
      status: "unread",
      createdAt: new Date().toISOString(),
    };
    db.alerts.unshift(alert);
    created.push(alert);
  }

  if (created.length > 0) {
    writeDb(db);
    if (db.settings.proactive.macNotifications) {
      await sendDesktopNotification(
        `${studioName} - ${created[0].title}`,
        created[0].summary
      );
    }
  }
  return created;
}

export async function runProactiveCheckNow(): Promise<{
  checkedEmails: number;
  newAlerts: ProactiveAlert[];
  error?: string;
}> {
  const db = readDb();
  const cfg = db.settings.proactive;
  const newAlerts: ProactiveAlert[] = [];

  // Always check overdue follow-ups even without Gmail IMAP
  const followUps = await checkProactiveFollowUps();
  newAlerts.push(...followUps);

  if (!cfg.gmailAddress || !cfg.gmailAppPassword) {
    const fresh = readDb();
    fresh.settings.proactive.lastCheckedAt = new Date().toISOString();
    fresh.settings.proactive.lastError = undefined;
    writeDb(fresh);
    return { checkedEmails: 0, newAlerts };
  }

  try {
    const res = await runPythonGmail({
      action: "fetch",
      gmailAddress: cfg.gmailAddress,
      gmailAppPassword: cfg.gmailAppPassword,
      daysBack: 7,
    });
    const emails = (res.emails as RawGmailMessage[]) || [];
    const currentDb = readDb();
    const seen = new Set(currentDb.seenEmailIds);
    const knownDealSenders = new Set<string>(
      [
        ...(currentDb.alerts || []).map((a) => a.fromEmail || ""),
        ...(currentDb.leads || []).map((l) => l.contactEmail || ""),
      ]
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );

    for (const em of emails) {
      if (seen.has(em.messageId)) continue;
      const senderLower = (em.fromEmail || "").trim().toLowerCase();
      const isReplyFromActiveDeal =
        Boolean(senderLower) &&
        knownDealSenders.has(senderLower) &&
        !IGNORE_SENDER_HINTS.some((h) => senderLower.includes(h));

      if (isReplyFromActiveDeal || looksLikeBrandPartnership(em)) {
        const alert = await triagePartnershipEmail(em);
        newAlerts.push(alert);
      } else {
        // Mark non-partnership email as seen so we don't rescan it every 5 min
        const d = readDb();
        if (!d.seenEmailIds.includes(em.messageId)) {
          d.seenEmailIds.push(em.messageId);
          writeDb(d);
        }
      }
    }

    const fresh = readDb();
    fresh.settings.proactive.lastCheckedAt = new Date().toISOString();
    fresh.settings.proactive.lastError = undefined;
    writeDb(fresh);
    return { checkedEmails: emails.length, newAlerts };
  } catch (err) {
    const msg = scrubSecretsFromText(err instanceof Error ? err.message : "Gmail check failed", db.settings);
    const fresh = readDb();
    fresh.settings.proactive.lastCheckedAt = new Date().toISOString();
    fresh.settings.proactive.lastError = msg;
    writeDb(fresh);
    return { checkedEmails: 0, newAlerts, error: msg };
  }
}

export async function sendAlertReplyViaGmail(params: {
  alertId: string;
  toEmail: string;
  subject: string;
  body: string;
  inReplyTo?: string;
}): Promise<{ ok: boolean }> {
  const db = readDb();
  const cfg = db.settings.proactive;
  if (!cfg.gmailAddress || !cfg.gmailAppPassword) {
    throw new Error(
      "Add your Gmail address + Google App Password in Plugins first to send emails."
    );
  }

  await runPythonGmail({
    action: "send",
    gmailAddress: cfg.gmailAddress,
    gmailAppPassword: cfg.gmailAppPassword,
    toEmail: params.toEmail,
    subject: params.subject,
    body: params.body,
    inReplyTo: params.inReplyTo,
  });

  const fresh = readDb();
  const aIdx = fresh.alerts.findIndex((a) => a.id === params.alertId);
  if (aIdx !== -1) {
    fresh.alerts[aIdx].status = "replied";
    const leadId = fresh.alerts[aIdx].leadId;
    if (leadId) {
      const lIdx = fresh.leads.findIndex((l) => l.id === leadId);
      if (lIdx !== -1) fresh.leads[lIdx].status = "sent";
    }
    writeDb(fresh);
  }

  return { ok: true };
}

// Keep a single background polling interval inside the local Next.js server
const globalWatcher = globalThis as unknown as {
  __studioWatcherTimer?: NodeJS.Timeout;
  __studioWatcherIntervalMs?: number;
};

export function ensureProactiveWatcherStarted() {
  const db = readDb();
  const cfg = db.settings.proactive;

  if (!cfg.enabled) {
    if (globalWatcher.__studioWatcherTimer) {
      clearInterval(globalWatcher.__studioWatcherTimer);
      globalWatcher.__studioWatcherTimer = undefined;
      globalWatcher.__studioWatcherIntervalMs = undefined;
    }
    return;
  }

  const intervalMs = Math.max(1, cfg.pollIntervalMin || 5) * 60 * 1000;
  if (
    globalWatcher.__studioWatcherTimer &&
    globalWatcher.__studioWatcherIntervalMs === intervalMs
  ) {
    return;
  }

  if (globalWatcher.__studioWatcherTimer) {
    clearInterval(globalWatcher.__studioWatcherTimer);
  }

  globalWatcher.__studioWatcherIntervalMs = intervalMs;
  globalWatcher.__studioWatcherTimer = setInterval(() => {
    runProactiveCheckNow().catch(() => {});
  }, intervalMs);
}
