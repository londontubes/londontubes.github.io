'use client'

import { useEffect, useState } from 'react'

export type StationSlugs = Record<string, string>

let slugsPromise: Promise<StationSlugs> | null = null

function loadStationSlugs(): Promise<StationSlugs> {
  if (!slugsPromise) {
    slugsPromise = fetch('/station-index.json')
      .then((response) => (response.ok ? (response.json() as Promise<StationSlugs>) : {}))
      .catch(() => ({}))
  }
  return slugsPromise
}

/** Station id -> /stations/<slug>/ slug. Empty until loaded, or if unavailable. */
export function useStationSlugs(): StationSlugs {
  const [slugs, setSlugs] = useState<StationSlugs>({})
  useEffect(() => {
    let cancelled = false
    void loadStationSlugs().then((loaded) => {
      if (!cancelled) setSlugs(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return slugs
}
