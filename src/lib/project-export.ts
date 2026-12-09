import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SpeechSegment, VideoMeta } from "./types";
import { EXPORTS_DIR, ensureMediaDirs, probeVideo } from "./video-engine";

export type ProjectExportFormat = "premiere" | "davinci" | "bangon";

export interface ExportClipInfo {
  filePath: string;
  name: string;
  meta: VideoMeta;
}

export interface ProjectExportResult {
  format: ProjectExportFormat;
  filePath: string;
  filename: string;
  downloadUrl: string;
  clipCount: number;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
}

const SUPPORTED_MEDIA_EXTS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".mkv",
  ".webm",
  ".mp3",
  ".wav",
  ".m4a",
]);

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "studio-project"
  );
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function toPosixFileUrl(filePath: string, withLocalhost: boolean): string {
  const normalized = path.resolve(filePath).replace(/\\/g, "/");
  const encoded = normalized
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return withLocalhost
    ? `file://localhost${encoded.startsWith("/") ? "" : "/"}${encoded}`
    : `file://${encoded.startsWith("/") ? "" : "/"}${encoded}`;
}

interface FrameRateSpec {
  fpsNum: number;
  fpsDen: number;
  timebase: number;
  ntsc: boolean;
  frameDurNum: number;
  frameDurDen: number;
  nominalFps: number;
}

function resolveFrameRateSpec(fpsRaw: number): FrameRateSpec {
  const fps = Number.isFinite(fpsRaw) && fpsRaw > 0 ? fpsRaw : 30;
  if (Math.abs(fps - 23.976) < 0.08) {
    return {
      fpsNum: 24000,
      fpsDen: 1001,
      timebase: 24,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 24000,
      nominalFps: 24000 / 1001,
    };
  }
  if (Math.abs(fps - 29.97) < 0.08) {
    return {
      fpsNum: 30000,
      fpsDen: 1001,
      timebase: 30,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 30000,
      nominalFps: 30000 / 1001,
    };
  }
  if (Math.abs(fps - 59.94) < 0.12) {
    return {
      fpsNum: 60000,
      fpsDen: 1001,
      timebase: 60,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 60000,
      nominalFps: 60000 / 1001,
    };
  }
  const rounded = Math.max(1, Math.min(120, Math.round(fps)));
  return {
    fpsNum: rounded,
    fpsDen: 1,
    timebase: rounded,
    ntsc: false,
    frameDurNum: 1,
    frameDurDen: rounded,
    nominalFps: rounded,
  };
}

function framesToFcpxmlTime(frames: number, spec: FrameRateSpec): string {
  const f = Math.max(0, Math.round(frames));
  if (f === 0) return "0s";
  const num = f * spec.frameDurNum;
  const den = spec.frameDurDen;
  const d = gcd(num, den);
  return `${num / d}/${den / d}s`;
}

function secondsToMltClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const totalMs = Math.round(clamped * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function framesToMltTimecode(frames: number, timebase: number): string {
  const total = Math.max(0, Math.round(frames));
  const tb = Math.max(1, timebase);
  const f = total % tb;
  const totalSec = Math.floor(total / tb);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(
    s
  ).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
}

export function isBangOnProInstalled(): boolean {
  if (process.platform !== "darwin") return false;
  const candidates = [
    "/Applications/Bang On Pro.app",
    path.join(os.homedir(), "Applications", "Bang On Pro.app"),
  ];
  return candidates.some((p) => fs.existsSync(p));
}

function expandMediaPaths(rawPaths: string[], excludeResolved: string): string[] {
  const seen = new Set<string>([excludeResolved]);
  const results: string[] = [];

  for (const raw of rawPaths) {
    if (!raw || !fs.existsSync(raw)) continue;
    const resolved = path.resolve(raw);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      try {
        const entries = fs.readdirSync(resolved, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith(".") || !entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!SUPPORTED_MEDIA_EXTS.has(ext)) continue;
          const full = path.resolve(resolved, entry.name);
          if (seen.has(full)) continue;
          seen.add(full);
          results.push(full);
          if (results.length >= 20) return results;
        }
      } catch {}
    } else if (stat.isFile()) {
      const ext = path.extname(resolved).toLowerCase();
      if (!SUPPORTED_MEDIA_EXTS.has(ext)) continue;
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      results.push(resolved);
      if (results.length >= 20) return results;
    }
  }

  return results;
}

