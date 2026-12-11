import { execFile, type ChildProcess } from "node:child_process";

const stopping = new WeakSet<ChildProcess>();

export function signalProcessGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") {
      // No process groups on Windows: end the whole tree, or the CLI's
      // own children (ffmpeg, renders) would outlive it.
      if (child.exitCode === null) {
        execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
      }
    } else {
      process.kill(-child.pid, signal);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
  }
}

export function stopProcessGroup(child: ChildProcess) {
  if (stopping.has(child)) return;
  stopping.add(child);
  signalProcessGroup(child, "SIGTERM");
  const timeout = setTimeout(() => signalProcessGroup(child, "SIGKILL"), 5000);
  timeout.unref();
  child.once("close", () => clearTimeout(timeout));
}
