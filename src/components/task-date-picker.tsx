import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Popover } from "radix-ui";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { dateLocales, localeDirection, type Locale } from "@/lib/i18n";
import { parseDisplayDate } from "@/lib/display-date";

type Calendar = "persian" | "gregory";
type Props = {
  value: string;
  onChange: (value: string) => void;
  locale: Locale;
  id: string;
  label: string;
};

const text: Record<
  Locale,
  {
    choose: string;
    noDate: string;
    persian: string;
    gregorian: string;
    previous: string;
    next: string;
    today: string;
    clear: string;
    selected: string;
  }
> = {
  en: {
    choose: "Choose date",
    noDate: "No due date",
    persian: "Persian",
    gregorian: "Gregorian",
    previous: "Previous month",
    next: "Next month",
    today: "Today",
    clear: "Clear date",
    selected: "Selected date",
  },
  fa: {
    choose: "انتخاب تاریخ",
    noDate: "بدون سررسید",
    persian: "شمسی",
    gregorian: "میلادی",
    previous: "ماه قبل",
    next: "ماه بعد",
    today: "امروز",
    clear: "پاک کردن تاریخ",
    selected: "تاریخ انتخاب‌شده",
  },
  ar: {
    choose: "اختيار التاريخ",
    noDate: "بدون موعد",
    persian: "الشمسي",
    gregorian: "الميلادي",
    previous: "الشهر السابق",
    next: "الشهر التالي",
    today: "اليوم",
    clear: "مسح التاريخ",
    selected: "التاريخ المحدد",
  },
  "zh-CN": {
    choose: "选择日期",
    noDate: "无截止日期",
    persian: "波斯历",
    gregorian: "公历",
    previous: "上个月",
    next: "下个月",
    today: "今天",
    clear: "清除日期",
    selected: "已选日期",
  },
};
const dayMillis = 86_400_000;
const partsFormatters: Record<Calendar, Intl.DateTimeFormat> = {
  persian: new Intl.DateTimeFormat("en-US-u-nu-latn", {
    calendar: "persian",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  }),
  gregory: new Intl.DateTimeFormat("en-US-u-nu-latn", {
    calendar: "gregory",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  }),
};

function calendarParts(date: Date, calendar: Calendar) {
  const parts = partsFormatters[calendar].formatToParts(date);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
    day: Number(parts.find((part) => part.type === "day")?.value),
  };
}
function addDays(date: Date, amount: number) {
  return new Date(date.getTime() + amount * dayMillis);
}
function firstOfMonth(date: Date, calendar: Calendar) {
  return addDays(date, 1 - calendarParts(date, calendar).day);
}
function sameMonth(a: Date, b: Date, calendar: Calendar) {
  const first = calendarParts(a, calendar);
  const second = calendarParts(b, calendar);
  return first.year === second.year && first.month === second.month;
}
function monthStep(date: Date, calendar: Calendar, step: number) {
  const first = firstOfMonth(date, calendar);
  return firstOfMonth(addDays(first, step < 0 ? -1 : 32), calendar);
}
function sameDayNextMonth(date: Date, calendar: Calendar, step: number) {
  const first = monthStep(date, calendar, step);
  let offset = calendarParts(date, calendar).day - 1;
  while (offset > 0 && !sameMonth(addDays(first, offset), first, calendar))
    offset--;
  return addDays(first, offset);
}
function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}
function localToday() {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return parseDisplayDate(day)!;
}
function formatDate(
  date: Date,
  locale: Locale,
  calendar: Calendar,
  options: Intl.DateTimeFormatOptions,
) {
  return new Intl.DateTimeFormat(dateLocales[locale], {
    ...options,
    calendar,
    timeZone: "UTC",
  }).format(date);
}