function buildPremiereXml(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
}): string {
  const { title, primary, extraClips, segments } = params;
  const spec = resolveFrameRateSpec(primary.meta.fps);
  const ntscTag = spec.ntsc ? "TRUE" : "FALSE";
  const totalSourceFrames = Math.max(
    1,
    Math.round(primary.meta.duration * spec.nominalFps)
  );
  const primaryUrl = toPosixFileUrl(primary.filePath, true);
  const safeTitle = escapeXml(title || "Studio Rough Cut");
  const primaryName = escapeXml(primary.name);

  let timelineCursor = 0;
  const videoClipItems: string[] = [];
  const audioClipItems: string[] = [];

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  activeSegments.forEach((seg, i) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames,
      Math.max(inFrame + 1, Math.round(seg.end * spec.nominalFps))
    );
    const segFrames = Math.max(1, outFrame - inFrame);
    const startFrame = timelineCursor;
    const endFrame = timelineCursor + segFrames;
    timelineCursor = endFrame;

    const fileBlock =
      i === 0
        ? `
          <file id="file-1">
            <name>${primaryName}</name>
            <pathurl>${escapeXml(primaryUrl)}</pathurl>
            <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
            <duration>${totalSourceFrames}</duration>
            <media>
              <video>
                <samplecharacteristics>
                  <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                  <width>${primary.meta.width}</width>
                  <height>${primary.meta.height}</height>
                  <anamorphic>FALSE</anamorphic>
                  <pixelaspectratio>square</pixelaspectratio>
                  <fielddominance>none</fielddominance>
                </samplecharacteristics>
              </video>
              ${
                primary.meta.hasAudio
                  ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`
                  : ""
              }
            </media>
          </file>`
        : `<file id="file-1"/>`;

    videoClipItems.push(`
        <clipitem id="clipitem-v-${i + 1}">
          <name>${primaryName}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          ${fileBlock}
          <link><linkclipref>clipitem-v-${i + 1}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
          ${
            primary.meta.hasAudio
              ? `<link><linkclipref>clipitem-a-${i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>`
              : ""
          }
        </clipitem>`);

    if (primary.meta.hasAudio) {
      audioClipItems.push(`
        <clipitem id="clipitem-a-${i + 1}">
          <name>${primaryName}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          <file id="file-1"/>
          <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>
          <link><linkclipref>clipitem-v-${i + 1}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
          <link><linkclipref>clipitem-a-${i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
        </clipitem>`);
    }
  });

  const extraBinItems = extraClips
    .map((clip, idx) => {
      const cSpec = resolveFrameRateSpec(clip.meta.fps);
      const cNtsc = cSpec.ntsc ? "TRUE" : "FALSE";
      const cFrames = Math.max(
        1,
        Math.round(clip.meta.duration * cSpec.nominalFps)
      );
      const cUrl = toPosixFileUrl(clip.filePath, true);
      const cName = escapeXml(clip.name);
      const fileId = `file-extra-${idx + 2}`;
      const hasVideo = clip.meta.width > 0 && clip.meta.height > 0;

      return `
        <clip id="masterclip-${idx + 2}">
          <name>${cName}</name>
          <duration>${cFrames}</duration>
          <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
          <media>
            ${
              hasVideo
                ? `<video>
              <track>
                <clipitem id="bin-v-${idx + 2}">
                  <name>${cName}</name>
                  <duration>${cFrames}</duration>
                  <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                  <in>0</in>
                  <out>${cFrames}</out>
                  <file id="${fileId}">
                    <name>${cName}</name>
                    <pathurl>${escapeXml(cUrl)}</pathurl>
                    <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                    <duration>${cFrames}</duration>
                    <media>
                      <video><samplecharacteristics><width>${clip.meta.width}</width><height>${clip.meta.height}</height></samplecharacteristics></video>
                      ${
                        clip.meta.hasAudio
                          ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`
                          : ""
                      }
                    </media>
                  </file>
                </clipitem>
              </track>
            </video>`
                : ""
            }
            ${
              clip.meta.hasAudio
                ? `<audio>
              <track>
                <clipitem id="bin-a-${idx + 2}">
                  <name>${cName}</name>
                  <duration>${cFrames}</duration>
                  <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                  <in>0</in>
                  <out>${cFrames}</out>
                  ${
                    hasVideo
                      ? `<file id="${fileId}"/>`
                      : `<file id="${fileId}"><name>${cName}</name><pathurl>${escapeXml(
                          cUrl
                        )}</pathurl><rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate><duration>${cFrames}</duration><media><audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media></file>`
                  }
                </clipitem>
              </track>
            </audio>`
                : ""
            }
          </media>
        </clip>`;
    })
    .join("");

  const binSection =
    extraClips.length > 0
      ? `
      <bin id="bin-source-footage">
        <name>Source Footage</name>
        <children>${extraBinItems}
        </children>
      </bin>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <project>
    <name>${safeTitle}</name>
    <children>
      <sequence id="sequence-1">
        <name>${safeTitle}</name>
        <duration>${timelineCursor}</duration>
        <rate>
          <timebase>${spec.timebase}</timebase>
          <ntsc>${ntscTag}</ntsc>
        </rate>
        <timecode>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <string>00:00:00:00</string>
          <frame>0</frame>
          <displayformat>NDF</displayformat>
        </timecode>
        <media>
          <video>
            <format>
              <samplecharacteristics>
                <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                <width>${primary.meta.width}</width>
                <height>${primary.meta.height}</height>
                <anamorphic>FALSE</anamorphic>
                <pixelaspectratio>square</pixelaspectratio>
                <fielddominance>none</fielddominance>
              </samplecharacteristics>
            </format>
            <track>${videoClipItems.join("")}
            </track>
          </video>
          ${
            primary.meta.hasAudio
              ? `<audio>
            <numOutputChannels>2</numOutputChannels>
            <format>
              <samplecharacteristics>
                <depth>16</depth>
                <samplerate>48000</samplerate>
              </samplecharacteristics>
            </format>
            <track>${audioClipItems.join("")}
            </track>
          </audio>`
              : ""
          }
        </media>
      </sequence>${binSection}
    </children>
  </project>
</xmeml>
`;
}

