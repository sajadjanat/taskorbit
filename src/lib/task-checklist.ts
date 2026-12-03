export function taskChecklist(description: string) {
  const items: { line: number; checked: boolean; label: string }[] = [];
  let fence: string | undefined;
  for (const [line, text] of description.split("\n").entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      )
        fence = undefined;
      continue;
    }
    if (fence) continue;
    const match = /^ {0,3}- \[([ xX])\] (\S.*)$/.exec(text);
    if (match) items.push({ line, checked: match[1] !== " ", label: match[2] });
  }
  return items;
}

export function setChecklistItem(
  description: string,
  line: number,
  checked: boolean,
) {
  const lines = description.split("\n");
  lines[line] = lines[line].replace(
    /^( {0,3}- \[)[ xX](\] )/,
    (_, start, end) => start + (checked ? "x" : " ") + end,
  );
  return lines.join("\n");
}
