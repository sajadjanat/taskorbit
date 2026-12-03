import { useState, type ReactNode } from "react";
import { Tabs } from "@telefonchy/react";

export function WorkspaceSettings({
  sections,
  label,
  dir,
}: {
  sections: { id: string; label: string; content: ReactNode }[];
  label: string;
  dir: "ltr" | "rtl";
}) {
  const [selected, setSelected] = useState("account");
  return (
    <div className="workspace-settings">
      <Tabs
        dir={dir}
        ariaLabel={label}
        items={sections.map((section) => section.label)}
        value={Math.max(
          0,
          sections.findIndex((section) => section.id === selected),
        )}
        onChange={(index) => setSelected(sections[index].id)}
        panels={sections.map((section) => (
          <div className="settings-stack" key={section.id}>
            {section.content}
          </div>
        ))}
      />
    </div>
  );
}