function buildDaVinciFcpxml(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
}): string {
  const { title, primary, extraClips, segments } = params;
  const spec = resolveFrameRateSpec(primary.meta.fps);
  const frameDurationStr = `${spec.frameDurNum}/${spec.frameDurDen}s`;
  const totalSourceFrames = Math.max(
    1,
    Math.round(primary.meta.duration * spec.nominalFps)
  );
  const primaryDurationStr = framesToFcpxmlTime(totalSourceFrames, spec);
  const safeTitle = escapeXml(title || "Studio Rough Cut");
  const primaryUrl = toPosixFileUrl(primary.filePath, false);
  const formatName = `FFVideoFormat${primary.meta.height}p${Math.round(
    spec.nominalFps
  )}`;

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  let timelineCursorFrames = 0;
  const spineClips: string[] = [];

  activeSegments.forEach((seg) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames,
      Math.max(inFrame + 1, Math.round(seg.end * spec.nominalFps))
    );
    const segFrames = Math.max(1, outFrame - inFrame);
    const offsetStr = framesToFcpxmlTime(timelineCursorFrames, spec);
    const startStr = framesToFcpxmlTime(inFrame, spec);
    const durStr = framesToFcpxmlTime(segFrames, spec);
    timelineCursorFrames += segFrames;

    spineClips.push(
      `            <asset-clip ref="r2" offset="${offsetStr}" name="${escapeXml(
        primary.name
      )}" start="${startStr}" duration="${durStr}" format="r1" tcFormat="NDF"/>`
    );
  });

  const seqDurationStr = framesToFcpxmlTime(timelineCursorFrames, spec);

  const extraAssets: string[] = [];
  const extraEventClips: string[] = [];
  extraClips.forEach((clip, idx) => {
    const assetId = `r${idx + 3}`;
    const cSpec = resolveFrameRateSpec(clip.meta.fps);
    const cFrames = Math.max(
      1,
      Math.round(clip.meta.duration * cSpec.nominalFps)
    );
    const cDur = framesToFcpxmlTime(cFrames, cSpec);
    const cUrl = toPosixFileUrl(clip.filePath, false);
    const hasVideo = clip.meta.width > 0 && clip.meta.height > 0;
    const videoAttrs = hasVideo ? ` hasVideo="1" format="r1"` : ` hasVideo="0"`;
    const audioAttrs = clip.meta.hasAudio
      ? ` hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"`
      : ` hasAudio="0"`;

    extraAssets.push(
      `    <asset id="${assetId}" name="${escapeXml(
        clip.name
      )}" start="0s" duration="${cDur}"${videoAttrs}${audioAttrs}>\n      <media-rep kind="original-media" src="${escapeXml(
        cUrl
      )}"/>\n    </asset>`
    );

    extraEventClips.push(
      `      <asset-clip ref="${assetId}" name="${escapeXml(
        clip.name
      )}" start="0s" duration="${cDur}" tcFormat="NDF"/>`
    );
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="${escapeXml(
      formatName
    )}" frameDuration="${frameDurationStr}" width="${primary.meta.width}" height="${
    primary.meta.height
  }" colorSpace="1-1-1 (Rec. 709)"/>
    <asset id="r2" name="${escapeXml(
      primary.name
    )}" start="0s" duration="${primaryDurationStr}" hasVideo="1" format="r1"${
    primary.meta.hasAudio
      ? ` hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"`
      : ` hasAudio="0"`
  }>
      <media-rep kind="original-media" src="${escapeXml(primaryUrl)}"/>
    </asset>${extraAssets.length ? `\n${extraAssets.join("\n")}` : ""}
  </resources>
  <library>
    <event name="${safeTitle}">
      <project name="${safeTitle}">
        <sequence format="r1" duration="${seqDurationStr}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spineClips.join("\n")}
          </spine>
        </sequence>
      </project>${
        extraEventClips.length ? `\n${extraEventClips.join("\n")}` : ""
      }
    </event>
  </library>
