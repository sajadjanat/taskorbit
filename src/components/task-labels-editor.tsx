import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import type { Locale } from "@/lib/i18n";

type LabelsCopy = {
  title: string;
  placeholder: string;
  add: string;
  remove: string;
  color: string;
  limit: string;
};

const labelsCopy: Record<Locale, LabelsCopy> = {
  en: {
    title: "Labels",
    placeholder: "Label name",
    add: "Add label",
    remove: "Remove label",
    color: "Label color",
    limit: "Up to 20 labels",
  },
  fa: {
    title: "برچسب‌ها",
    placeholder: "نام برچسب",
    add: "افزودن برچسب",
    remove: "حذف برچسب",
    color: "رنگ برچسب",
    limit: "حداکثر ۲۰ برچسب",
  },
  ar: {
    title: "الوسوم",
    placeholder: "اسم الوسم",
    add: "إضافة وسم",
    remove: "إزالة الوسم",
    color: "لون الوسم",
    limit: "حتى ٢٠ وسمًا",
  },
  "zh-CN": {
    title: "标签",
    placeholder: "标签名称",
    add: "添加标签",
    remove: "移除标签",
    color: "标签颜色",
    limit: "最多 20 个标签",
  },
};

const defaultColor = "#9bb4c5";
const colorPattern = /^#[0-9a-f]{6}$/i;

export function taskLabelTitle(locale: Locale) {
  return labelsCopy[locale].title;
}

export function TaskLabelBadge({
  name,
  color,
}: {
  name: string;
  color?: string;
}) {
  const style =
    color && colorPattern.test(color)
      ? ({ "--task-label-color": color } as CSSProperties)
      : undefined;
  return (
    <span className="task-label-badge" data-colored={!!style} style={style}>
      {name}
    </span>
  );
}

export function TaskLabelsEditor({
  labels,
  colors,
  locale,
  onChange,
  id,
}: {
  labels: string[];
  colors: Record<string, string>;
  locale: Locale;
  onChange: (labels: string[], colors: Record<string, string>) => void;
  id: string;
}) {
  const [name, setName] = useState("");
  const copy = labelsCopy[locale];
  const label = name.trim();
  const canAdd =
    Boolean(label) && !labels.includes(label) && labels.length < 20;

  function addLabel() {
    if (!canAdd) return;
    onChange([...labels, label], colors);
    setName("");
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addLabel();
    }
  }
  function removeLabel(labelToRemove: string, index: number) {
    const nextLabels = labels.filter((_, position) => position !== index);
    const nextColors = { ...colors };
    if (!nextLabels.includes(labelToRemove)) delete nextColors[labelToRemove];
    onChange(nextLabels, nextColors);
  }

  return (
    <div className="task-label-editor">
      <div className="task-label-add">
        <input
          id={id}
          type="text"
          value={name}
          maxLength={40}
          aria-label={copy.placeholder}
          placeholder={copy.placeholder}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          aria-label={copy.add}
          title={copy.add}
          onClick={addLabel}
          disabled={!canAdd}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {labels.length > 0 && (
        <div className="task-label-list">
          {labels.map((item, index) => {
            const color = colors[item];
            const validColor =
              color && colorPattern.test(color) ? color : defaultColor;
            return (
              <div className="task-label-chip" key={`${item}-${index}`}>
                <label
                  className="task-label-color"
                  title={`${copy.color}: ${item}`}
                >
                  <input
                    type="color"
                    aria-label={`${copy.color}: ${item}`}
                    value={validColor}
                    onChange={(event) =>
                      onChange(labels, {
                        ...colors,
                        [item]: event.target.value,
                      })
                    }
                  />
                  <span
                    style={{ backgroundColor: validColor }}
                    aria-hidden="true"
                  />
                </label>
                <TaskLabelBadge name={item} color={color} />
                <button
                  type="button"
                  aria-label={`${copy.remove}: ${item}`}
                  title={`${copy.remove}: ${item}`}
                  onClick={() => removeLabel(item, index)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {labels.length >= 20 && (
        <span className="task-label-limit">{copy.limit}</span>
      )}
    </div>
  );
}
