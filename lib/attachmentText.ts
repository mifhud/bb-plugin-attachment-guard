// Pure helpers shared by server.ts and app.tsx. No node/browser APIs here,
// so both bundles can import this file.

export const GUARD_PATH_PREFIX = "attachment-guard-path: ";

const TEXT_EXTENSIONS = new Set([
  "txt", "text", "log", "md", "markdown", "rst", "json", "jsonl", "ndjson",
  "csv", "tsv", "xml", "yaml", "yml", "toml", "ini", "conf", "cfg", "env",
  "sql", "sh", "bash", "zsh", "ps1", "bat", "cmd", "diff", "patch",
  "java", "kt", "scala", "groovy", "js", "ts", "tsx", "jsx", "mjs", "cjs",
  "py", "rb", "go", "rs", "c", "h", "cpp", "hpp", "cs", "php", "pl", "lua",
  "vue", "svelte", "html", "htm", "css", "scss", "less", "properties", "gradle",
]);

export function isTextLikeAttachment(name: string, mimeType?: string): boolean {
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.startsWith("text/")) return true;
  if (
    mime === "application/json" ||
    mime === "application/xml" ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml")
  ) {
    return true;
  }
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return false;
  return TEXT_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

export function countLines(text: string): number {
  if (text === "") return 0;
  const parts = text.split("\n").length;
  return text.endsWith("\n") ? parts - 1 : parts;
}

function utf8BytesForCodePoint(cp: number): number {
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

export interface TextSlice {
  text: string;
  /** Byte offset in the UTF-8 encoding just past the last included char. */
  nextOffsetBytes: number;
  totalBytes: number;
}

/**
 * Slice `text` by UTF-8 byte offsets without ever splitting a character.
 * A char that starts before `limitBytes` is passed but would cross the limit
 * is excluded, so `nextOffsetBytes` always lands on a char boundary and
 * chained calls (offset = previous nextOffsetBytes) cover the whole text.
 */
export function sliceTextByBytes(
  text: string,
  offsetBytes: number,
  limitBytes: number,
): TextSlice {
  const totalBytes = utf8ByteLength(text);
  const limit = Math.max(0, offsetBytes) + Math.max(0, limitBytes);
  let bytePos = 0;
  let startChar = -1;
  let endChar = -1;
  let nextOffsetBytes = Math.max(0, offsetBytes);
  let charIndex = 0;
  for (const ch of text) {
    const width = utf8BytesForCodePoint(ch.codePointAt(0) ?? 0);
    const charStart = bytePos;
    const charEnd = bytePos + width;
    if (startChar < 0 && charStart >= offsetBytes) startChar = charIndex;
    if (startChar >= 0 && charEnd > limit) {
      endChar = charIndex;
      nextOffsetBytes = charStart;
      break;
    }
    bytePos = charEnd;
    charIndex += ch.length;
    nextOffsetBytes = bytePos;
    if (bytePos >= limit) {
      endChar = charIndex;
      break;
    }
  }
  if (startChar < 0) return { text: "", nextOffsetBytes: totalBytes, totalBytes };
  if (endChar < 0) endChar = text.length;
  if (endChar <= startChar) {
    // The first char at/after offsetBytes would cross the limit. Include it
    // anyway so callers always make progress.
    const first = text.codePointAt(startChar) ?? 0;
    const width = utf8BytesForCodePoint(first);
    const end = startChar + (first > 0xffff ? 2 : 1);
    return {
      text: text.slice(startChar, end),
      nextOffsetBytes: nextOffsetBytes + width,
      totalBytes,
    };
  }
  return { text: text.slice(startChar, endChar), nextOffsetBytes, totalBytes };
}

export function utf8ByteLength(text: string): number {
  let total = 0;
  for (const ch of text) total += utf8BytesForCodePoint(ch.codePointAt(0) ?? 0);
  return total;
}

export function makeGuardToken(sha256: string, content: string): string {
  let token = `BB-ATTACHMENT-GUARD-${sha256.slice(0, 12)}`;
  while (content.includes(token)) token += "-X";
  return token;
}

export interface AttachmentMeta {
  name: string;
  path: string;
  sha256: string;
  totalBytes: number;
  lines: number;
}

export function formatInlineBlock(meta: AttachmentMeta, text: string): string {
  const token = makeGuardToken(meta.sha256, text);
  return [
    `<<<${token}>>>`,
    `Attachment (verbatim, expanded by Attachment Guard): ${meta.name}`,
    `${GUARD_PATH_PREFIX}${meta.path}`,
    `bytes: ${meta.totalBytes}  sha256: ${meta.sha256}  lines: ${meta.lines}`,
    `<<<${token}:START>>>`,
    text,
    `<<<${token}:END>>>`,
  ].join("\n");
}

export function formatInstructionBlock(meta: AttachmentMeta): string {
  const token = `BB-ATTACHMENT-GUARD-${meta.sha256.slice(0, 12)}`;
  return [
    `<<<${token}:INSTRUCTION>>>`,
    `Attachment too large to inline (${meta.totalBytes} bytes). Read it verbatim with the attachment_read tool:`,
    `name: ${meta.name}`,
    `${GUARD_PATH_PREFIX}${meta.path}`,
    `bytes: ${meta.totalBytes}  sha256: ${meta.sha256}  lines: ${meta.lines}`,
    `Call attachment_read with offsetBytes starting at 0, then keep calling with the returned nextOffsetBytes until nextOffsetBytes reaches ${meta.totalBytes}. Use no path argument on later calls in this thread unless the path above differs from the recorded one. Verify the returned sha256 matches before drawing conclusions. Do not search ~/.bb/attachments or guess among Pasted-text files.`,
    `<<<${token}:INSTRUCTION-END>>>`,
  ].join("\n");
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * SHA-256 in plain JavaScript. Browsers only expose crypto.subtle in secure
 * contexts (HTTPS or localhost); a bb page served over a plain LAN origin
 * has `crypto.subtle === undefined`, so Expand needs this fallback.
 */
export function sha256HexPure(bytes: Uint8Array): string {
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Int32Array(64);

  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => (n >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

/** Append blocks at the end of the draft, separated by a blank line. */
export function appendGuardBlocks(currentText: string, blocks: readonly string[]): string {
  if (blocks.length === 0) return currentText;
  const joined = blocks.join("\n\n");
  if (currentText === "") return joined;
  return currentText.endsWith("\n\n")
    ? currentText + joined
    : currentText.endsWith("\n")
      ? `${currentText}\n${joined}`
      : `${currentText}\n\n${joined}`;
}
