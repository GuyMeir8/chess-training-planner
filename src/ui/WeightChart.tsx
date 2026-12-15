// Each type's weight over time (SPEC.md §7): one thin line per type, colour fixed
// by the type's place in Settings (never by rank), a crosshair + tooltip on touch
// or hover, a legend, end labels when few lines are shown, and a table view.
import { useRef, useState } from 'react'
import type { IsoDate } from '../core/types'
import type { WeightSeries } from '../core/history'

const SLOTS = 8
const W = 340
const H = 200
const PAD = { top: 10, bottom: 24, left: 28 }

/** Validated categorical slot for a type (see --series-N in index.css). Beyond 8: grey, dashed. */
function seriesColour(slot: number): { stroke: string; dash?: string } {
  return slot < SLOTS ? { stroke: `var(--series-${slot + 1})` } : { stroke: 'var(--muted)', dash: '4 3' }
}

function niceMax(v: number): number {
  if (v <= 1) return 1
  const steps = [1, 2, 2.5, 5, 10]
  const mag = 10 ** Math.floor(Math.log10(v))
  for (const s of steps) if (s * mag >= v) return s * mag
  return 10 * mag
}

const shortDate = (d: IsoDate) => new Date(`${d}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })
const fmt = (n: number) => String(Math.round(n * 100) / 100)

export function WeightChart({ dates, series, slotOf }: { dates: IsoDate[]; series: WeightSeries[]; slotOf: (id: string) => number }) {
  const [hover, setHover] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  if (dates.length === 0 || series.length === 0) return <p className="small muted">Nothing to draw for this selection.</p>

  const labelled = series.length <= 4
  const padRight = labelled ? 74 : 10
  const plotW = W - PAD.left - padRight
  const plotH = H - PAD.top - PAD.bottom
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null))))
  const x = (i: number) => PAD.left + (dates.length === 1 ? plotW / 2 : (i / (dates.length - 1)) * plotW)
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH
  const yTicks = [0, max / 2, max]
  const xTicks = dates.length === 1 ? [0] : [0, Math.round((dates.length - 1) / 2), dates.length - 1]

  const path = (values: (number | null)[]) => {
    let d = ''
    let pen = false
    values.forEach((v, i) => {
      if (v === null) {
        pen = false
        return
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }

  const pick = (clientX: number) => {
    const svg = svgRef.current
    if (!svg) return
    const r = svg.getBoundingClientRect()
    const px = ((clientX - r.left) / r.width) * W
    const i = dates.length === 1 ? 0 : Math.round(((px - PAD.left) / plotW) * (dates.length - 1))
    setHover(Math.max(0, Math.min(dates.length - 1, i)))
  }

  // End labels: last value of each series, nudged apart so they don't collide.
  const ends = series
    .map((s) => {
      const last = [...s.values].reverse().find((v) => v !== null)
      return { s, v: last ?? 0, ly: y(last ?? 0) }
    })
    .sort((a, b) => a.ly - b.ly)
  for (let k = 1; k < ends.length; k++) if (ends[k].ly - ends[k - 1].ly < 12) ends[k].ly = ends[k - 1].ly + 12

  return (
    <div className="weight-chart">
      {!labelled && (
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.id} className="small">
              <svg width="14" height="8" aria-hidden>
                <line x1="0" y1="4" x2="14" y2="4" stroke={seriesColour(slotOf(s.id)).stroke} strokeWidth="2" strokeDasharray={seriesColour(slotOf(s.id)).dash} />
              </svg>{' '}
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div style={{ position: 'relative' }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          aria-label="Weight of each type over time"
          style={{ touchAction: 'pan-y', display: 'block' }}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        >
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className="chart-grid" />
              <text x={PAD.left - 4} y={y(t) + 4} textAnchor="end" className="chart-axis">
                {fmt(t)}
              </text>
            </g>
          ))}
          {xTicks.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'} className="chart-axis">
              {shortDate(dates[i])}
            </text>
          ))}
          {series.map((s) => {
            const c = seriesColour(slotOf(s.id))
            return <path key={s.id} d={path(s.values)} fill="none" stroke={c.stroke} strokeWidth="2" strokeDasharray={c.dash} strokeLinejoin="round" strokeLinecap="round" />
          })}
          {labelled &&
            ends.map(({ s, ly }) => (
              <text key={s.id} x={PAD.left + plotW + 6} y={ly + 4} className="chart-label">
                {s.name.length > 11 ? `${s.name.slice(0, 10)}…` : s.name}
              </text>
            ))}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} className="chart-crosshair" />
              {series.map((s) => {
                const v = s.values[hover]
                return v === null ? null : <circle key={s.id} cx={x(hover)} cy={y(v)} r="4" fill={seriesColour(slotOf(s.id)).stroke} className="chart-dot" />
              })}
            </g>
          )}
        </svg>
        {hover !== null && (
          <div className="chart-tip small">
            <div className="muted">{shortDate(dates[hover])}</div>
            {series.map((s) => {
              const v = s.values[hover]
              if (v === null) return null
              return (
                <div key={s.id} className="row" style={{ gap: 6 }}>
                  <svg width="12" height="8" aria-hidden>
                    <line x1="0" y1="4" x2="12" y2="4" stroke={seriesColour(slotOf(s.id)).stroke} strokeWidth="2" />
                  </svg>
                  <strong>{fmt(v)}</strong>
                  <span className="muted">{s.name}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <details className="small" style={{ marginTop: 8 }}>
        <summary>Show as Table</summary>
        <ChartTable dates={dates} series={series} />
      </details>
    </div>
  )
}

/** The same numbers as a table: every day for short ranges, every 7th day for long ones (and always the last). */
function ChartTable({ dates, series }: { dates: IsoDate[]; series: WeightSeries[] }) {
  const step = dates.length > 31 ? 7 : 1
  const rows: number[] = []
  for (let i = dates.length - 1; i >= 0; i -= step) rows.push(i)
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="scores">
        <thead>
          <tr>
            <th>Date</th>
            {series.map((s) => (
              <th key={s.id}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i}>
              <td>{shortDate(dates[i])}</td>
              {series.map((s) => (
                <td key={s.id}>{s.values[i] === null ? '–' : fmt(s.values[i]!)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
