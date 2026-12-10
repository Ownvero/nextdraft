#!/usr/bin/env node
// Temporary single-file media server for Instagram Reels publishing.
//
// Runs as its own process on a random loopback port, separate from the studio.
// It serves exactly one approved file at /m/<token>.mp4 (GET/HEAD with Range)
// and 404s everything else. It exits on its own when the token expires, when
// the parent goes away, or on SIGTERM. Config arrives on stdin as JSON:
//   { "filePath": "/abs/path.mp4", "token": "<64 hex>", "ttlMs": 600000 }
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";

function readStdin() {
  return new Promise((resolve, reject) => {
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => {
      buf += c;
      if (buf.length > 8192) reject(new Error("config too large"));
    });
    process.stdin.on("end", () => resolve(buf));
    process.stdin.on("error", reject);
  });
}

const cfg = JSON.parse(await readStdin());
const token = String(cfg.token || "");
if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("invalid token");
const filePath = fs.realpathSync(String(cfg.filePath || ""));
const stat = fs.statSync(filePath);
if (!stat.isFile() || stat.size === 0) throw new Error("not a non-empty file");
const ttlMs = Math.min(Math.max(Number(cfg.ttlMs) || 600_000, 60_000), 30 * 60_000);
const expiresAt = Date.now() + ttlMs;
const expectedPath = `/m/${token}.mp4`;

function tokenOk(urlPath) {
  const a = Buffer.from(urlPath);
  const b = Buffer.from(expectedPath);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  const urlPath = (req.url || "").split("?")[0];
  if ((req.method !== "GET" && req.method !== "HEAD") || Date.now() > expiresAt || !tokenOk(urlPath)) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
    return;
  }
  const size = stat.size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    if (range[1] === "" && range[2] !== "") {
      start = Math.max(size - Number(range[2]), 0);
    } else {
      start = Number(range[1] || 0);
      if (range[2] !== "") end = Math.min(Number(range[2]), size - 1);
    }
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    status = 206;
  }
  const headers = {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    "content-length": String(end - start + 1),
  };
  if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  res.writeHead(status, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath, { start, end }).pipe(res);
});

const shutdown = () => {
  server.close();
  setTimeout(() => process.exit(0), 200).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("disconnect", shutdown);
setTimeout(shutdown, ttlMs).unref();
// Exit if the studio process dies.
process.stdout.on("error", shutdown);
const parentPid = process.ppid;
setInterval(() => {
  if (process.ppid !== parentPid) shutdown();
}, 2000).unref();

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  process.stdout.write(JSON.stringify({ port, path: expectedPath, expiresAt }) + "\n");
});
