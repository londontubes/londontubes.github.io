'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

import { readSavedStations, subscribeSavedStations, type SavedStation } from '@/app/lib/savedStations'

import styles from './StationLive.module.css'

interface MyStationsProps {
  /** Show a short prompt when nothing is saved yet, instead of rendering nothing. */
  showEmptyHint?: boolean
}

export function MyStations({ showEmptyHint = false }: MyStationsProps) {
  const [stations, setStations] = useState<SavedStation[]>([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const sync = () => setStations(readSavedStations())
    sync()
    setReady(true)
    return subscribeSavedStations(sync)
  }, [])

  if (!ready) return null

  if (stations.length === 0) {
    return showEmptyHint ? (
      <p className={styles.hint}>
        Save your home, work or campus station from any <Link href="/stations/">station page</Link> and its live
        departures will be one tap away here.
      </p>
    ) : null
  }

  return (
    <nav className={styles.myStations} aria-label="My stations">
      <span className={styles.myLabel}>My stations</span>
      <ul className={styles.myList}>
        {stations.map((station) => (
          <li key={station.slug}>
            <Link href={`/stations/${station.slug}/`} className={styles.myChip}>
              <span aria-hidden="true">★</span> {station.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export default MyStations
