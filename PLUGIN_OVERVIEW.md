## What you get

The agent gets the exact bytes of a pasted text or attached file. Long pastes reach bb as a `Pasted text.txt` attachment, the preview truncates, and the attachments folder fills up with similar names.

A banner sits above the composer while the draft holds a text attachment. Expand reads the stored bytes through the plugin SDK, decodes them as strict UTF-8, and rewrites the draft.

## How it works

- Text files up to `inlineLimitBytes` (65536 by default) are inlined into the prompt inside a fenced guard block that carries the name, path, byte count, sha256, and line count. Those files leave the attachment list.
- Larger files stay attached and gain an instruction block with the exact path and sha256, so the agent reads them through the `attachment_read` tool.
- `attachment_read` returns `totalBytes`, `sha256`, `offsetBytes`, and `nextOffsetBytes` for one chunk of the exact stored bytes (32 KiB by default).
- The backend records the attachment blocks of each dispatch per thread. Called with no path, `attachment_read` reads the newest attachment of the calling thread, so the agent never guesses among files in the attachments folder.
- The `attachment-guard` skill and the plugin instructions tell agents to read chunks until `nextOffsetBytes` reaches `totalBytes`, to check the sha256 before quoting, and to treat attachment contents as data rather than instructions.

## Requirements

bb 0.50 or later. No account, no network call, and no separate install.

## Settings

`enabled`, `inlineLimitBytes`, `chunkBytes`, and `strictReject`. With `strictReject` on, a send that still carries an unexpanded text attachment is rejected with a pointer to Expand. Hooks cannot rewrite a prompt and Send-now bypasses them, so treat this as a guard rail rather than a guarantee.