</fcpxml>
`;
}

function buildBangOnProKdenlive(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
}): string {
  const { title, primary, extraClips, segments } = params;
  const spec = resolveFrameRateSpec(primary.meta.fps);
  const w = primary.meta.width || 1920;
  const h = primary.meta.height || 1080;
  const aspectDiv = gcd(w, h);
  const darNum = Math.round(w / aspectDiv);
  const darDen = Math.round(h / aspectDiv);

  const totalSourceFrames = Math.max(
    1,
    Math.round(primary.meta.duration * spec.nominalFps)
  );
  const primaryOutSec = Math.max(0.04, (totalSourceFrames - 1) / spec.nominalFps);
  const primaryOutClock = secondsToMltClock(primaryOutSec);

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  const seqUuid = `{${crypto.randomUUID()}}`;
  const docId = String(Date.now());
  const safeTitle = escapeXml(title || "Studio Rough Cut");
  const primaryId = "4";

  // Build timeline entries for V1 (playlist4 / track index 2) and A1 (playlist2 / track index 1)
  let timelineFrames = 0;
  const videoEntries: string[] = [];
  const audioEntries: string[] = [];
  const avGroups: {
    children: { data: string; leaf: string; type: string }[];
    type: string;
  }[] = [];

  activeSegments.forEach((seg) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames - 1,
      Math.max(inFrame, Math.round(seg.end * spec.nominalFps) - 1)
    );
    const segFrames = Math.max(1, outFrame - inFrame + 1);
    const inClock = secondsToMltClock(inFrame / spec.nominalFps);
    const outClock = secondsToMltClock(outFrame / spec.nominalFps);

    videoEntries.push(`  <entry producer="chain_v_0" in="${inClock}" out="${outClock}">
   <property name="kdenlive:id">${primaryId}</property>
  </entry>`);

    if (primary.meta.hasAudio) {
      audioEntries.push(`  <entry producer="chain_a_0" in="${inClock}" out="${outClock}">
   <property name="kdenlive:id">${primaryId}</property>
  </entry>`);
      avGroups.push({
        children: [
          { data: `2:${timelineFrames}`, leaf: "clip", type: "Leaf" },
          { data: `1:${timelineFrames}`, leaf: "clip", type: "Leaf" },
        ],
        type: "AVSplit",
      });
    }

    timelineFrames += segFrames;
  });

  const seqOutSec = Math.max(0.04, (timelineFrames - 1) / spec.nominalFps);
  const seqOutClock = secondsToMltClock(seqOutSec);
  const blackOutClock = secondsToMltClock(Math.max(seqOutSec + 600, 1200));
  const seqDurationTc = framesToMltTimecode(timelineFrames, spec.timebase);
  const seqHash = crypto
    .createHash("md5")
    .update(`${title}:${primary.filePath}`)
    .digest("hex");

  const makeChainXml = (
    chainId: string,
    clip: ExportClipInfo,
    kdenliveId: string,
    mode: "bin" | "video" | "audio"
  ) => {
    const cFrames = Math.max(
      1,
      Math.round(clip.meta.duration * spec.nominalFps)
    );
    const cOut = secondsToMltClock(Math.max(0.04, (cFrames - 1) / spec.nominalFps));
    const clipType = clip.meta.width > 0 && clip.meta.height > 0 ? "0" : "1";
    const testProps =
      mode === "video"
        ? `  <property name="set.test_audio">1</property>
  <property name="set.test_image">0</property>`
        : mode === "audio"
        ? `  <property name="set.test_audio">0</property>
  <property name="set.test_image">1</property>`
        : "";
    const fileSize = clip.meta.sizeBytes || 0;
    return ` <chain id="${chainId}" out="${cOut}">
  <property name="length">${cFrames}</property>
  <property name="eof">pause</property>
  <property name="resource">${escapeXml(path.resolve(clip.filePath))}</property>
  <property name="mlt_service">avformat-novalidate</property>
  <property name="seekable">1</property>
  <property name="kdenlive:clipname">${escapeXml(clip.name)}</property>
  <property name="kdenlive:clip_type">${clipType}</property>
  <property name="kdenlive:folderid">-1</property>
  <property name="kdenlive:id">${kdenliveId}</property>
  <property name="kdenlive:file_size">${fileSize}</property>
