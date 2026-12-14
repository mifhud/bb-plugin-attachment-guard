# Attachment Guard

Verbatim reading for pasted text and attached files.

- Composer banner expands small text attachments into the prompt (name,
  path, bytes, sha256, lines) and annotates large ones with an instruction
  block instead.
- Backend records each dispatch's exact attachment blocks per thread and
  serves them through the `attachment_read` agent tool in bounded,
  hash-verified chunks.
- Skill `attachment-guard` tells agents to read chunks sequentially and
  never guess among files in the attachments folder.
