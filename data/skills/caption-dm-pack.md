# Caption, First Comment & Comment/DM Reply Pack Skill

## Goal
Turn a finished video script into a complete distribution & engagement pack for YouTube Shorts, Instagram Reels, and TikTok.

## Strict Rules
- Match `voice.md`: concise, natural, human.
- Keep hashtags tight (4–6 targeted tags, never 30 spam tags).
- Output ONLY valid JSON matching this exact shape (no markdown code fences, no extra prose):
{
  "publishTitle": "Punchy title under 65 chars",
  "publishCaption": "Engaging 3-5 line caption with clear CTA and 4-6 hashtags",
  "firstComment": "High-engagement pinned first comment that sparks replies",
  "commentReplies": "3 short natural public reply templates for viewers who comment the keyword or ask questions",
  "dmTemplate": "Short friendly DM message delivering the link/resource when someone comments the keyword"
}
