'use client'

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import type { Station, TransitLine } from '@/app/types/transit'
import type { SearchResult } from '@/app/lib/stationSearch'

interface NetworkControlsOptions {
  lines: TransitLine[]
  stations: Station[]
  setActiveLineCodes: Dispatch<SetStateAction<string[]>>
  setSelectedStation: Dispatch<SetStateAction<Station | null>>
}

/**
 * Shared by every map page: National Rail starts hidden behind a switch, and a
 * search pick puts the station (or line) on the map and focuses it.
 */
export function useNetworkControls({ lines, stations, setActiveLineCodes, setSelectedStation }: NetworkControlsOptions) {
  // National Rail operators stay off the map until asked for: most visitors
  // want the TfL network, and 18 operators bury it.
  const [showNationalRail, setShowNationalRail] = useState(false)
  const nationalRailCodes = useMemo(
    () => lines.filter((line) => line.mode === 'national-rail').map((line) => line.lineCode),
    [lines]
  )
  const hiddenLineCodes = useMemo(
    () => (showNationalRail ? [] : nationalRailCodes),
    [showNationalRail, nationalRailCodes]
  )
  const handleNationalRailChange = useCallback(
    (show: boolean) => {
      setShowNationalRail(show)
      if (!show) {
        const rail = new Set(nationalRailCodes)
        setActiveLineCodes((codes) => codes.filter((code) => !rail.has(code)))
      }
    },
    [nationalRailCodes, setActiveLineCodes]
  )
  const visibleCounts = useMemo(() => {
    const hidden = new Set(hiddenLineCodes)
    return {
      lines: lines.filter((line) => !hidden.has(line.lineCode)).length,
      stations: stations.filter((station) => station.lineCodes.some((code) => !hidden.has(code))).length,
    }
  }, [lines, stations, hiddenLineCodes])

  // A search pick may first need the filter changed so the station is on the
  // map. The map clears its selection whenever the filter changes, so select
  // the station one render later.
  const [focusStation, setFocusStation] = useState<{ stationId: string; nonce: number } | null>(null)
  const [pendingStation, setPendingStation] = useState<Station | null>(null)
  useEffect(() => {
    if (!pendingStation) return
    setSelectedStation(pendingStation)
    setFocusStation((previous) => ({ stationId: pendingStation.stationId, nonce: (previous?.nonce ?? 0) + 1 }))
    setPendingStation(null)
  }, [pendingStation, setSelectedStation])

  const handleSearchSelect = useCallback(
    (result: SearchResult) => {
      const rail = new Set(nationalRailCodes)
      if (result.kind === 'line') {
        if (rail.has(result.line.lineCode)) setShowNationalRail(true)
        setActiveLineCodes([result.line.lineCode])
        return
      }
      const { station } = result
      if (station.lineCodes.every((code) => rail.has(code))) setShowNationalRail(true)
      setActiveLineCodes((codes) =>
        codes.length === 0 || station.lineCodes.some((code) => codes.includes(code)) ? codes : []
      )
      setPendingStation(station)
    },
    [nationalRailCodes, setActiveLineCodes]
  )

  return { showNationalRail, hiddenLineCodes, handleNationalRailChange, visibleCounts, focusStation, handleSearchSelect }
}
