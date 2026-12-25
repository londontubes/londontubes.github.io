'use client'

import { useEffect, useState } from 'react'

import { trackEvent } from '@/app/lib/analytics'
import { readSavedStations, subscribeSavedStations, toggleSavedStation } from '@/app/lib/savedStations'

import styles from './StationLive.module.css'

export function SaveStationButton({ slug, name }: { slug: string; name: string }) {
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const sync = () => setSaved(readSavedStations().some((s) => s.slug === slug))
    sync()
    return subscribeSavedStations(sync)
  }, [slug])

  return (
    <button
      type="button"
      className={`${styles.save} ${saved ? styles.saved : ''}`}
      aria-pressed={saved}
      onClick={() => {
        const nowSaved = toggleSavedStation({ slug, name })
        setSaved(nowSaved)
        trackEvent({ action: nowSaved ? 'station_save' : 'station_unsave', category: 'retention', label: slug })
      }}
    >
      <span aria-hidden="true">{saved ? '★' : '☆'}</span> {saved ? 'Saved to My stations' : 'Save to My stations'}
    </button>
  )
}

export default SaveStationButton
