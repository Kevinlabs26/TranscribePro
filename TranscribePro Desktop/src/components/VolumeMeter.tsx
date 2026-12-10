import React, { useEffect, useRef } from 'react'
import type { Direction, WSEvent } from '../types'

interface VolumeMeterProps {
  direction: Direction
  active?: boolean
}

/** Imperative volume bar that updates DOM width directly so WS volume ticks never re-render parent React trees. */
export const VolumeMeter: React.FC<VolumeMeterProps> = React.memo(({ direction, active = true }) => {
  const barRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!active && barRef.current) {
      barRef.current.style.width = '0%'
    }
  }, [active])

  useEffect(() => {
    const onWsEvent = (event: Event) => {
      const ev = (event as CustomEvent<WSEvent>).detail
      const bar = barRef.current
      if (!bar || !ev) return
      if (ev.type === 'volume' && ev.data.direction === direction) {
        const pct = Math.min(100, Math.max(0, ev.data.value * 200))
        bar.style.width = `${pct}%`
      } else if (ev.type === 'status' && ev.data.direction === direction && !ev.data.running) {
        bar.style.width = '0%'
      }
    }
    window.addEventListener('transcribepro-ws', onWsEvent)
    return () => window.removeEventListener('transcribepro-ws', onWsEvent)
  }, [direction])

  return (
    <div className="ctrl-wave" aria-hidden="true">
      <div className="ctrl-wave-in" ref={barRef} style={{ width: '0%' }} />
    </div>
  )
})
