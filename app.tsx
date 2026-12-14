// Attachment Guard frontend: a composer banner for text attachments.
//
// Expanding reads the exact stored attachment bytes through the SDK, decodes
// them strictly as UTF-8, and rewrites the draft: small files become a
// verbatim block in the prompt and leave the attachment list; large files
// stay attached and gain an instruction block with the exact path, byte
// count, sha256, and line count so the agent reads them through the
// attachment_read tool instead of hunting the attachments folder.
import { useState } from "react";
import {
  definePluginApp,
  experimental_showErrorToast,
  useComposer,
  useSdk,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import type { ComposerAttachment } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  appendGuardBlocks,
  countLines,
  formatInlineBlock,
  formatInstructionBlock,
  isTextLikeAttachment,
  sha256HexPure,
} from "@/lib/attachmentText";

const DEFAULT_INLINE_LIMIT = 65_536;

function attachmentKey(attachment: ComposerAttachment): string {
  return "hostId" in attachment && attachment.hostId
    ? `h:${attachment.hostId}:${attachment.path}`
    : `p:${attachment.sourceProjectId ?? ""}:${attachment.path}`;
}

function normalizeBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value) && value.every((v) => typeof v === "number")) {
    return Uint8Array.from(value as number[]);
  }
  if (typeof value === "string") {
    // Defensive: some transports hand back base64 text instead of bytes.
    try {
      const binary = atob(value.replace(/\s/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch {
      return new TextEncoder().encode(value);
    }
  }
  throw new Error("Attachment bytes came back in an unexpected shape.");
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // crypto.subtle only exists in secure contexts; bb pages on plain LAN
  // origins have crypto.subtle === undefined, so fall back to pure JS.
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = await subtle.digest("SHA-256", bytes.slice());
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      // fall through to the pure implementation
    }
  }
  return sha256HexPure(bytes);
}

function formatSize(bytes?: number): string {
  if (!bytes) return "size unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function GuardBanner() {
  const composer = useComposer();
  const sdk = useSdk();
  const settings = useSettings();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const enabled = settings.values?.enabled !== false;
  const inlineLimit =
    typeof settings.values?.inlineLimitBytes === "number"
      ? settings.values.inlineLimitBytes
      : DEFAULT_INLINE_LIMIT;

  const textAttachments = composer.draft.attachments.filter(
    (a) => a.type === "localFile" && isTextLikeAttachment(a.name, a.mimeType),
  );
  if (!enabled || textAttachments.length === 0) return null;

  const readBytes = async (attachment: ComposerAttachment): Promise<Uint8Array> => {
    if ("hostId" in attachment && attachment.hostId) {
      const result = await sdk.files.read({
        hostId: attachment.hostId,
        path: attachment.path,
      });
      return result.contentEncoding === "base64"
        ? normalizeBytes(result.content)
        : new TextEncoder().encode(result.content);
    }
    const projectId =
      attachment.sourceProjectId ??
      (composer.scope.projectId || undefined);
    if (!projectId) {
      throw new Error(
        `No project is selected to read "${attachment.name}". Select a project first, then expand again.`,
      );
    }
    const result = await sdk.projects.attachments.read({
      projectId,
      path: attachment.path,
    });
    return normalizeBytes(result.bytes);
  };

  const expand = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    composer.setInputLock(true);
    try {
      const current = composer.draft.attachments.filter(
        (a) => a.type === "localFile" && isTextLikeAttachment(a.name, a.mimeType),
      );
      if (current.length === 0) return;
      const blocks: string[] = [];
      const expandedKeys = new Set<string>();
      let inlined = 0;
      let instructed = 0;
      for (const attachment of current) {
        const bytes = await readBytes(attachment);
        const sha256 = await sha256Hex(bytes);
        let text: string;
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          throw new Error(
            `"${attachment.name}" is not valid UTF-8 text, so it cannot be expanded. The draft is unchanged.`,
          );
        }
        const meta = {
          name: attachment.name,
          path: attachment.path,
          sha256,
          totalBytes: bytes.length,
          lines: countLines(text),
        };
        if (bytes.length <= inlineLimit) {
          blocks.push(formatInlineBlock(meta, text));
          expandedKeys.add(attachmentKey(attachment));
          inlined += 1;
        } else {
          blocks.push(formatInstructionBlock(meta));
          instructed += 1;
        }
      }
      composer.replace((draft) => ({
        text: appendGuardBlocks(draft.text, blocks),
        mentions: draft.mentions,
        attachments: draft.attachments.filter(
          (a) => !expandedKeys.has(attachmentKey(a)),
        ),
      }));
      composer.focus();
      setNote(
        [
          inlined > 0 ? `${inlined} file(s) inlined into the prompt.` : "",
          instructed > 0
            ? `${instructed} large file(s) remain attached; the agent will read them via attachment_read.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (error) {
      experimental_showErrorToast({
        error,
        fallbackMessage: "Expand attachment failed. The draft is unchanged.",
      });
    } finally {
      composer.setInputLock(false);
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm" role="status">
      <Icon name="Paperclip" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        Text attachment:{" "}
        {textAttachments
          .map((a) => `${a.name} (${formatSize(a.sizeBytes)})`)
          .join(", ")}
        . Without expanding, the agent reads the file in chunks via{" "}
        <code>attachment_read</code>.
        {note ? <span className="block text-muted-foreground">{note}</span> : null}
      </span>
      <Button type="button" size="sm" onClick={() => void expand()} disabled={busy}>
        <Icon name="FileText" className="size-4" />
        {busy ? "Expanding…" : "Expand"}
      </Button>
    </div>
  );
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "attachment-guard",
    banners: [{ id: "text-attachments", chrome: "card", component: GuardBanner }],
  });
});