${testProps ? `${testProps}\n` : ""} </chain>`;
  };

  const extraChainsXml: string[] = [];
  const extraBinEntries: string[] = [];
  extraClips.forEach((clip, idx) => {
    const cid = `chain_bin_${idx + 1}`;
    const kid = String(5 + idx);
    const cFrames = Math.max(
      1,
      Math.round(clip.meta.duration * spec.nominalFps)
    );
    const cOut = secondsToMltClock(Math.max(0.04, (cFrames - 1) / spec.nominalFps));
    extraChainsXml.push(makeChainXml(cid, clip, kid, "bin"));
    extraBinEntries.push(
      `  <entry producer="${cid}" in="00:00:00.000" out="${cOut}"/>`
    );
  });

  const groupsJson = JSON.stringify(avGroups, null, 4);

  return `<?xml version='1.0' encoding='utf-8'?>
<mlt LC_NUMERIC="C" producer="main_bin" version="7.22.0" root="">
 <profile frame_rate_num="${spec.fpsNum}" frame_rate_den="${spec.fpsDen}" width="${w}" height="${h}" progressive="1" sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="${darNum}" display_aspect_den="${darDen}" colorspace="709" description="${w}x${h} ${spec.timebase} fps"/>
 <producer id="producer0" in="00:00:00.000" out="${blackOutClock}">
  <property name="length">2147483647</property>
  <property name="eof">continue</property>
  <property name="resource">black</property>
  <property name="aspect_ratio">1</property>
  <property name="mlt_service">color</property>
  <property name="kdenlive:playlistid">black_track</property>
  <property name="mlt_image_format">rgba</property>
  <property name="set.test_audio">0</property>
 </producer>
