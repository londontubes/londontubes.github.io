'use client'

import { useEffect, useState } from 'react'

import { fetchDepartures, formatDue, type Departure } from '@/app/lib/tfl/arrivals'

import styles from './StationLive.module.css'

const REFRESH_MS = 30_000

/**
 * Next trains from this station. Renders nothing until TfL returns at least
 * one departure, so stations without live data (or closed lines) show no
 * empty box.
 */
export function LiveDepartures({ stationId, name }: { stationId: string; name: string }) {
  const [departures, setDepartures] = useState<Departure[]>([])
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    const load = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await fetchDepartures(stationId, controller.signal)
        if (!cancelled) {
          setDepartures(next)
          setUpdatedAt(new Date())
        }
      } catch {
        // Live data is a bonus; keep whatever is already on screen.
      }
    }

    void load()
    const timer = window.setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)

    return () => {
      cancelled = true
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [stationId])

  if (departures.length === 0) return null

  return (
    <section className={styles.panel} aria-label={`Live departures from ${name}`}>
      <h2 className={styles.heading}>
        <span className={styles.live}>Live</span> Next trains from {name}
      </h2>
      <table className={styles.table}>
        <thead>
          <tr><th scope="col">Line</th><th scope="col">To</th><th scope="col">Platform</th><th scope="col">Due</th></tr>
        </thead>
        <tbody>
          {departures.map((d) => (
            <tr key={d.id}>
              <td>{d.lineName}</td>
              <td>{d.destination}</td>
              <td>{d.platform}</td>
              <td className={styles.due}>{formatDue(d.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.note}>
        Live from TfL
        {updatedAt ? `, updated ${updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}
        . Refreshes every 30 seconds.
      </p>
    </section>
  )
}

export default LiveDepartures
