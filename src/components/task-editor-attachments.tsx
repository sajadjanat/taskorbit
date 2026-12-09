import { useEffect, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { Button } from "./ui/button";
import { messages, type Locale } from "@/lib/i18n";
import { collaborationMessages } from "@/lib/collaboration-i18n";

export const maxAttachmentSize = 10 * 1024 * 1024;
export const maxTaskAttachments = 20;

export async function uploadTaskAttachment(taskId: string, file: File) {
  const response = await fetch(`/api/tasks/${taskId}/attachments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || response.statusText);
  }
}

const previewTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];

function ImagePreview({ file }: { file: File }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!src || failed) return null;
  return (
    <div className="attachment-preview">
      <img src={src} alt="" decoding="async" onError={() => setFailed(true)} />
    </div>
  );
}

export function TaskEditorAttachments({
  files,
  locale,
  busy,
  onChange,
}: {
  files: File[];
  locale: Locale;
  busy: boolean;
  onChange: (files: File[]) => void;
}) {
  const t = messages[locale];
  const copy = collaborationMessages[locale];
  const [error, setError] = useState("");
  return (
    <div className="task-editor-attachments">
      <div className="task-editor-attachments-heading">
        <span>
          <Paperclip size={16} aria-hidden="true" />
          {t.attachments}
        </span>
        <label className="file-upload">
          <input
            type="file"
            multiple
            className="sr-only"
            aria-label={t.addFile}
            disabled={busy}
            onChange={(event) => {
              const selected = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              const valid = selected.filter(
                (file) => file.size > 0 && file.size <= maxAttachmentSize,
              );
              if (valid.length + files.length > maxTaskAttachments) {
                setError(copy.attachmentCountLimit);
                return;
              }
              setError(
                valid.length === selected.length ? "" : copy.attachmentSizeHint,
              );
              onChange([...files, ...valid]);
            }}
          />
          {t.addFile}
        </label>
      </div>
      {error && (
        <p className="task-editor-error" role="alert">
          {error}
        </p>
      )}
      {files.length > 0 && (
        <ul className="attachment-grid">
          {files.map((file, index) => (
            <li
              className="attachment-card"
              key={`${file.name}:${file.size}:${file.lastModified}:${index}`}
            >
              {previewTypes.includes(file.type) && <ImagePreview file={file} />}
              <div className="attachment-info">
                <FileText size={16} aria-hidden="true" />
                <span>
                  <bdi title={file.name}>{file.name}</bdi>
                  <small>
                    {Math.ceil(file.size / 1024).toLocaleString(locale)} KB
                  </small>
                </span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`${copy.removeAttachment} · ${file.name}`}
                  onClick={() => {
                    setError("");
                    onChange(files.filter((_, n) => n !== index));
                  }}
                >
                  <X size={15} aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