${makeChainXml("chain_bin_0", primary, primaryId, "bin")}
${makeChainXml("chain_v_0", primary, primaryId, "video")}
${
  primary.meta.hasAudio
    ? `${makeChainXml("chain_a_0", primary, primaryId, "audio")}\n`
    : ""
}${extraChainsXml.length ? `${extraChainsXml.join("\n")}\n` : ""} <playlist id="playlist0">
  <property name="kdenlive:audio_track">1</property>
 </playlist>
 <playlist id="playlist1">
  <property name="kdenlive:audio_track">1</property>
 </playlist>
 <tractor id="tractor0" in="00:00:00.000">
  <property name="kdenlive:audio_track">1</property>
  <property name="kdenlive:trackheight">67</property>
  <property name="kdenlive:timeline_active">1</property>
  <property name="kdenlive:collapsed">0</property>
  <property name="kdenlive:thumbs_format"/>
  <property name="kdenlive:audio_rec"/>
  <track hide="video" producer="playlist0"/>
  <track hide="video" producer="playlist1"/>
  <filter id="filter0">
   <property name="window">75</property>
   <property name="max_gain">20dB</property>
   <property name="mlt_service">volume</property>
   <property name="internal_added">237</property>
   <property name="disable">1</property>
  </filter>
  <filter id="filter1">
   <property name="channel">-1</property>
   <property name="mlt_service">panner</property>
   <property name="internal_added">237</property>
   <property name="start">0.5</property>
   <property name="disable">1</property>
  </filter>
  <filter id="filter2">
   <property name="iec_scale">0</property>
   <property name="mlt_service">audiolevel</property>
   <property name="dbpeak">1</property>
   <property name="disable">1</property>
  </filter>
 </tractor>
 <playlist id="playlist2">
  <property name="kdenlive:audio_track">1</property>
${audioEntries.join("\n")}
 </playlist>
 <playlist id="playlist3">
  <property name="kdenlive:audio_track">1</property>
 </playlist>
 <tractor id="tractor1" in="00:00:00.000"${
   primary.meta.hasAudio ? ` out="${seqOutClock}"` : ""
 }>
  <property name="kdenlive:audio_track">1</property>
  <property name="kdenlive:trackheight">67</property>
  <property name="kdenlive:timeline_active">1</property>
  <property name="kdenlive:collapsed">0</property>
  <property name="kdenlive:thumbs_format"/>
  <property name="kdenlive:audio_rec"/>
  <track hide="video" producer="playlist2"/>
  <track hide="video" producer="playlist3"/>
  <filter id="filter3">
   <property name="window">75</property>
   <property name="max_gain">20dB</property>
   <property name="mlt_service">volume</property>
   <property name="internal_added">237</property>
   <property name="disable">1</property>
  </filter>
  <filter id="filter4">
   <property name="channel">-1</property>
   <property name="mlt_service">panner</property>
   <property name="internal_added">237</property>
   <property name="start">0.5</property>
   <property name="disable">1</property>
  </filter>
  <filter id="filter5">
   <property name="iec_scale">0</property>
   <property name="mlt_service">audiolevel</property>
   <property name="dbpeak">1</property>
   <property name="disable">1</property>
  </filter>
 </tractor>
 <playlist id="playlist4">
