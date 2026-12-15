// A list you reorder by holding a row and dragging it (touch or mouse).
// A quick swipe still scrolls the page: dragging starts only after a steady hold.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

const HOLD_MS = 350
const MOVE_TOLERANCE = 8 // px of movement allowed during the hold before it counts as a scroll

interface Drag {
  index: number
  startY: number
  dy: number
  tops: number[] // row centres at drag start, page coordinates
  height: number
}

export function SortableList<T>({
  items,
  getId,
  onReorder,
  renderItem,
}: {
  items: T[]
  getId: (item: T) => string
  onReorder: (ids: string[]) => void
  renderItem: (item: T) => ReactNode
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  // The order just dropped, shown until the saved order comes back, so nothing jumps.
  // It is ignored as soon as the list from storage changes.
  const [optimistic, setOptimistic] = useState<{ ids: string[]; basedOn: string } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null)
  const justDragged = useRef(false)

  const ids = items.map(getId)
  const idsKey = ids.join(',')
  const ordered =
    optimistic && optimistic.basedOn === idsKey
      ? optimistic.ids.map((id) => items.find((it) => getId(it) === id)).filter((it): it is T => it !== undefined)
      : items

  // While dragging, stop the page from scrolling under the finger (needs a non-passive listener).
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const block = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])

  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }

  const targetIndex = (d: Drag) => {
    const centre = d.tops[d.index] + d.dy
    let to = d.index
    while (to < d.tops.length - 1 && centre > d.tops[to + 1]) to++
    while (to > 0 && centre < d.tops[to - 1]) to--
    return to
  }

  const onPointerDown = (index: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const row = e.currentTarget
    const pointerId = e.pointerId
    const startY = e.clientY
    cancelHold()
    hold.current = {
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        hold.current = null
        const rows = Array.from(listRef.current?.children ?? []) as HTMLElement[]
        const tops = rows.map((r) => {
          const rect = r.getBoundingClientRect()
          return rect.top + rect.height / 2
        })
        const d: Drag = { index, startY, dy: 0, tops, height: row.getBoundingClientRect().height }
        dragRef.current = d
        setDrag(d)
        try {
          row.setPointerCapture(pointerId)
        } catch {
          // The pointer already ended; the drag ends on the next up/cancel.
        }
        navigator.vibrate?.(20)
      }, HOLD_MS),
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hold.current) {
      if (Math.abs(e.clientX - hold.current.x) > MOVE_TOLERANCE || Math.abs(e.clientY - hold.current.y) > MOVE_TOLERANCE) {
        cancelHold() // it's a scroll, not a hold
      }
      return
    }
    const d = dragRef.current
    if (!d) return
    const next = { ...d, dy: e.clientY - d.startY }
    dragRef.current = next
    setDrag(next)
  }

  const finish = (commit: boolean) => {
    cancelHold()
    const d = dragRef.current
    dragRef.current = null
    setDrag(null)
    if (!d) return
    justDragged.current = true
    window.setTimeout(() => (justDragged.current = false), 0)
    const to = targetIndex(d)
    if (!commit || to === d.index) return
    const next = ordered.map(getId)
    const [moved] = next.splice(d.index, 1)
    next.splice(to, 0, moved)
    setOptimistic({ ids: next, basedOn: idsKey })
    onReorder(next)
  }

  const to = drag ? targetIndex(drag) : -1
  const shiftFor = (i: number) => {
    if (!drag || i === drag.index) return 0
    if (drag.index < to && i > drag.index && i <= to) return -drag.height
    if (drag.index > to && i < drag.index && i >= to) return drag.height
    return 0
  }

  return (
    <div ref={listRef} className="sortable">
      {ordered.map((item, i) => {
        const dragging = drag?.index === i
        return (
          <div
            key={getId(item)}
            className={`sortable-row${dragging ? ' dragging' : ''}${drag ? ' sorting' : ''}`}
            style={{ transform: `translateY(${dragging ? drag.dy : shiftFor(i)}px)` }}
            onPointerDown={onPointerDown(i)}
            onPointerMove={onPointerMove}
            onPointerUp={() => finish(true)}
            onPointerCancel={() => finish(false)}
            onContextMenu={(e) => e.preventDefault()}
            onClickCapture={(e) => {
              if (justDragged.current) e.stopPropagation()
            }}
          >
            {renderItem(item)}
          </div>
        )
      })}
    </div>
  )
}
