import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { exportCanvasOptions, type ExportDimensions, type ExportResolution } from "./export-resolution";

const execFileAsync = promisify(execFile);

class RenderResolutionError extends Error {}

async function fileDigest(file: string, signal?: AbortSignal): Promise<string> {
  const digest = createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { signal })) digest.update(chunk);
  return digest.digest("hex");
}

export async function verifyRenderedVideo(
  file: string,
  workDir: string,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  previousOutput?: string,
  expectedResolution?: ExportResolution | ExportDimensions,
): Promise<number> {
  if (path.dirname(file) !== workDir || fs.realpathSync(workDir) !== workDir) {
    throw new Error("Cutter's output folder changed while rendering.");
  }
  const before = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!before) throw new Error("Cutter finished without writing a video.");
  if (!before.isFile() || before.nlink !== 1 || before.size === 0) {
    throw new Error("Cutter's output is not a standalone video file.");
  }

  const previous = previousOutput && fs.lstatSync(previousOutput, { throwIfNoEntry: false });
  if (previous && previous.isFile() && previous.size === before.size) {
    const [newDigest, oldDigest] = await Promise.all([
      fileDigest(file, signal), fileDigest(previousOutput!, signal),
    ]);
    if (newDigest === oldDigest) throw new Error("Cutter returned an unchanged copy of the previous render.");
  }

  try {
    const probe = await execFileAsync("ffprobe", [
      "-v", "error", "-protocol_whitelist", "file", "-select_streams", "V",
      "-show_entries", "format=format_name,duration:stream=width,height,duration,nb_frames",
      "-of", "json", file,
    ], { env, signal, timeout: 20_000, killSignal: "SIGKILL" });
    const metadata = JSON.parse(probe.stdout) as {
      format?: { format_name?: string; duration?: string };
      streams?: { width?: number; height?: number; duration?: string; nb_frames?: string }[];
    };
    const stream = metadata.streams?.[0];
    const duration = Number(stream?.duration ?? metadata.format?.duration);
    if (probe.stderr.trim() || !metadata.format?.format_name?.split(",").includes("mp4") ||
        !stream?.width || !stream.height || !Number.isFinite(duration) || duration <= 0) {
      throw new Error("Invalid MP4 stream.");
    }

    if (expectedResolution) {
      const allowed = typeof expectedResolution === "string"
        ? exportCanvasOptions(expectedResolution)
        : [expectedResolution];
      if (!allowed.some(({ width, height }) => width === stream.width && height === stream.height)) {
        const expected = allowed.map(({ width, height }) => `${width} × ${height}`).join(" or ");
        throw new RenderResolutionError(`The rendered video is ${stream.width} × ${stream.height}. Expected ${expected}. Re-render the edit at the selected resolution.`);
      }
    }

    // Probe validates the container headers. Decode the streams as well to catch
    // partial files whose headers survived an interrupted encode.
    const decoded = await execFileAsync("ffmpeg", [
      "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode", "-protocol_whitelist", "file",
      "-i", file, "-map", "0:V:0", "-map", "0:a?", "-fps_mode", "passthrough", "-nostats", "-stats_period", "60",
      "-progress", "pipe:1", "-f", "null", "-",
    ], { env, signal, timeout: 10 * 60_000, killSignal: "SIGKILL" });
    const lastFrame = Number([...decoded.stdout.matchAll(/^frame=(\d+)$/gm)].at(-1)?.[1]);
    const expectedFrames = Number(stream.nb_frames);
    if (decoded.stderr.trim() || !Number.isFinite(lastFrame) || lastFrame < 1 ||
        (Number.isFinite(expectedFrames) && lastFrame < expectedFrames)) {
      throw new Error("Cutter's render is missing decodable video frames.");
    }

    const after = fs.lstatSync(file);
    if (!after.isFile() || after.nlink !== 1 || after.ino !== before.ino ||
        after.dev !== before.dev || after.size !== before.size || after.ctimeMs !== before.ctimeMs ||
        fs.realpathSync(workDir) !== workDir) {
      throw new Error("Cutter's output changed during verification.");
    }
    return duration;
  } catch (err) {
    if (err instanceof RenderResolutionError) throw err;
    throw new Error("Cutter's output is invalid, incomplete, or could not be decoded.");
  }
}
