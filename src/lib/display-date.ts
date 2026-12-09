import { dateLocales, type Locale } from "./i18n";

const storedDate =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

export function parseDisplayDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = storedDate.exec(value.trim());
  if (!match) return null;
  const [, day, time, seconds = "", zone = "Z"] = match;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (
    !Number.isFinite(midnight.getTime()) ||
    midnight.toISOString().slice(0, 10) !== day
  )
    return null;
  if (!time) return midnight;

  // SQLite emits UTC timestamps without an offset. Keep offsets already present.
  const offset = zone.toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  const date = new Date(`${day}T${time}${seconds.slice(0, 7)}${offset}`);
  return Number.isFinite(date.getTime()) ? date : null;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatDisplayDate(
  value: unknown,
  locale: Locale,
): string | null {
  const date = parseDisplayDate(value);
  if (!date) return null;
  // Calendar dates always appear on the same day. Timestamps use local time.
  const utc = typeof value === "string" && value.trim().length === 10;
  const key = `${locale}:${utc}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(dateLocales[locale], {
      dateStyle: "medium",
      timeZone: utc ? "UTC" : undefined,
    });
    dateFormatters.set(key, formatter);
  }
  return formatter.format(date);
}
