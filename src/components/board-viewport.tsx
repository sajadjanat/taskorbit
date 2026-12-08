import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Button } from "./ui/button";
import { collaborationMessages } from "@/lib/collaboration-i18n";
import { localeDirection, messages, type Locale } from "@/lib/i18n";

const columnGap = 20;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const maxZoom = 2.2;
const initialRange = { start: 0, end: 1, zoom: 1, minZoom: 1 };
type Gesture = "pan" | "start" | "end";

function columnWidthBounds(width: number, columnCount: number) {
  const normal = Math.max(150, (width - 3 * columnGap) / 3.5);
  const fit = (width - (columnCount - 1) * columnGap) / columnCount;
  return {
    normal,
    min: Math.min(normal, Math.max(1, fit)),
    max: normal * maxZoom,
  };
}

export function BoardViewport({
  children,
  columnCount,
  compact,
  locale,
}: {
  children: ReactNode;
  columnCount: number;
  compact: boolean;
  locale: Locale;
}) {
  const text = collaborationMessages[locale];
  const rtl = localeDirection(locale) === "rtl";
  const sign = rtl ? -1 : 1;
  const frame = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const zoom = useRef(1);
  const drag = useRef<{
    mode: Gesture;
    pointer: number;
    start: number;
    end: number;
  } | null>(null);
  const [range, setRange] = useState(initialRange);
  const [dragging, setDragging] = useState(false);

  const measure = useCallback(
    (element: HTMLDivElement) => {
      const extent = Math.max(element.scrollWidth, 1);
      const bounds = columnWidthBounds(element.clientWidth, columnCount);
      const position = clamp(
        element.scrollLeft * sign,
        0,
        extent - element.clientWidth,
      );
      return {
        start: position / extent,
        end: Math.min(1, (position + element.clientWidth) / extent),
        zoom: zoom.current,
        minZoom: bounds.min / bounds.normal,
      };
    },
    [columnCount, sign],
  );

  const sync = useCallback(() => {
    if (board.current) setRange(measure(board.current));
  }, [measure]);

  const setColumnWidth = useCallback(
    (element: HTMLDivElement, scale: number) => {
      const { normal, min, max } = columnWidthBounds(
        element.clientWidth,
        columnCount,
      );
      const column = clamp(normal * scale, min, max);
      zoom.current = column / normal;
      element.style.setProperty("--board-column-width", column + "px");
      element.style.setProperty("--board-card-scale", String(zoom.current));
    },
    [columnCount],
  );

  const setZoom = useCallback(
    (scale: number, viewportAnchor: number, contentAnchor?: number) => {
      const element = board.current;
      if (!element) return;
      const current = measure(element);
      const point =
        contentAnchor ??
        current.start + (current.end - current.start) * viewportAnchor;
      setColumnWidth(element, scale);
      element.scrollLeft =
        sign *
        clamp(
          point * element.scrollWidth - viewportAnchor * element.clientWidth,
          0,
          element.scrollWidth - element.clientWidth,
        );
      sync();
    },
    [measure, setColumnWidth, sign, sync],
  );

  useLayoutEffect(() => {
    const element = board.current;
    const container = frame.current;
    if (!element || !container) return;
    if (compact) {
      element.style.removeProperty("--board-column-width");
      element.style.removeProperty("--board-card-scale");
      return;
    }
    const resize = new ResizeObserver(() => setZoom(zoom.current, 0));
    setZoom(zoom.current, 0);
    resize.observe(element);
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey || !event.deltaY || !element) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const point = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
      const pixels =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.width : 1);
      setZoom(
        zoom.current * Math.exp(-clamp(pixels, -135, 135) / 520),
        rtl ? 1 - point : point,
      );
    }
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      resize.disconnect();
      container.removeEventListener("wheel", onWheel);
    };
  }, [compact, rtl, setZoom]);

  function pan(start: number, smooth = false) {
    const element = board.current;
    if (!element) return;
    element.scrollTo({
      left:
        sign *
        clamp(
          start * element.scrollWidth,
          0,
          element.scrollWidth - element.clientWidth,
        ),
      behavior:
        smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "instant",
    });
    sync();
  }

  function resizeRange(mode: "start" | "end", start: number, end: number) {
    const element = board.current;
    if (!element) return;
    const span = Math.max(0.01, end - start);
    const currentWidth =
      (element.scrollWidth - (columnCount - 1) * columnGap) / columnCount;
    const wantedWidth =
      (element.clientWidth / span - (columnCount - 1) * columnGap) /
      columnCount;
    setZoom(
      (zoom.current * wantedWidth) / currentWidth,
      mode === "start" ? 1 : 0,
      mode === "start" ? end : start,
    );
  }

  function pointerPosition(event: PointerEvent) {
    const bounds = track.current!.getBoundingClientRect();
    return (
      (rtl ? bounds.right - event.clientX : event.clientX - bounds.left) /
      bounds.width
    );
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !board.current) return;
    const mode = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-board-gesture]",
    )?.dataset.boardGesture as Gesture | undefined;
    const current = measure(board.current);
    const pointer = pointerPosition(event);
    if (!mode) {
      pan(pointer - (current.end - current.start) / 2, true);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { mode, pointer, start: current.start, end: current.end };
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || !event.currentTarget.hasPointerCapture(event.pointerId))
      return;
    const offset = pointerPosition(event) - gesture.pointer;
    if (gesture.mode === "pan") pan(gesture.start + offset);
    else
      resizeRange(
        gesture.mode,
        gesture.mode === "start"
          ? clamp(gesture.start + offset, 0, gesture.end)
          : gesture.start,
        gesture.mode === "end"
          ? clamp(gesture.end + offset, gesture.start, 1)
          : gesture.end,
      );
  }

  function endDrag() {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
  }

  function onControlKey(event: KeyboardEvent, mode: Gesture) {
    if (!board.current) return;
    const current = measure(board.current);
    const step =
      event.key === "ArrowRight"
        ? sign * 0.035
        : event.key === "ArrowLeft"
          ? -sign * 0.035
          : 0;
    if (step) {
      event.preventDefault();
      if (mode === "pan") pan(current.start + step);
      else
        resizeRange(
          mode,
          current.start + (mode === "start" ? step : 0),
          current.end + (mode === "end" ? step : 0),
        );
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const home = event.key === "Home";
      if (mode === "pan") pan(home ? 0 : 1);
      else if (mode === "start")
        resizeRange(mode, home ? 0 : current.end, current.end);
      else resizeRange(mode, current.start, home ? current.start : 1);
    }
  }

  function stepColumn(step: number) {
    const element = board.current;
    const first = element?.firstElementChild;
    if (!element || !first) return;
    const distance = first.getBoundingClientRect().width + columnGap;
    pan(
      (element.scrollLeft * sign + step * distance) / element.scrollWidth,
      true,
    );
  }

  const position = Math.round(
    (range.start / Math.max(0.001, 1 - range.end + range.start)) * 100,
  );
  const zoomPercent = Math.round(
    clamp((range.zoom - range.minZoom) / (maxZoom - range.minZoom), 0, 1) * 100,
  );
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(zoomPercent / 100);
  return (
    <div
      ref={frame}
      className="board-viewport"
      data-overflow-start={!compact && range.start > 0.002}
      data-overflow-end={!compact && range.end < 0.998}
    >
      {!compact && (
        <div
          className="board-scroll-controls"
          role="group"
          aria-label={messages[locale].board}
        >
          <div
            ref={track}
            className="board-scroll-track"
            data-dragging={dragging}
            style={
              {
                "--board-position": range.start * 100 + "%",
                "--board-span": (range.end - range.start) * 100 + "%",
                "--board-end": range.end * 100 + "%",
              } as CSSProperties
            }
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onLostPointerCapture={endDrag}
          >
            <div
              className="board-scroll-thumb"
              data-board-gesture="pan"
              role="scrollbar"
              tabIndex={0}
              aria-controls="work-board"
              aria-orientation="horizontal"
              aria-label={text.boardScroll}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={position}
              onKeyDown={(event) => onControlKey(event, "pan")}
            />
            {(["start", "end"] as const).map((edge) => {
              const label =
                edge === "start" ? text.boardZoomStart : text.boardZoomEnd;
              return (
                <button
                  key={edge}
                  type="button"
                  className={`board-scroll-grip ${edge}`}
                  data-board-gesture={edge}
                  role="slider"
                  aria-orientation="horizontal"
                  aria-label={label}
                  title={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuetext={percent}
                  aria-valuenow={zoomPercent}
                  onKeyDown={(event) => onControlKey(event, edge)}
                />
              );
            })}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="board-zoom-reset"
            aria-label={text.boardZoomReset}
            title={text.boardZoomReset}
            onClick={() => setZoom(1, 0.5)}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{percent}</span>
          </Button>
          {[-1, 1].map((step) => {
            const Icon = step * sign < 0 ? ChevronLeft : ChevronRight;
            const label = step < 0 ? text.previousColumns : text.nextColumns;
            return (
              <Button
                key={step}
                size="icon"
                variant="outline"
                aria-label={label}
                title={label}
                disabled={step < 0 ? range.start <= 0.002 : range.end >= 0.998}
                onClick={() => stepColumn(step)}
              >
                <Icon size={16} aria-hidden="true" />
              </Button>
            );
          })}
        </div>
      )}
      <div className="board-window">
        <div
          id="work-board"
          ref={board}
          className="board"
          role="region"
          tabIndex={compact ? undefined : 0}
          aria-label={messages[locale].board}
          onScroll={compact ? undefined : sync}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
