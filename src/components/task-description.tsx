import { Fragment, useState, type FormEvent } from "react";
import { Button, Checkbox, Input } from "@telefonchy/react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { taskChecklist, setChecklistItem } from "@/lib/task-checklist";

export function TaskDescription({
  description,
  editable,
  busy,
  addLabel,
  itemLabel,
  onSave,
}: {
  description: string;
  editable: boolean;
  busy: boolean;
  addLabel: string;
  itemLabel: string;
  onSave: (value: string) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [pendingDescription, setPendingDescription] = useState<string | null>(
    null,
  );
  const items = taskChecklist(pendingDescription ?? description);
  const lines = description.split("\n");
  let nextLine = 0;
  const blocks = items.map((item) => {
    const before = lines.slice(nextLine, item.line).join("\n");
    nextLine = item.line + 1;
    return { before, item };
  });
  const tail = lines.slice(nextLine).join("\n");
  const render = (value: string) =>
    value.trim() && (
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        allowedElements={[
          "p",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "ol",
          "ul",
          "li",
          "strong",
          "em",
          "del",
          "a",
          "pre",
          "code",
          "blockquote",
          "hr",
          "br",
          "table",
          "thead",
          "tbody",
          "tr",
          "th",
          "td",
        ]}
        unwrapDisallowed
      >
        {value}
      </Markdown>
    );
  async function addItem(event: FormEvent) {
    event.preventDefault();
    if (busy || !label.trim()) return;
    const item = "- [ ] " + label.trim();
    const appended = [description.trimEnd(), item].filter(Boolean).join("\n");
    const next =
      taskChecklist(appended).length > items.length
        ? appended
        : item + "\n\n" + description;
    if (next.length <= 30000 && (await onSave(next))) {
      setLabel("");
      setAdding(false);
    }
  }
  async function toggleItem(line: number, checked: boolean) {
    if (!editable || busy || pendingDescription !== null) return;
    const next = setChecklistItem(description, line, checked);
    setPendingDescription(next);
    try {
      await onSave(next);
    } finally {
      setPendingDescription(null);
    }
  }
  return (
    <div className="task-description" dir="auto">
      {blocks.map(({ before, item }) => (
        <Fragment key={item.line}>
          {render(before)}
          <Checkbox
            label={item.label}
            checked={item.checked}
            disabled={!editable || busy || pendingDescription !== null}
            onChange={(event) =>
              void toggleItem(item.line, event.currentTarget.checked)
            }
          />
        </Fragment>
      ))}
      {render(tail)}
      {editable &&
        (adding ? (
          <form className="checklist-entry" onSubmit={addItem}>
            <Input
              autoFocus
              label={itemLabel}
              value={label}
              maxLength={Math.max(0, 29993 - description.trimEnd().length)}
              onChange={(event) => setLabel(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setAdding(false);
                }
              }}
            />
            <Button type="submit" disabled={busy || !label.trim()}>
              {addLabel}
            </Button>
          </form>
        ) : (
          <Button
            size="sm"
            variant="Secondary"
            disabled={busy || description.length >= 29993}
            onClick={() => setAdding(true)}
          >
            {addLabel}
          </Button>
        ))}
    </div>
  );
}
