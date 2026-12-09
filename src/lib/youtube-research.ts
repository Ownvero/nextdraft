import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const EXTENDED_PATH = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

export interface LiveYouTubeResult {
  title: string;
  channel: string;
  views: number | null;
  url: string;
  durationSec: number | null;
  bucket: "newest" | "trending_recent";
}

function extractCleanQuery(prompt: string): string {
  return prompt
    .replace(/@researcher|@research/gi, "")
    .replace(
      /\b(research|find|give me|viral|reel|reels|short|shorts|angles|ideas|about|on|for|me|3|5|10|videos|video|please)\b/gi,
      " "
    )
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);
}

async function runYtSearch(
  spec: string,
  bucket: LiveYouTubeResult["bucket"]
): Promise<LiveYouTubeResult[]> {
  try {
    const { stdout } = await execFileAsync(
      "yt-dlp",
      ["--flat-playlist", "--dump-json", "--no-warnings", spec],
      {
        env: { ...process.env, PATH: EXTENDED_PATH },
        timeout: 15_000,
        maxBuffer: 4 * 1024 * 1024,
      }
    );

    const results: LiveYouTubeResult[] = [];
    for (const line of stdout.trim().split("\n")) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line) as {
          title?: string;
          channel?: string;
          uploader?: string;
          view_count?: number;
          url?: string;
          webpage_url?: string;
          id?: string;
          duration?: number;
        };
        const url =
          j.webpage_url ||
          j.url ||
          (j.id ? `https://www.youtube.com/watch?v=${j.id}` : "");
        if (!j.title || !url) continue;
        results.push({
          title: j.title,
          channel: j.channel || j.uploader || "Unknown",
          views: typeof j.view_count === "number" ? j.view_count : null,
          url,
          durationSec: typeof j.duration === "number" ? j.duration : null,
          bucket,
        });
      } catch {}
    }
    return results;
  } catch {
    return [];
  }
}

export async function fetchFreshYouTubeResearch(
  userPrompt: string
): Promise<string> {
  const query = extractCleanQuery(userPrompt) || userPrompt.slice(0, 60);
  const now = new Date();
  const monthYear = now.toLocaleString("en-US", {
    month: "short",
    year: "numeric",
  });

  // Run newest uploads + recent month/year search in parallel (~2-3s total)
  const [newest, recentTop] = await Promise.all([
    runYtSearch(`ytsearchdate6:${query}`, "newest"),
    runYtSearch(`ytsearch6:${query} ${monthYear}`, "trending_recent"),
  ]);

  const seen = new Set<string>();
  const combined: LiveYouTubeResult[] = [];
  for (const item of [...recentTop, ...newest]) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    combined.push(item);
  }

  if (combined.length === 0) return "";

  const formatLine = (v: LiveYouTubeResult) => {
    const views =
      v.views !== null ? `${v.views.toLocaleString()} views` : "views n/a";
    const tag = v.bucket === "newest" ? "NEWEST UPLOAD" : `RECENT (${monthYear})`;
    return `- [${tag}] "${v.title}" by ${v.channel} (${views}) - ${v.url}`;
  };

  return (
    `\n\n---\n# LIVE YOUTUBE DATA FETCHED TODAY (${now.toISOString().slice(0, 10)})\n` +
    `Query used: "${query}"\n` +
    combined.slice(0, 10).map(formatLine).join("\n")
  );
}
