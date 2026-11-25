'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReportGranularity, ReportSalesPoint } from '@erp/shared';
import { useFormat, useLocale, useT } from '@/i18n/provider';

/** Rounds a max up to a "nice" value (1, 2, 2.5, 5 × 10^n) and returns 4 ticks. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return [0, 1, 2, 3, 4].map((i) => i * step);
}

/** Fallback width before the container is measured. */
const DEFAULT_W = 720;
const H = 260;
const PAD = { top: 12, bottom: 28, start: 56, end: 24 };

/**
 * Hand-made SVG bar chart of net sales (single series, so no legend).
 * In RTL the time axis runs right → left (bars are mirrored, text is not).
 * Hover / focus a bar for its value; negative days (credit notes) go below the baseline.
 */
export function SalesChart({
  points,
  granularity,
  currency,
  from,
  to,
  height = H,
}: {
  points: ReportSalesPoint[];
  granularity: ReportGranularity;
  currency: string;
  from: string;
  to: string;
  height?: number;
}) {
  const t = useT('reports');
  const f = useFormat();
  const { dir } = useLocale();
  const rtl = dir === 'rtl';
  const titleId = useId();
  const [active, setActive] = useState<number | null>(null);
  // Drawn at the container's real width so the text stays 11px at any size.
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setW(Math.max(240, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const values = points.map((p) => Number(p.revenue));
  const maxV = Math.max(0, ...values);
  const minV = Math.min(0, ...values);
  const ticks = niceTicks(maxV);
  const top = ticks[ticks.length - 1];
  const negTicks = minV < 0 ? niceTicks(-minV).map((v) => -v) : [0];
  const bottom = negTicks[negTicks.length - 1];
  const allTicks = [...new Set([...negTicks.reverse(), ...ticks])];

  const plotH = height - PAD.top - PAD.bottom;
  const plotW = W - PAD.start - PAD.end;
  const y = (v: number) => PAD.top + ((top - v) / (top - bottom || 1)) * plotH;
  const band = plotW / Math.max(points.length, 1);
  const barW = Math.max(2, Math.min(40, band - 2)); // 2px surface gap between bars
  // x of the band's start edge in reading order, mirrored in RTL.
  const xOf = (i: number) => {
    const startEdge = PAD.start + i * band + (band - barW) / 2;
    return rtl ? W - startEdge - barW : startEdge;
  };
  const axisX = rtl ? W - PAD.start : PAD.start;

  const label = (p: string) =>
    granularity === 'day'
      ? f.date(`${p}T00:00:00`, { day: 'numeric', month: 'short' })
      : f.date(`${p}-01T00:00:00`, { month: 'short', year: '2-digit' });
  const longLabel = (p: string) =>
    granularity === 'day'
      ? f.date(`${p}T00:00:00`, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
      : f.date(`${p}-01T00:00:00`, { month: 'long', year: 'numeric' });
  const compact = useMemo(
    () => (v: number) => f.number(v, { notation: 'compact', maximumFractionDigits: 1 }),
    [f],
  );

  // About one x label per 90px (at most 8), always the first and last.
  const maxLabels = Math.min(8, Math.max(2, Math.floor(plotW / 90)));
  const every = Math.max(1, Math.ceil(points.length / maxLabels));
  const hasData = values.some((v) => v !== 0);
  const unit = t(granularity === 'day' ? 'chart.unitDay' : 'chart.unitMonth');
  const tip = active != null ? points[active] : null;
  const tipX = active != null ? ((xOf(active) + barW / 2) / W) * 100 : 0;

  return (
    <div ref={boxRef} className="relative">
      <svg
        viewBox={`0 0 ${W} ${height}`}
        width={W}
        height={height}
        // Coordinates are physical (mirrored by hand in RTL): keep text anchors physical too.
        direction="ltr"
        className="block max-w-full select-none"
        role="group"
        aria-labelledby={titleId}
        onMouseLeave={() => setActive(null)}
      >
        <title id={titleId}>{t('chart.label', { unit, from: f.date(from), to: f.date(to) })}</title>
        {/* grid + y labels (recessive) */}
        {allTicks.map((v) => (
          <g key={v}>
            <line
              x1={rtl ? PAD.end : PAD.start}
              x2={rtl ? W - PAD.start : W - PAD.end}
              y1={y(v)}
              y2={y(v)}
              className={v === 0 ? 'stroke-slate-300' : 'stroke-slate-100'}
              strokeWidth={1}
            />
            <text
              x={rtl ? W - PAD.start + 8 : PAD.start - 8}
              y={y(v)}
              dy="0.32em"
              textAnchor={rtl ? 'start' : 'end'}
              className="fill-slate-500 text-[11px] tabular-nums"
            >
              {compact(v)}
            </text>
          </g>
        ))}
        <line x1={axisX} x2={axisX} y1={PAD.top} y2={PAD.top + plotH} className="stroke-slate-200" />
        {/* bars */}
        {points.map((p, i) => {
          const v = values[i];
          const y0 = y(0);
          const y1 = y(v);
          const h = Math.max(Math.abs(y0 - y1), v !== 0 ? 1 : 0);
          const x = xOf(i);
          const r = Math.min(4, barW / 2, h);
          const up = v >= 0;
          // Rounded data end, square on the baseline.
          const d = up
            ? `M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + barW - r} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + r} V${y0} Z`
            : `M${x},${y0} V${y0 + h - r} Q${x},${y0 + h} ${x + r},${y0 + h} H${x + barW - r} Q${x + barW},${y0 + h} ${x + barW},${y0 + h - r} V${y0} Z`;
          return (
            <g key={p.period}>
              {h > 0 && (
                <path
                  d={d}
                  className={
                    up
                      ? active === i
                        ? 'fill-primary-hover'
                        : 'fill-primary'
                      : active === i
                        ? 'fill-red-700'
                        : 'fill-red-500'
                  }
                />
              )}
              {/* hit target: the whole band height */}
              <rect
                x={rtl ? W - (PAD.start + (i + 1) * band) : PAD.start + i * band}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                role="img"
                aria-label={`${longLabel(p.period)}: ${f.currency(p.revenue, currency)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="outline-none focus-visible:stroke-focus focus-visible:stroke-2"
              />
              {((i % every === 0 && points.length - 1 - i >= every / 2) || i === points.length - 1) && (
                <text
                  x={x + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[11px]"
                >
                  {label(p.period)}
                </text>
              )}
            </g>
          );
        })}
        {!hasData && (
          <text x={W / 2} y={PAD.top + plotH / 2} textAnchor="middle" className="fill-slate-400 text-sm">
            {t('chart.noData')}
          </text>
        )}
      </svg>
      {tip && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: `${Math.min(88, Math.max(12, tipX))}%` }}
        >
          <div className="font-medium">{longLabel(tip.period)}</div>
          <div className="tabular-nums">{f.currency(tip.revenue, currency)}</div>
          <div className="text-slate-300">{t('chart.invoices', { count: tip.invoiceCount })}</div>
        </div>
      )}
    </div>
  );
}
