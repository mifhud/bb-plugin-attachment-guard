// Run: node --experimental-strip-types tests/attachment-text.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendGuardBlocks,
  countLines,
  formatInlineBlock,
  formatInstructionBlock,
  isTextLikeAttachment,
  makeGuardToken,
  sha256HexPure,
  sliceTextByBytes,
} from "../lib/attachmentText.ts";

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

// --- classification ---
assert.equal(isTextLikeAttachment("Pasted text.txt"), true);
assert.equal(isTextLikeAttachment("app.log", "text/plain"), true);
assert.equal(isTextLikeAttachment("data.json", "application/json"), true);
assert.equal(isTextLikeAttachment("photo.png", "image/png"), false);
assert.equal(isTextLikeAttachment("archive.zip", "application/zip"), false);
assert.equal(isTextLikeAttachment("noextension"), false);

// --- line counting ---
assert.equal(countLines(""), 0);
assert.equal(countLines("a"), 1);
assert.equal(countLines("a\nb\n"), 2);
assert.equal(countLines("a\nb"), 2);

// --- byte slicing: chained chunks reconstruct the text exactly ---
const sample = "héllo — wörld 🌍\nsecond line with ümläuts and a tab\tend\nthird";
const total = new TextEncoder().encode(sample).length;
let offset = 0;
let rebuilt = "";
for (let guard = 0; guard < 1000 && offset < total; guard++) {
  const slice = sliceTextByBytes(sample, offset, 7);
  assert.ok(slice.text.length > 0, "chunk must make progress");
  rebuilt += slice.text;
  offset = slice.nextOffsetBytes;
}
assert.equal(rebuilt, sample);
assert.equal(offset, total);
assert.equal(sha(rebuilt), sha(sample));

// offset past the end and zero limit edge cases
assert.equal(sliceTextByBytes(sample, total, 10).text, "");
assert.equal(sliceTextByBytes("", 0, 10).text, "");

// --- guard token must not appear inside the content ---
const evil = `prefix BB-ATTACHMENT-GUARD-${sha("x").slice(0, 12)} suffix`;
const token = makeGuardToken(sha("x"), evil);
assert.ok(!evil.includes(token));

// --- block formats ---
const meta = { name: "Pasted text.txt", path: "Pasted-text-1-a.txt", sha256: sha(sample), totalBytes: total, lines: countLines(sample) };
const inline = formatInlineBlock(meta, sample);
assert.ok(inline.includes(sample));
assert.ok(inline.includes(`attachment-guard-path: ${meta.path}`));
assert.ok(inline.includes(meta.sha256));

const instruction = formatInstructionBlock(meta);
assert.ok(instruction.includes(`attachment-guard-path: ${meta.path}`));
assert.ok(instruction.includes("attachment_read"));
assert.ok(!instruction.includes(sample));

// --- append keeps existing text intact ---
assert.equal(appendGuardBlocks("", ["B"]), "B");
assert.equal(appendGuardBlocks("hello", ["B"]), "hello\n\nB");
assert.equal(appendGuardBlocks("hello\n", ["B"]), "hello\n\nB");
assert.equal(appendGuardBlocks("hello\n\n", ["B"]), "hello\n\nB");
assert.equal(appendGuardBlocks("hello", []), "hello");

// --- pure JS SHA-256 must match node:crypto (fallback when crypto.subtle is absent) ---
for (const [label, data] of [
  ["empty", new Uint8Array(0)],
  ["abc", new TextEncoder().encode("abc")],
  ["padding boundary 55", new TextEncoder().encode("a".repeat(55))],
  ["padding boundary 56", new TextEncoder().encode("a".repeat(56))],
  ["padding boundary 64", new TextEncoder().encode("a".repeat(64))],
  ["unicode", new TextEncoder().encode(sample)],
  ["1 MiB pattern", Uint8Array.from({ length: 1024 * 1024 }, (_, i) => i % 251)],
]) {
  const expected = createHash("sha256").update(data).digest("hex");
  assert.equal(sha256HexPure(data), expected, `sha256 mismatch: ${label}`);
}

console.log("attachment-text tests passed");