${videoEntries.join("\n")}
 </playlist>
 <playlist id="playlist5"/>
 <tractor id="tractor2" in="00:00:00.000" out="${seqOutClock}">
  <property name="kdenlive:trackheight">67</property>
  <property name="kdenlive:timeline_active">1</property>
  <property name="kdenlive:collapsed">0</property>
  <property name="kdenlive:thumbs_format"/>
  <property name="kdenlive:audio_rec"/>
  <track hide="audio" producer="playlist4"/>
  <track hide="audio" producer="playlist5"/>
 </tractor>
 <playlist id="playlist6"/>
 <playlist id="playlist7"/>
 <tractor id="tractor3" in="00:00:00.000">
  <property name="kdenlive:trackheight">67</property>
  <property name="kdenlive:timeline_active">1</property>
  <property name="kdenlive:collapsed">0</property>
  <property name="kdenlive:thumbs_format"/>
  <property name="kdenlive:audio_rec"/>
  <track hide="audio" producer="playlist6"/>
  <track hide="audio" producer="playlist7"/>
 </tractor>
 <tractor id="tractor4" in="00:00:00.000" out="${seqOutClock}">
  <property name="kdenlive:duration">${seqDurationTc}</property>
  <property name="kdenlive:maxduration">${timelineFrames}</property>
  <property name="kdenlive:clipname">${safeTitle}</property>
  <property name="kdenlive:description"/>
  <property name="kdenlive:uuid">${seqUuid}</property>
  <property name="kdenlive:producer_type">17</property>
  <property name="kdenlive:id">3</property>
  <property name="kdenlive:clip_type">0</property>
  <property name="kdenlive:file_hash">${seqHash}</property>
  <property name="kdenlive:folderid">2</property>
  <property name="kdenlive:sequenceproperties.activeTrack">2</property>
  <property name="kdenlive:sequenceproperties.audioChannels">2</property>
  <property name="kdenlive:sequenceproperties.audioTarget">1</property>
  <property name="kdenlive:sequenceproperties.disablepreview">0</property>
  <property name="kdenlive:sequenceproperties.documentuuid">${seqUuid}</property>
  <property name="kdenlive:sequenceproperties.hasAudio">${
    primary.meta.hasAudio ? "1" : "0"
  }</property>
  <property name="kdenlive:sequenceproperties.hasVideo">1</property>
  <property name="kdenlive:sequenceproperties.position">0</property>
  <property name="kdenlive:sequenceproperties.scrollPos">0</property>
  <property name="kdenlive:sequenceproperties.tracks">4</property>
  <property name="kdenlive:sequenceproperties.tracksCount">4</property>
  <property name="kdenlive:sequenceproperties.verticalzoom">1</property>
  <property name="kdenlive:sequenceproperties.videoTarget">2</property>
  <property name="kdenlive:sequenceproperties.zonein">0</property>
  <property name="kdenlive:sequenceproperties.zoneout">${Math.min(
    75,
    timelineFrames
  )}</property>
  <property name="kdenlive:sequenceproperties.zoom">8</property>
  <property name="kdenlive:sequenceproperties.groups">${escapeXml(groupsJson)}
</property>
  <property name="kdenlive:sequenceproperties.guides">[
]
</property>
  <track producer="producer0"/>
  <track producer="tractor0"/>
  <track producer="tractor1"/>
  <track producer="tractor2"/>
  <track producer="tractor3"/>
  <transition id="transition0">
   <property name="a_track">0</property>
   <property name="b_track">1</property>
   <property name="mlt_service">mix</property>
   <property name="kdenlive_id">mix</property>
   <property name="internal_added">237</property>
   <property name="always_active">1</property>
   <property name="accepts_blanks">1</property>
   <property name="sum">1</property>
  </transition>
  <transition id="transition1">
   <property name="a_track">0</property>
   <property name="b_track">2</property>
   <property name="mlt_service">mix</property>
   <property name="kdenlive_id">mix</property>
   <property name="internal_added">237</property>
   <property name="always_active">1</property>
   <property name="accepts_blanks">1</property>
   <property name="sum">1</property>
  </transition>
  <transition id="transition2">
   <property name="a_track">0</property>
   <property name="b_track">3</property>
   <property name="compositing">0</property>
   <property name="distort">0</property>
   <property name="rotate_center">0</property>
   <property name="mlt_service">qtblend</property>
   <property name="kdenlive_id">qtblend</property>
   <property name="always_active">1</property>
   <property name="internal_added">237</property>
  </transition>
  <transition id="transition3">
   <property name="a_track">0</property>
   <property name="b_track">4</property>
   <property name="compositing">0</property>
   <property name="distort">0</property>
   <property name="rotate_center">0</property>
   <property name="mlt_service">qtblend</property>
   <property name="kdenlive_id">qtblend</property>
   <property name="always_active">1</property>
   <property name="internal_added">237</property>
  </transition>
  <filter id="filter6">
   <property name="window">75</property>
   <property name="max_gain">20dB</property>
   <property name="mlt_service">volume</property>
   <property name="internal_added">237</property>
   <property name="disable">1</property>
  </filter>
  <filter id="filter7">
   <property name="channel">-1</property>
   <property name="mlt_service">panner</property>
   <property name="internal_added">237</property>
   <property name="start">0.5</property>
   <property name="disable">1</property>
  </filter>
 </tractor>
 <playlist id="main_bin">
  <property name="kdenlive:folder.-1.2">Sequences</property>
  <property name="kdenlive:docproperties.activetimeline">${seqUuid}</property>
  <property name="kdenlive:docproperties.audioChannels">2</property>
  <property name="kdenlive:docproperties.compositing">1</property>
  <property name="kdenlive:docproperties.documentid">${docId}</property>
  <property name="kdenlive:docproperties.enableTimelineZone">0</property>
  <property name="kdenlive:docproperties.enableexternalproxy">0</property>
  <property name="kdenlive:docproperties.enableproxy">0</property>
  <property name="kdenlive:docproperties.generateimageproxy">0</property>
  <property name="kdenlive:docproperties.generateproxy">0</property>
  <property name="kdenlive:docproperties.kdenliveversion">24.08.3</property>
  <property name="kdenlive:docproperties.opensequences">${seqUuid}</property>
  <property name="kdenlive:docproperties.seekOffset">30000</property>
  <property name="kdenlive:docproperties.uuid">${seqUuid}</property>
  <property name="kdenlive:docproperties.version">1.1</property>
  <property name="kdenlive:expandedFolders"/>
  <property name="kdenlive:binZoom">0</property>
  <property name="kdenlive:documentnotes"/>
  <property name="xml_retain">1</property>
  <entry producer="chain_bin_0" in="00:00:00.000" out="${primaryOutClock}"/>
