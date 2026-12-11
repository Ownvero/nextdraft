#!/usr/bin/env node
// Prints the text of one attached document. Attachments are untrusted, so the
// app runs this in its own short-lived process with a time and memory limit.
// Usage: node read-document.mjs <file>   (.pdf, .docx, .txt, .md, .csv)
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const MAX_PAGES = 300;
const MAX_XML_BYTES = 50 * 1024 * 1024;

class ReadError extends Error {}

async function readPdf(bytes) {
  const { getDocument } = await import("../vendor/pdfjs/pdfjs.mjs");
  let doc;
  try {
    doc = await getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      useSystemFonts: true,
      verbosity: 0,
    }).promise;
  } catch (err) {
    if (err?.name === "PasswordException") throw new ReadError("This PDF is password-protected. Remove the password and attach it again.");
    throw new ReadError("This PDF looks damaged and couldn't be read.");
  }
  const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    const text = content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
    if (text.trim()) pages.push(`[Page ${n}]\n${text.trim()}`);
  }
  if (!pages.length) {
    throw new ReadError("This PDF has no readable text (it may be a scan). Attach screenshots of the pages as images instead.");
  }
  if (doc.numPages > MAX_PAGES) pages.push(`[Only the first ${MAX_PAGES} of ${doc.numPages} pages were read]`);
  return pages.join("\n\n");
}

/** Read one entry of a ZIP archive (a .docx is a ZIP of XML files). */
function unzipEntry(zip, wanted) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    if (name === wanted) {
      const header = zip.readUInt32LE(at + 42);
      const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
      const data = zip.subarray(start, start + size);
      // The output limit stops a small file from unpacking to gigabytes.
      return method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX_XML_BYTES });
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

function decodeXml(text) {
  return text
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, hex) => codePoint(parseInt(hex, 16), m))
    .replace(/&#(\d{1,7});/g, (m, dec) => codePoint(Number(dec), m))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
const codePoint = (n, fallback) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback);

function readDocx(bytes) {
  let xml;
  try {
    xml = unzipEntry(bytes, "word/document.xml")?.toString("utf8");
  } catch {}
  if (!xml) throw new ReadError("This Word file couldn't be read. It may be damaged or password-protected.");
  let text = "";
  for (const [, run, tag] of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<(w:tab|w:br|w:cr|\/w:p|\/w:tr)(?=[\s/>])[^>]*>/g)) {
    if (run !== undefined) text += decodeXml(run);
    else text += tag === "w:tab" ? "\t" : "\n";
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function readText(bytes) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  const text = new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes);
  if (text.includes("\0")) throw new ReadError("This isn't a plain text file.");
  return text.trim();
}

try {
  const file = process.argv[2];
  const bytes = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  const text = ext === ".pdf" ? await readPdf(bytes) : ext === ".docx" ? readDocx(bytes) : readText(bytes);
  if (!text) throw new ReadError("This document has no text in it.");
  process.stdout.write(text);
} catch (err) {
  process.stderr.write(err instanceof ReadError ? err.message : "This document couldn't be read.");
  process.exitCode = 1;
}