export function TaskDatePicker({ value, onChange, locale, id, label }: Props) {
  const [open, setOpen] = useState(false);
  const [calendar, setCalendar] = useState<Calendar>(
    locale === "fa" ? "persian" : "gregory",
  );
  const [view, setView] = useState(
    () => parseDisplayDate(value) ?? localToday(),
  );
  const [focusDate, setFocusDate] = useState(
    () => parseDisplayDate(value) ?? localToday(),
  );
  const pendingFocus = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const selected = parseDisplayDate(value);
  const today = localToday();
  const rtl = localeDirection(locale) === "rtl";
  const firstWeekday = locale === "fa" || locale === "ar" ? 6 : 0;
  const words = text[locale];
  const number = useMemo(
    () => new Intl.NumberFormat(dateLocales[locale]),
    [locale],
  );
  const dateFormatters = useMemo(() => {
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    };
    return {
      persian: new Intl.DateTimeFormat(dateLocales[locale], {
        ...options,
        calendar: "persian",
      }),
      gregorian: new Intl.DateTimeFormat(dateLocales[locale], {
        ...options,
        calendar: "gregory",
      }),
    };
  }, [locale]);
  const dateLabels = (date: Date) => ({
    persian: dateFormatters.persian.format(date),
    gregorian: dateFormatters.gregorian.format(date),
  });
  const labels = selected ? dateLabels(selected) : null;
  const monthFirst = firstOfMonth(view, calendar);
  const leading = (monthFirst.getUTCDay() - firstWeekday + 7) % 7;
  const days: (Date | null)[] = Array.from({ length: leading }, () => null);
  for (let day = 0; day < 31; day++) {
    const date = addDays(monthFirst, day);
    if (!sameMonth(date, monthFirst, calendar)) break;
    days.push(date);
  }
  while (days.length % 7) days.push(null);
  const weeks = Array.from({ length: days.length / 7 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7),
  );
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const weekday = (firstWeekday + index) % 7;
    return new Date(Date.UTC(2023, 0, 1 + weekday));
  });

  useEffect(() => {
    setCalendar(locale === "fa" ? "persian" : "gregory");
  }, [locale]);

  useLayoutEffect(() => {
    if (!open || !pendingFocus.current) return;
    pendingFocus.current = false;
    grid.current
      ?.querySelector<HTMLButtonElement>(`[data-iso="${dateKey(focusDate)}"]`)
      ?.focus();
  }, [open, view, focusDate, calendar]);

  function moveFocus(date: Date) {
    if (
      !Number.isFinite(date.getTime()) ||
      date.getUTCFullYear() < 1 ||
      date.getUTCFullYear() > 9999
    )
      return;
    pendingFocus.current = true;
    setFocusDate(date);
    setView(date);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    let next: Date | null = null;
    if (event.key === "ArrowLeft") next = addDays(date, rtl ? 1 : -1);
    if (event.key === "ArrowRight") next = addDays(date, rtl ? -1 : 1);
    if (event.key === "ArrowDown") next = addDays(date, 7);
    if (event.key === "ArrowUp") next = addDays(date, -7);
    if (event.key === "Home")
      next = addDays(date, -((date.getUTCDay() - firstWeekday + 7) % 7));
    if (event.key === "End")
      next = addDays(date, 6 - ((date.getUTCDay() - firstWeekday + 7) % 7));
    if (event.key === "PageUp" || event.key === "PageDown") {
      next = sameDayNextMonth(date, calendar, event.key === "PageUp" ? -1 : 1);
    }
    if (next) {
      event.preventDefault();
      moveFocus(next);
    }
  }
  function select(date: Date) {
    onChange(dateKey(date));
    setOpen(false);
  }
  function navigateMonth(step: number) {
    const current = sameMonth(focusDate, view, calendar) ? focusDate : view;
    const next = sameDayNextMonth(current, calendar, step);
    setView(next);
    setFocusDate(next);
  }
  function changeCalendar(next: Calendar) {
    setFocusDate(view);
    setCalendar(next);
  }
  const monthName = formatDate(monthFirst, locale, calendar, {
    month: "long",
    year: "numeric",
  });
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const initial = parseDisplayDate(value) ?? localToday();
          setView(initial);
          setFocusDate(initial);
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          className="task-date-trigger"
          aria-label={label}
          aria-describedby={`${id}-value`}
        >
          <span className="task-date-trigger-text" id={`${id}-value`}>
            {labels ? (
              <>
                <span className="task-date-trigger-primary">
                  {labels.persian}
                </span>
                <span className="task-date-trigger-secondary">
                  {labels.gregorian}
                </span>
              </>
            ) : (
              <span className="task-date-trigger-primary">{words.noDate}</span>
            )}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="task-date-popover"
          sideOffset={8}
          align="end"
          collisionPadding={12}
          aria-label={words.choose}
          dir={localeDirection(locale)}
        >
          <div className="task-date-header">
            <div className="task-date-title">
              <CalendarDays size={18} aria-hidden="true" />
              <strong>{words.choose}</strong>
            </div>
            <div className="task-date-selection" aria-live="polite">
              {labels ? (
                <>
                  <span>
                    {words.persian}: {labels.persian}
                  </span>
                  <span>
                    {words.gregorian}: {labels.gregorian}
                  </span>
                </>
              ) : (
                words.noDate
              )}
            </div>
          </div>
          <div
            className="task-date-mode"
            role="group"
            aria-label={words.choose}
          >
            <button
              type="button"
              aria-pressed={calendar === "persian"}
              onClick={() => changeCalendar("persian")}
            >
              {words.persian}
            </button>
            <button
              type="button"
              aria-pressed={calendar === "gregory"}
              onClick={() => changeCalendar("gregory")}
            >
              {words.gregorian}
            </button>
          </div>
          <div className="task-date-nav">
            <button
              type="button"
              aria-label={words.previous}
              onClick={() => navigateMonth(-1)}
            >
              {rtl ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            </button>
            <strong aria-live="polite">{monthName}</strong>
            <button
              type="button"
              aria-label={words.next}
              onClick={() => navigateMonth(1)}
            >
              {rtl ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
            </button>
          </div>
          <div className="task-date-legend" aria-hidden="true">
            <strong>
              {calendar === "persian" ? words.persian : words.gregorian}
            </strong>
            <span>
              {" "}
              / {calendar === "persian" ? words.gregorian : words.persian}
            </span>
          </div>
          <div
            className="task-date-grid"
            role="grid"
            aria-label={monthName}
            ref={grid}
          >
            <div className="task-date-weekdays" role="row">
              {weekdays.map((date) => (
                <span
                  className="task-date-weekday"
                  key={dateKey(date)}
                  role="columnheader"
                  aria-label={formatDate(date, locale, calendar, {
                    weekday: "long",
                  })}
                >
                  {formatDate(date, locale, calendar, { weekday: "short" })}
                </span>
              ))}
            </div>
            {weeks.map((week, index) => (
              <div className="task-date-week" role="row" key={index}>
                {week.map((date, index) => {
                  if (!date)
                    return (
                      <span
                        className="task-date-empty"
                        role="gridcell"
                        key={`empty-${index}`}
                      />
                    );
                  const key = dateKey(date);
                  const dayLabels = dateLabels(date);
                  const other: Calendar =
                    calendar === "persian" ? "gregory" : "persian";
                  return (
                    <button
                      type="button"
                      role="gridcell"
                      className="task-date-day"
                      key={key}
                      data-iso={key}
                      data-selected={key === value}
                      data-today={key === dateKey(today)}
                      aria-selected={key === value}
                      aria-label={`${words.persian}: ${dayLabels.persian}، ${words.gregorian}: ${dayLabels.gregorian}`}
                      tabIndex={
                        key === dateKey(focusDate) ||
                        (!sameMonth(focusDate, view, calendar) &&
                          key === dateKey(monthFirst))
                          ? 0
                          : -1
                      }
                      onClick={() => select(date)}
                      onKeyDown={(event) => keyboard(event, date)}
                    >
                      <span className="task-date-day-primary">
                        {number.format(calendarParts(date, calendar).day)}
                      </span>
                      <span className="task-date-day-secondary">
                        {number.format(calendarParts(date, other).day)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="task-date-actions">
            <button type="button" onClick={() => select(today)}>
              {words.today}
            </button>
            <button
              type="button"
              disabled={!value}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {words.clear}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