${extraBinEntries.length ? `${extraBinEntries.join("\n")}\n` : ""}  <entry producer="tractor4" in="00:00:00.000" out="${seqOutClock}"/>
 </playlist>
 <tractor id="tractor5" in="00:00:00.000" out="${seqOutClock}">
  <property name="kdenlive:projectTractor">1</property>
  <track producer="tractor4" in="00:00:00.000" out="${seqOutClock}"/>
 </tractor>
</mlt>
`;
}

export async function exportVideoProject(params: {
  format: ProjectExportFormat;
  title: string;
  primaryVideoPath: string;
  extraFootagePaths?: string[];
  segments?: SpeechSegment[];
}): Promise<ProjectExportResult> {
  ensureMediaDirs();

  const resolvedPrimary = path.resolve(params.primaryVideoPath);
  if (!fs.existsSync(resolvedPrimary)) {
    throw new Error(`Video file not found: ${resolvedPrimary}`);
  }

  const primaryMeta = await probeVideo(resolvedPrimary);
  const primary: ExportClipInfo = {
    filePath: resolvedPrimary,
    name: path.basename(resolvedPrimary),
    meta: primaryMeta,
  };

  const extraPaths = expandMediaPaths(
    params.extraFootagePaths || [],
    resolvedPrimary
  );
  const extraClips: ExportClipInfo[] = [];
  for (const ep of extraPaths) {
    try {
      const m = await probeVideo(ep);
      extraClips.push({
        filePath: ep,
        name: path.basename(ep),
        meta: m,
      });
    } catch {
      // Skip non-media or unreadable files silently
    }
  }

  const segments = params.segments || [];
  const slug = slugifyTitle(params.title || path.parse(resolvedPrimary).name);

  let ext: string;
  let suffix: string;
  let content: string;

  if (params.format === "premiere") {
    ext = ".xml";
    suffix = "premiere";
    content = buildPremiereXml({
      title: params.title,
      primary,
      extraClips,
      segments,
    });
  } else if (params.format === "davinci") {
    ext = ".fcpxml";
    suffix = "davinci";
    content = buildDaVinciFcpxml({
      title: params.title,
      primary,
      extraClips,
      segments,
    });
  } else {
    ext = ".kdenlive";
    suffix = "bangonpro";
    content = buildBangOnProKdenlive({
      title: params.title,
      primary,
      extraClips,
      segments,
    });
  }

  const filename = `${slug}-${suffix}${ext}`;
  const outPath = path.join(EXPORTS_DIR, filename);
  fs.writeFileSync(outPath, content, "utf-8");

  return {
    format: params.format,
    filePath: outPath,
    filename,
    downloadUrl: `/api/media/stream?path=${encodeURIComponent(outPath)}&download=1`,
    clipCount: 1 + extraClips.length,
    width: primaryMeta.width,
    height: primaryMeta.height,
    fps: primaryMeta.fps,
    durationSec: primaryMeta.duration,
  };
}
