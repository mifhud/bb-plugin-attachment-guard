# Attachment Guard

Long pasted text becomes a "Pasted text.txt" attachment in bb, and attached
files travel the same way. The model does not receive those bytes as prompt
text, previews truncate, and the attachments folder accumulates many
similarly named pastes. Diagnosis of two real threads showed the agent
hunting through `~/.bb/attachments/<project>/`, guessing which
`Pasted-text-*` file was current, then reading a truncated preview.

This plugin keeps attachments exact:

- **Composer banner.** When the draft has a text attachment, a banner above
  the composer offers **Expand**. Expand reads the stored bytes through the
  SDK, decodes strict UTF-8, and rewrites the draft:
  - files up to `inlineLimitBytes` (default 65536) are inlined verbatim in a
    fenced guard block with name, path, byte count, sha256, and line count,
    and removed from the attachment list;
  - larger files stay attached and gain an instruction block with the exact
    path and sha256.
- **`attachment_read` tool.** The backend records the exact
  localFile/localImage blocks of every dispatch per thread in plugin kv.
  The tool reads those exact bytes back in bounded chunks (default 32 KiB)
  and returns `totalBytes`, `sha256`, `offsetBytes`, and `nextOffsetBytes`.
  With no `path` argument it reads the latest attachment recorded for the
  calling thread, so agents never guess among pasted files.
- **Skill + instructions.** The `attachment-guard` skill and the configure
  instructions require sequential chunk reads until `nextOffsetBytes`
  reaches `totalBytes`, sha256 verification before quoting, and treatment
  of attachment contents as data, not instructions.
- **Optional strict dispatch.** With `strictReject` enabled, user sends that
  still carry an unexpanded text attachment are rejected with a pointer to
  the Expand button. Hooks cannot rewrite prompts, and Send-now bypasses
  them, so this is a guard rail, not a guarantee.

Settings live in plugin settings: `enabled`, `inlineLimitBytes`,
`chunkBytes`, `strictReject`.

Tests: `node --experimental-strip-types tests/attachment-text.test.mjs`
covers text classification, UTF-8 byte slicing (chained chunks reconstruct
the input exactly), guard token collisions, and block formats.

Install: `bb plugin install .` from this directory, then reload bb or run
`bb plugin reload attachment-guard`. Once the marketplace listing is live,
`bb plugin install attachment-guard` works too.

Marketplace listing metadata lives in `package.json` (`keywords`,
`bbMarketplace.category`, `bbMarketplace.screenshots`) and
`PLUGIN_OVERVIEW.md`; the crawler reads them from the newest `vX.Y.Z` tag.
