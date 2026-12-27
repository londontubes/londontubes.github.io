'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MutableRefObject, ReactNode } from 'react'
import { MapContainer, TileLayer, Polyline, CircleMarker, Popup, useMap, useMapEvents, Marker, Tooltip } from 'react-leaflet'
import ScrollZoomGuard from './ScrollZoomGuard'
import { trackStationSelect, trackMapZoom, trackZooplaClick, trackRightmoveClick, trackAmberClick } from '@/app/lib/analytics'
import L from 'leaflet'
import type { StationPropertySummary } from '@/app/types/property'
import type { Station, TransitLine } from '@/app/types/transit'
import type { UniversitiesDataset } from '@/app/types/university'
import type { TravelTimeResult } from '@/app/lib/map/travelTime'
import { calculateDistance, WALK_SPEED_MPH, WALK_OVERHEAD_MINUTES, WALK_ROUTE_FACTOR } from '@/app/lib/map/proximity'
import { stationMarkerAriaLabel } from '@/app/lib/a11y'
import { getStaticTubeJourney } from '@/app/lib/map/staticTubeTimes'
import { cleanStationName } from '@/app/lib/stationName'
import { useStationSlugs } from '@/app/lib/useStationSlugs'
import { formatCompactPounds, formatRentPcmLabel } from '@/app/lib/property/rightmoveStationPrices'
import {
  buildRightmoveStationBuyUrls,
  buildRightmoveStationUrls,
  buildZooplaStationBuyUrl,
  buildZooplaStationUrl,
  shortRightmoveLabel,
} from '@/app/lib/map/propertySearch'

const LONDON_CENTER: [number, number] = [51.5074, -0.1278]
const DEFAULT_ZOOM = 11
// Below this zoom, National Rail-only station markers are hidden unless one
// of their lines is selected (their lines are still drawn).
const NATIONAL_RAIL_MARKER_MIN_ZOOM = 11
// Station names are drawn beside their markers from this zoom.
// Great Britain, with a margin: National Rail routes run as far as Scotland and Cornwall.
const MIN_ZOOM = 6
const MAX_BOUNDS: [[number, number], [number, number]] = [[48.5, -10.5], [60.5, 5]]
const STATION_LABEL_MIN_ZOOM = 14
// Smallest tap target for a station marker, however small its dot is drawn.
const MIN_MARKER_HIT_PX = 24

// Dot radius on the plain network map: small when zoomed out so central
// London stays readable, growing as you zoom in.
function networkMarkerRadius(zoom: number): number {
  if (zoom <= 10) return 3
  if (zoom >= 15) return 9
  return [4, 5, 6, 7][Math.round(zoom) - 11] ?? 4
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function getContrastTextColor(backgroundColor: string) {
  const normalized = backgroundColor.trim().replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return '#ffffff'
  }

  const r = parseInt(normalized.slice(0, 2), 16)
  const g = parseInt(normalized.slice(2, 4), 16)
  const b = parseInt(normalized.slice(4, 6), 16)
  const brightness = (r * 299 + g * 587 + b * 114) / 1000

  return brightness > 150 ? '#111827' : '#ffffff'
}

// Per-university Amber affiliate URLs (set in environment variables)
const AMBER_URLS: Record<string, string | undefined> = {
  UCL: process.env.NEXT_PUBLIC_AMBER_UCL_AFFILIATE_URL,
  IMPERIAL: process.env.NEXT_PUBLIC_AMBER_IMPERIAL_AFFILIATE_URL,
  LSE: process.env.NEXT_PUBLIC_AMBER_LSE_AFFILIATE_URL,
  KINGS: process.env.NEXT_PUBLIC_AMBER_KINGS_AFFILIATE_URL,
  QMUL: process.env.NEXT_PUBLIC_AMBER_QMUL_AFFILIATE_URL,
  CITY: process.env.NEXT_PUBLIC_AMBER_CITY_AFFILIATE_URL,
  SOAS: process.env.NEXT_PUBLIC_AMBER_SOAS_AFFILIATE_URL,
  WESTMINSTER: process.env.NEXT_PUBLIC_AMBER_WESTMINSTER_AFFILIATE_URL,
}

export type MapStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface MapCanvasProps {
  lines: TransitLine[]
  stations: Station[]
  activeLineCodes: string[]
  selectedStation: Station | null
  onStationSelect: (station: Station | null) => void
  lineLabels: Record<string, string>
  onStatusChange?: (status: MapStatus) => void
  universities?: UniversitiesDataset
  universityMode?: boolean
  selectedUniversityId?: string | null
  onUniversityClick?: (universityId: string) => void
  travelTimeResults?: TravelTimeResult[]
  filterMode?: 'radius' | 'time'
  filteredStationIds?: string[]
  radiusMiles?: number
  campusCoordinates?: [number, number] // [lng, lat] of selected campus
  purpleStationIds?: string[] // multi-source tube-time reachable (layered over walk mode)
  purpleReachInfo?: Record<string, { originStationId: string; minutes: number }>
  stationPropertySummaries?: Record<string, StationPropertySummary>
  renderStationCardContent?: (station: Station) => ReactNode
  /** Lines left off the map entirely, with any station served only by them. */
  hiddenLineCodes?: string[]
  /** Pan to this station; change `nonce` to repeat for the same station. */
  focusStation?: { stationId: string; nonce: number } | null
}

// Helper functions
function stationVisible(
  station: Station,
  active: Set<string> | null,
  filteredIds: Set<string> | null,
  purpleIds: Set<string> | null
): boolean {
  // If we have any layered proximity sets (green or purple), show union of both
  const hasLayering = (filteredIds && filteredIds.size > 0) || (purpleIds && purpleIds.size > 0)
  const matchesLineFilter = !active || station.lineCodes.some(code => active.has(code))
  if (hasLayering) {
    return matchesLineFilter && !!(filteredIds?.has(station.stationId) || purpleIds?.has(station.stationId))
  }
  // Otherwise default to line activation visibility (or all when no filter)
  return matchesLineFilter
}

// Component to handle map events
function MapEventHandler({
  onMapClick,
  selectedUniversityId,
}: {
  onMapClick: () => void
  selectedUniversityId: string | null
}) {
  useMapEvents({
    click: () => {
      if (!selectedUniversityId) {
        onMapClick()
      }
    },
  })
  return null
}

// Component to manage university center and zoom
function UniversityFocusHandler({
  selectedUniversityId,
  universities,
}: {
  selectedUniversityId: string | null
  universities?: UniversitiesDataset
}) {
  const map = useMap()

  useEffect(() => {
    if (selectedUniversityId && universities) {
      const uni = universities.features.find((u) => u.properties.universityId === selectedUniversityId)
      if (uni) {
        map.setView([uni.geometry.coordinates[1], uni.geometry.coordinates[0]], 13, {
          animate: true,
        })
      }
    }
  }, [selectedUniversityId, universities, map])

  return null
}

type HoverPreviewStatus = 'idle' | 'ready' | 'error'

interface HoverJourneyPreview {
  totalMinutes: number | null
  durationSource: 'static' | 'unavailable'
  notice?: string
  fetchingLive: false
  source?: string
}

function useHoverJourneyPreview(
  origin: Station | null,
  target: Station | null,
  journeyCache: MutableRefObject<Map<string, HoverJourneyPreview>>
): { preview: HoverJourneyPreview | null; status: HoverPreviewStatus } {
  return useMemo(() => {
    if (!origin || !target || origin.stationId === target.stationId) {
      return { preview: null, status: origin && target ? 'ready' : 'idle' }
    }
    const cacheKey = `${origin.stationId}->${target.stationId}`
    const cached = journeyCache.current.get(cacheKey)
    if (cached) {
      return {
        preview: cached,
        status: cached.totalMinutes !== null ? 'ready' : 'error',
      }
    }

    const journey = getStaticTubeJourney(origin.stationId, target.stationId)
    let preview: HoverJourneyPreview
    let status: HoverPreviewStatus

    if (journey) {
      preview = {
        totalMinutes: journey.minutes,
        durationSource: 'static',
        fetchingLive: false,
        notice: journey.source ? `Source: ${journey.source}` : undefined,
        source: journey.source,
      }
      status = 'ready'
    } else {
      preview = {
        totalMinutes: null,
        durationSource: 'unavailable',
        fetchingLive: false,
        notice: 'Static tube time unavailable.',
      }
      status = 'error'
    }

    journeyCache.current.set(cacheKey, preview)
    return { preview, status }
  }, [origin, target, journeyCache])
}

interface StationCardContentProps {
  station: Station
  lineLabels: Record<string, string>
  lineColorMap: Record<string, string>
  includePurpleDetails: boolean
  isFiltered?: boolean
  isPurple: boolean
  purpleReachInfo?: Record<string, { originStationId: string; minutes: number }>
  selectedStation: Station | null
  showHoverJourney: boolean
  lines: TransitLine[]
  stations: Station[]
  journeyCache: MutableRefObject<Map<string, HoverJourneyPreview>>
  stationSlug?: string
  amberUrl?: string
  universityName?: string
  propertySummary?: StationPropertySummary
}

type PurplePropertySearchPanel = 'rent' | 'sale' | null

interface PurplePropertySearchAction {
  key: string
  label: string
  url: string
  partner: 'zoopla' | 'rightmove'
  placement: string
}

function PurplePropertySearchActions({
  stationName,
  revenueIntentSegment,
  actions,
}: {
  stationName: string
  revenueIntentSegment: string
  actions: PurplePropertySearchAction[]
}) {
  if (actions.length === 0) {
    return (
      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '8px' }}>
        No property portal link available for this station yet.
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
      {actions.map((action) => (
        <a
          key={action.key}
          href={action.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            if (action.partner === 'zoopla') {
              trackZooplaClick(stationName, {
                placement: action.placement,
                intentSegment: revenueIntentSegment,
                href: action.url,
              })
              return
            }

            trackRightmoveClick(stationName, {
              placement: action.placement,
              intentSegment: revenueIntentSegment,
              href: action.url,
            })
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '34px',
            padding: '8px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 700,
            letterSpacing: '0.01em',
            textDecoration: 'none',
            background: action.partner === 'zoopla' ? '#6f2cff' : '#00deb6',
            color: action.partner === 'zoopla' ? '#ffffff' : '#05231d',
          }}
        >
          {action.label}
        </a>
      ))}
    </div>
  )
}

function StationCardContent({
  station,
  lineLabels,
  lineColorMap,
  includePurpleDetails,
  isFiltered = false,
  isPurple,
  purpleReachInfo,
  selectedStation,
  showHoverJourney,
  lines,
  stations,
  journeyCache,
  stationSlug,
  amberUrl,
  universityName,
  propertySummary,
}: StationCardContentProps) {
  const [openPropertyPanel, setOpenPropertyPanel] = useState<PurplePropertySearchPanel>(null)
  const showInlinePropertyMetrics = isPurple || isFiltered
  const metricPanelTone = isPurple
    ? {
        panelBackground: '#f5f3ff',
        panelBorder: '#ddd6fe',
        buttonBorder: '#ddd6fe',
        rentAccent: '#6d28d9',
        saleAccent: '#047857',
        placementPrefix: 'station-purple',
      }
    : {
        panelBackground: '#f0fdf4',
        panelBorder: '#bbf7d0',
        buttonBorder: '#bbf7d0',
        rentAccent: '#166534',
        saleAccent: '#047857',
        placementPrefix: 'station-green',
      }
  const { preview } = useHoverJourneyPreview(
    selectedStation,
    showHoverJourney ? station : null,
    journeyCache
  )

  const formatMinutes = (value: number | null) => {
    if (value === null || value === undefined) return 'N/A'
    const rounded = Math.round(value * 10) / 10
    return Number.isInteger(rounded) ? `${rounded} min${rounded === 1 ? '' : 's'}` : `${rounded.toFixed(1)} mins`
  }

  const purpleOriginInfo = isPurple && purpleReachInfo ? purpleReachInfo[station.stationId] : null
  const purpleOriginStation = purpleOriginInfo ? stations.find(s => s.stationId === purpleOriginInfo.originStationId) : null
  const purpleOriginName = purpleOriginStation?.displayName || purpleOriginInfo?.originStationId || null
  const ensureStationSuffix = (name: string) => {
    const trimmed = name.trim()
    return trimmed.toLowerCase().endsWith(' station') ? trimmed : `${trimmed} station`
  }
  const purpleOriginLabel = purpleOriginName ? ensureStationSuffix(purpleOriginName) : null
  const purpleStaticLabel = purpleOriginInfo && typeof purpleOriginInfo.minutes === 'number' && purpleOriginInfo.minutes > 0
    ? formatMinutes(purpleOriginInfo.minutes)
    : null
  const purpleDirectLineCode = purpleOriginStation
    ? purpleOriginStation.lineCodes.find((code) => station.lineCodes.includes(code)) ?? null
    : null
  const shouldShowPurpleViaLabel = station.lineCodes.length > 1
  const purpleDirectLineLabel = purpleDirectLineCode ? lineLabels[purpleDirectLineCode] ?? purpleDirectLineCode : null
  const purpleViaLabel = shouldShowPurpleViaLabel && purpleDirectLineLabel
    ? purpleDirectLineLabel.replace(/\s+line$/i, '')
    : null
  const purpleViaColor = purpleDirectLineCode ? lineColorMap[purpleDirectLineCode] ?? '#6d28d9' : '#6d28d9'
  const purpleViaTextColor = getContrastTextColor(purpleViaColor)

  const summaryText = (() => {
    if (!showHoverJourney || !selectedStation) return ''
    if (!preview) return ''
    if (preview.totalMinutes !== null) {
      return `Static ${formatMinutes(preview.totalMinutes)} from ${selectedStation.displayName} to ${station.displayName}.`
    }
    return preview.notice
      ? `${preview.notice} (${selectedStation.displayName} to ${station.displayName}).`
      : `Static tube time unavailable from ${selectedStation.displayName} to ${station.displayName}.`
  })()

  const travelMinutesLabel = (() => {
    if (!showHoverJourney || !selectedStation) return null
    if (!preview) return null
    if (preview.totalMinutes === null) return preview.notice ?? 'Unavailable'
    return formatMinutes(preview.totalMinutes)
  })()

  const cardTitle = travelMinutesLabel ? `${station.displayName} (${travelMinutesLabel})` : station.displayName
  const zooplaUrl = useMemo(() => buildZooplaStationUrl(station), [station])
  const rightmoveLinks = useMemo(() => buildRightmoveStationUrls(station), [station])
  const zooplaBuyUrl = useMemo(() => buildZooplaStationBuyUrl(station), [station])
  const rightmoveBuyLinks = useMemo(() => buildRightmoveStationBuyUrls(station), [station])
  const hasPropertyCallToAction = Boolean(
    zooplaUrl
    || rightmoveLinks.length > 0
    || zooplaBuyUrl
    || rightmoveBuyLinks.length > 0
  )
  const hasCallToAction = Boolean(hasPropertyCallToAction || amberUrl)
  const revenueIntentSegment = universityName ? 'student-housing' : 'commuter-rentals'

  // One row per intent ("Rent", "Buy"), each with Zoopla then Rightmove.
  // Stations with two Rightmove locations (e.g. West Hampstead and West
  // Hampstead Thameslink) get "Rightmove · Thameslink" for the second.
  const renderPropertyRow = (
    intent: 'Rent' | 'Buy',
    zoopla: string | null,
    rightmove: { label: string; url: string }[],
    placement: string
  ) => {
    if (!zoopla && rightmove.length === 0) return null
    const buttonStyle = (background: string, color: string): CSSProperties => ({
      background,
      color,
      borderRadius: '6px',
      padding: '6px 10px',
      fontSize: '13px',
      fontWeight: 600,
      lineHeight: 1.2,
      textDecoration: 'none',
      display: 'inline-block',
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    })
    const suffix = intent === 'Buy' ? ': buy' : ''
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '2.4rem 1fr', alignItems: 'start', columnGap: '6px' }}>
        <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569', paddingTop: '7px' }}>{intent}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {zoopla && (
          <a
            href={zoopla}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Zoopla: homes to ${intent === 'Rent' ? 'rent' : 'buy'} near ${station.displayName}`}
            onClick={() =>
              trackZooplaClick(`${station.displayName}${suffix}`, {
                placement,
                intentSegment: revenueIntentSegment,
                href: zoopla,
              })
            }
            style={buttonStyle('#6f2cff', '#ffffff')}
          >
            Zoopla
          </a>
        )}
        {rightmove.map((link) => {
          const label = shortRightmoveLabel(link.label, station.displayName)
          return (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${label}: homes to ${intent === 'Rent' ? 'rent' : 'buy'} near ${station.displayName}`}
              onClick={() =>
                trackRightmoveClick(`${station.displayName}: ${link.label}${suffix}`, {
                  placement,
                  intentSegment: revenueIntentSegment,
                  href: link.url,
                })
              }
              style={buttonStyle('#00deb6', '#05231d')}
            >
              {label}
            </a>
          )
        })}
        </div>
      </div>
    )
  }

  const rentActions = useMemo<PurplePropertySearchAction[]>(() => {
    const actions: PurplePropertySearchAction[] = []

    if (zooplaUrl) {
      actions.push({
        key: 'purple-rent-zoopla',
        label: 'Zoopla',
        url: zooplaUrl,
        partner: 'zoopla',
        placement: `${metricPanelTone.placementPrefix}-rent`,
      })
    }

    rightmoveLinks.forEach((link, index) => {
      actions.push({
        key: `purple-rent-rightmove-${index}`,
        label: shortRightmoveLabel(link.label, station.displayName),
        url: link.url,
        partner: 'rightmove',
        placement: `${metricPanelTone.placementPrefix}-rent`,
      })
    })

    return actions
  }, [metricPanelTone.placementPrefix, rightmoveLinks, zooplaUrl, station.displayName])

  const saleActions = useMemo<PurplePropertySearchAction[]>(() => {
    const actions: PurplePropertySearchAction[] = []

    if (zooplaBuyUrl) {
      actions.push({
        key: 'purple-sale-zoopla',
        label: 'Zoopla',
        url: zooplaBuyUrl,
        partner: 'zoopla',
        placement: `${metricPanelTone.placementPrefix}-sale`,
      })
    }

    rightmoveBuyLinks.forEach((link, index) => {
      actions.push({
        key: `purple-sale-rightmove-${index}`,
        label: shortRightmoveLabel(link.label, station.displayName),
        url: link.url,
        partner: 'rightmove',
        placement: `${metricPanelTone.placementPrefix}-sale`,
      })
    })

    return actions
  }, [metricPanelTone.placementPrefix, rightmoveBuyLinks, zooplaBuyUrl, station.displayName])

  const renderPurpleMetricCard = ({
    panel,
    label,
    value,
    description,
    accentColor,
    actions,
  }: {
    panel: Exclude<PurplePropertySearchPanel, null>
    label: string
    value: string
    description: string
    accentColor: string
    actions: PurplePropertySearchAction[]
  }) => (
    <div>
      <button
        type="button"
        onClick={() => setOpenPropertyPanel((current) => (current === panel ? null : panel))}
        aria-expanded={openPropertyPanel === panel}
        style={{
          width: '100%',
          textAlign: 'left',
          marginTop: '8px',
          padding: '10px 12px',
          borderRadius: '8px',
          background: '#ffffff',
          border: `1px solid ${metricPanelTone.buttonBorder}`,
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: accentColor }}>
            {label}
          </div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569' }}>
            {openPropertyPanel === panel ? 'Hide links' : 'Search links'}
          </div>
        </div>
        <div style={{ marginTop: '4px', fontSize: '16px', fontWeight: 700, color: '#111827' }}>
          {value}
        </div>
        <div style={{ marginTop: '4px', fontSize: '12px', color: '#4b5563' }}>
          {description}
        </div>
      </button>
      {openPropertyPanel === panel && (
        <PurplePropertySearchActions
          stationName={station.displayName}
          revenueIntentSegment={revenueIntentSegment}
          actions={actions}
        />
      )}
    </div>
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const region = document.getElementById('live-region')
    if (!region) return
    if (!showHoverJourney || !summaryText) {
      region.textContent = ''
      return
    }
    region.textContent = summaryText
  }, [showHoverJourney, summaryText])

  return (
    <div
      className="station-hover-card"
      style={{
        minWidth: '220px',
        padding: '10px 12px',
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.22)',
        border: '1px solid rgba(15, 23, 42, 0.08)',
        color: '#1f2937',
      }}
    >
      <h3 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 'bold', color: '#0f172a' }}>
        {cardTitle}
      </h3>
      <div style={{ fontSize: '14px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {station.lineCodes.map(code => (
          <span
            key={code}
            style={{
              display: 'inline-block',
              padding: '4px 10px',
              backgroundColor: lineColorMap[code] || '#0066cc',
              color: 'white',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            {lineLabels[code] || code}
          </span>
        ))}
      </div>
      {isPurple && purpleOriginInfo && purpleOriginName && (
        <p
          style={{
            fontSize: '12px',
            lineHeight: '1.4',
            color: '#374151',
            margin: '10px 0 0 0',
          }}
        >
          <span>
            {purpleStaticLabel ? `${purpleStaticLabel} from ${purpleOriginLabel}` : `From ${purpleOriginLabel}`}
          </span>
          {purpleViaLabel && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                marginLeft: '6px',
              }}
            >
              <span>via</span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  minHeight: '22px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: purpleViaColor,
                  color: purpleViaTextColor,
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                {purpleViaLabel}
              </span>
            </span>
          )}
        </p>
      )}
      {includePurpleDetails && isPurple && purpleReachInfo && purpleReachInfo[station.stationId] && (
        <div style={{ marginTop: '10px' }}>
          <PurpleTubeTime
            originId={purpleReachInfo[station.stationId].originStationId}
            targetId={station.stationId}
            stations={stations}
            lines={lines}
          />
        </div>
      )}
      {showInlinePropertyMetrics && (
        <div
          style={{
            marginTop: '10px',
            padding: '10px 12px',
            borderRadius: '8px',
            background: metricPanelTone.panelBackground,
            border: `1px solid ${metricPanelTone.panelBorder}`,
          }}
        >
          {renderPurpleMetricCard({
            panel: 'rent',
            label: 'Median rent',
            value: formatRentPcmLabel(propertySummary?.medianRentPcm ?? null),
            description: propertySummary && propertySummary.rentListingCount > 0
              ? `${propertySummary.rentListingCount} rental listing${propertySummary.rentListingCount === 1 ? '' : 's'} within 0.5 miles`
              : 'No rental listings sampled within 0.5 miles',
            accentColor: metricPanelTone.rentAccent,
            actions: rentActions,
          })}
          {renderPurpleMetricCard({
            panel: 'sale',
            label: 'Median sale',
            value: formatCompactPounds(propertySummary?.medianSalePrice ?? null),
            description: propertySummary && propertySummary.saleListingCount > 0
              ? `${propertySummary.saleListingCount} sale listing${propertySummary.saleListingCount === 1 ? '' : 's'} within 0.5 miles`
              : 'No sale listings sampled within 0.5 miles',
            accentColor: metricPanelTone.saleAccent,
            actions: saleActions,
          })}
        </div>
      )}
      {stationSlug && (
        <a
          href={`/stations/${stationSlug}/`}
          className="station-card-details-link"
          style={{
            display: 'block',
            marginTop: '10px',
            padding: '8px 10px',
            borderRadius: '6px',
            background: '#0f172a',
            color: '#ffffff',
            fontSize: '13px',
            fontWeight: 600,
            textAlign: 'center',
            textDecoration: 'none',
          }}
        >
          Station details: next stops, facilities, buses
        </a>
      )}
      {hasCallToAction && (
        <div style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {!showInlinePropertyMetrics && hasPropertyCallToAction && (
            <div style={{ display: 'grid', gap: '6px', width: '100%' }}>
              {renderPropertyRow('Rent', zooplaUrl, rightmoveLinks, 'station-popup')}
              {renderPropertyRow('Buy', zooplaBuyUrl, rightmoveBuyLinks, 'station-popup-buy')}
            </div>
          )}
          {amberUrl && (
            <a
              href={amberUrl}
              target="_blank"
              rel="noopener noreferrer nofollow sponsored"
              onClick={() =>
                trackAmberClick(universityName ?? 'station-popup', {
                  placement: 'station-popup',
                  intentSegment: revenueIntentSegment,
                  href: amberUrl,
                })
              }
              style={{
                background: '#7c3aed',
                color: 'white',
                borderRadius: '4px',
                padding: '6px 10px',
                fontSize: '13px',
                textDecoration: 'none',
                display: 'inline-block',
                cursor: 'pointer',
              }}
            >
              {universityName ? `Rooms near ${universityName}` : 'Student rooms'}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

function StationMarkers({
  stations,
  activeSet,
  filteredStationSet,
  selectedStation,
  onStationSelect,
  lineLabels,
  lines,
  filterMode,
  purpleStationSet,
  universityMode,
  purpleReachInfo,
  selectedStationVisible,
  selectedUniversityId,
  universityDisplayName,
  renderStationCardContent,
  stationPropertySummaries,
  stationSlugs,
}: {
  stationSlugs: Record<string, string>
  stations: Station[]
  activeSet: Set<string> | null
  filteredStationSet: Set<string> | null
  selectedStation: Station | null
  onStationSelect: (station: Station | null) => void
  travelTimeResults?: TravelTimeResult[]
  filterMode?: 'radius' | 'time'
  lineLabels: Record<string, string>
  lines: TransitLine[]
  purpleStationSet: Set<string> | null
  universityMode?: boolean
  purpleReachInfo?: Record<string, { originStationId: string; minutes: number }>
  selectedStationVisible: boolean
  selectedUniversityId?: string | null
  universityDisplayName?: string
  renderStationCardContent?: (station: Station) => ReactNode
  stationPropertySummaries?: Record<string, StationPropertySummary>
}) {
  const map = useMap()
  const [zoomLevel, setZoomLevel] = useState(map.getZoom())
  const journeyCache = useRef<Map<string, HoverJourneyPreview>>(new Map())

  // Subscribe to zoom changes to recompute marker sizes
  useEffect(() => {
    const handler = () => setZoomLevel(map.getZoom())
    map.on('zoomend', handler)
    return () => {
      map.off('zoomend', handler)
    }
  }, [map])

  // Scale factor: linear relative to DEFAULT_ZOOM, clamped for usability
  const scale = useMemo(() => {
    const raw = 1 + (zoomLevel - DEFAULT_ZOOM) * 0.12 // ~12% size change per zoom step
    return Math.min(2.4, Math.max(0.5, raw))
  }, [zoomLevel])
  // Create a map of line code to brand color
  const lineColorMap = useMemo(() => {
    const map: Record<string, string> = {}
    lines.forEach(line => {
      map[line.lineCode] = line.brandColor
    })
    return map
  }, [lines])

  // Track popup opens (station selection)
  useEffect(() => {
    if (selectedStation) {
      trackStationSelect(selectedStation.stationId)
    }
  }, [selectedStation])

  // With National Rail the network has ~1,700 stations, so only draw markers
  // inside (a padded) viewport, and hide National Rail-only stations when
  // zoomed out unless one of their lines is selected.
  const [viewBounds, setViewBounds] = useState(() => map.getBounds().pad(0.25))
  useEffect(() => {
    const handler = () => setViewBounds(map.getBounds().pad(0.25))
    map.on('moveend', handler)
    map.on('zoomend', handler)
    return () => {
      map.off('moveend', handler)
      map.off('zoomend', handler)
    }
  }, [map])
  const nationalRailCodes = useMemo(
    () => new Set(lines.filter(l => l.mode === 'national-rail').map(l => l.lineCode)),
    [lines]
  )
  const isHiddenRailOnlyStation = (station: Station) => {
    if (zoomLevel >= NATIONAL_RAIL_MARKER_MIN_ZOOM) return false
    if (!station.lineCodes.every(code => nationalRailCodes.has(code))) return false
    return !station.lineCodes.some(code => activeSet?.has(code))
  }

  const visibleStations = stations.filter(s => {
    if (!stationVisible(s, activeSet, filteredStationSet, purpleStationSet)) return false
    if (selectedStation?.stationId === s.stationId) return true
    if (isHiddenRailOnlyStation(s)) return false
    return viewBounds.contains([s.position.coordinates[1], s.position.coordinates[0]])
  })

  // Open the card for a newly selected station (a click on its marker, or a
  // pick from the station search), once: closing it must not reopen it.
  const popupOpenedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedStation) popupOpenedFor.current = null
  }, [selectedStation])
  const openPopupOnce = (stationId: string) => (marker: L.Marker | null) => {
    if (!marker || popupOpenedFor.current === stationId) return
    popupOpenedFor.current = stationId
    window.setTimeout(() => marker.openPopup(), 0)
  }

  // Build simple circular icon (white default)
  const buildStationIcon = (
    station: Station,
    radius: number,
    isSelected: boolean,
    fillColor: string,
    emphasis: 'normal' | 'green' | 'purple',
    nameLabel: string | null = null
  ) => {
    const diameter = radius * 2
    const hit = Math.max(diameter, MIN_MARKER_HIT_PX)
    const borderWidth = Math.max(2, Math.round(radius * 0.35))
    const label = stationMarkerAriaLabel(station)
    let borderColor = '#0f172a'
    if (emphasis === 'green') borderColor = '#2e7d32'
    if (emphasis === 'purple') borderColor = '#5e35b1'
    if (isSelected) borderColor = '#1d4ed8'
    const boxShadow = isSelected ? '0 0 10px rgba(29, 78, 216, 0.45)' : '0 2px 6px rgba(15, 23, 42, 0.22)'
    // The wrapper is the tap target; the dot is centred inside it.
    const html = `
      <div style="width:${hit}px;height:${hit}px;display:flex;align-items:center;justify-content:center;position:relative;">
        <div
          class="station-circle-icon"
          aria-label="${label}"
          style="box-sizing:border-box;width:${diameter}px;height:${diameter}px;border-radius:50%;background:${fillColor};border:${borderWidth}px solid ${borderColor};box-shadow:${boxShadow};"
        ></div>
        ${nameLabel ? `<span class="station-name-label" aria-hidden="true" style="left:${hit / 2 + radius + 4}px;">${escapeHtml(nameLabel)}</span>` : ''}
      </div>`
    return L.divIcon({
      html,
      className: 'station-circle-icon-wrapper',
      iconSize: [hit, hit],
      iconAnchor: [hit / 2, hit / 2],
      popupAnchor: [0, -radius],
      tooltipAnchor: [0, -radius * 0.7],
    })
  }


  return (
    <>
      {visibleStations.map(station => {
        const isSelected = selectedStation?.stationId === station.stationId
        const isFiltered = filteredStationSet?.has(station.stationId)
        const isPurple = !!(filterMode === 'radius' && purpleStationSet?.has(station.stationId) && !isFiltered)

        // Enlarged base radii integrating previous size increase request
        let color = '#FFFFFF'
        let baseRadius = 9 // default
        if (filterMode === 'radius') {
          if (isFiltered) {
            color = '#4CAF50'
            baseRadius = 10 // filtered (green) slightly larger
          } else if (isPurple) {
            color = '#7e57c2'
            baseRadius = 9 // purple same as default
          } else {
            color = universityMode ? '#FFFFFF' : '#333333'
            baseRadius = 7 // inactive within radius context
          }
        } else if (filterMode === 'time' && filteredStationSet) {
          if (!isFiltered) {
            color = '#333333'
            baseRadius = 7
          }
        } else if (!isFiltered && filteredStationSet) {
          // fallback for non-time non-radius modes
          color = '#333333'
          baseRadius = 7
        }
        if (isSelected) {
          color = '#0066cc'
          baseRadius = 12 // selected larger
        }

        // The plain network map (no walk/time filter): small dots that grow
        // with zoom, interchanges a little larger, names once zoomed in.
        const isPlainNetwork = !filterMode && !filteredStationSet
        const radius = isPlainNetwork && !isSelected
          ? networkMarkerRadius(zoomLevel) + (station.isInterchange ? 2 : 0)
          : Math.round(baseRadius * scale)
        const icon = buildStationIcon(
          station,
          radius,
          isSelected,
            color,
          isFiltered ? 'green' : isPurple ? 'purple' : 'normal',
          isPlainNetwork && zoomLevel >= STATION_LABEL_MIN_ZOOM ? cleanStationName(station.displayName) : null
        )
        const amberUrl = universityMode && selectedUniversityId
          ? AMBER_URLS[selectedUniversityId]
          : undefined
        const renderStationCard = () => {
          if (renderStationCardContent) {
            return renderStationCardContent(station)
          }

          return (
            <StationCardContent
              station={station}
              lineLabels={lineLabels}
              lineColorMap={lineColorMap}
              includePurpleDetails={false}
              isFiltered={!!isFiltered}
              isPurple={isPurple}
              purpleReachInfo={purpleReachInfo}
              selectedStation={selectedStation}
              showHoverJourney={!!selectedStation && selectedStationVisible && selectedStation.stationId !== station.stationId}
              lines={lines}
              stations={stations}
              journeyCache={journeyCache}
              stationSlug={stationSlugs[station.stationId]}
              amberUrl={amberUrl}
              universityName={universityDisplayName}
              propertySummary={stationPropertySummaries?.[station.stationId]}
            />
          )
        }
        return (
          <Marker
            key={station.stationId}
            position={[station.position.coordinates[1], station.position.coordinates[0]]}
            icon={icon}
            ref={isSelected ? openPopupOnce(station.stationId) : undefined}
            eventHandlers={{
              click: (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e)
                onStationSelect(station)
              },
            }}
          >
            {!isSelected && (
              <Tooltip
                direction="top"
                offset={[0, -radius]}
                opacity={1}
                className="station-hover-tooltip"
                interactive
              >
                {renderStationCard()}
              </Tooltip>
            )}
            {isSelected && (
              <Popup
                offset={[0, -radius]}
                className={renderStationCardContent ? 'station-card-popup' : undefined}
                closeButton={true}
                autoClose={false}
                closeOnClick={false}
              >
                {renderStationCard()}
              </Popup>
            )}
          </Marker>
        )
      })}
    </>
  )
}

function PurpleTubeTime({ originId, targetId, stations, lines }: { originId: string; targetId: string; stations: Station[]; lines: TransitLine[] }) {
  const staticJourney = useMemo(() => getStaticTubeJourney(originId, targetId), [originId, targetId])

  const originStation = stations.find(s => s.stationId === originId)
  const originName = originStation?.displayName || originId
  const targetStation = stations.find(s => s.stationId === targetId)
  const sharedLines = originStation && targetStation ? originStation.lineCodes.filter(c => targetStation.lineCodes.includes(c)) : []

  const lineDisplayMap: Record<string, string> = {}
  lines.forEach(l => { lineDisplayMap[l.lineCode] = l.displayName })
  const directLine = sharedLines.length ? sharedLines[0] : null
  const directLineName = directLine ? (lineDisplayMap[directLine] || directLine) : null

  const formatMinutes = (minutes: number) => {
    const rounded = Math.round(minutes * 10) / 10
    return Number.isInteger(rounded) ? `${rounded} min${rounded === 1 ? '' : 's'}` : `${rounded.toFixed(1)} mins`
  }

  let summaryText: string
  if (staticJourney) {
    const minutesLabel = formatMinutes(staticJourney.minutes)
    if (directLineName) {
      summaryText = `${minutesLabel} (static) from ${originName} via ${directLineName} line.`
    } else {
      summaryText = `${minutesLabel} (static) from ${originName} (transfers required).`
    }
  } else {
    summaryText = directLineName
      ? `Static tube time unavailable from ${originName} (direct ${directLineName} line).`
      : `Static tube time unavailable from ${originName} (transfers required).`
  }

  return (
    <div style={{ marginTop: '8px' }}>
      <p style={{ fontSize: '12px', lineHeight: '1.4', color: '#333', margin: 0 }}>{summaryText}</p>
      {staticJourney?.source && (
        <p style={{ fontSize: '11px', lineHeight: '1.4', color: '#555', margin: '2px 0 0 0' }}>Source: {staticJourney.source}</p>
      )}
    </div>
  )
}

// University markers component
function UniversityMarkers({
  universities,
  selectedUniversityId,
  onUniversityClick,
}: {
  universities?: UniversitiesDataset
  selectedUniversityId?: string | null
  onUniversityClick?: (id: string) => void
}) {
  if (!universities) return null

  // Only show selected university marker if one is selected
  const featuresToShow = selectedUniversityId
    ? universities.features.filter(f => f.properties.universityId === selectedUniversityId)
    : universities.features

  return (
    <>
      {featuresToShow.map(feature => {
        const uni = feature.properties
        const isSelected = selectedUniversityId === uni.universityId
        
        return (
          <CircleMarker
            key={uni.universityId}
            center={[feature.geometry.coordinates[1], feature.geometry.coordinates[0]]}
            radius={isSelected ? 14 : 10}
            pathOptions={{
              fillColor: isSelected ? '#FFD700' : '#FFA500',
              fillOpacity: 0.9,
              color: isSelected ? '#0066cc' : '#000000',
              weight: isSelected ? 4 : 2,
            }}
            eventHandlers={{
              click: (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e)
                if (onUniversityClick) {
                  onUniversityClick(uni.universityId)
                }
              },
            }}
          >
            <Tooltip
              direction="top"
              offset={[0, -12]}
              opacity={0.95}
            >
              {uni.displayName}
            </Tooltip>
          </CircleMarker>
        )
      })}
    </>
  )
}


export default function LeafletMapCanvas(props: MapCanvasProps) {
  const {
    lines: allLines,
    stations: allStations,
    hiddenLineCodes,
    focusStation,
    activeLineCodes,
    selectedStation,
    onStationSelect,
    lineLabels,
    onStatusChange,
    universities,
    selectedUniversityId,
    onUniversityClick,
    filteredStationIds = [],
    // radiusMiles removed (legacy miles-based radius no longer used)
    campusCoordinates,
    filterMode,
    purpleStationIds = [],
    stationPropertySummaries,
    renderStationCardContent,
  } = props

  const mapRef = useRef<L.Map | null>(null)
  const [error, setError] = useState<string | null>(null)
  const stationSlugs = useStationSlugs()

  // Hidden lines are dropped before anything else sees them, so they are not
  // drawn (not even greyed out) and stations only they serve disappear.
  const hiddenKey = hiddenLineCodes?.length ? [...hiddenLineCodes].sort().join('|') : ''
  const { lines, stations } = useMemo(() => {
    if (!hiddenKey) return { lines: allLines, stations: allStations }
    const hidden = new Set(hiddenKey.split('|'))
    return {
      lines: allLines.filter((line) => !hidden.has(line.lineCode)),
      stations: allStations.filter((station) => station.lineCodes.some((code) => !hidden.has(code))),
    }
  }, [allLines, allStations, hiddenKey])

  const focusStationId = focusStation?.stationId
  const focusNonce = focusStation?.nonce
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusStationId) return
    const target = allStations.find((station) => station.stationId === focusStationId)
    if (!target) return
    const [lng, lat] = target.position.coordinates
    map.setView([lat, lng], Math.max(map.getZoom(), STATION_LABEL_MIN_ZOOM), { animate: true })
  }, [focusStationId, focusNonce, allStations])

  const stationIndex = useMemo(() => {
    const idx: Record<string, Station> = {}
    stations.forEach(station => {
      idx[station.stationId] = station
    })
    return idx
  }, [stations])

  const activeLinesKey = useMemo(() => [...activeLineCodes].sort().join('|'), [activeLineCodes])
  const previousActiveLinesKeyRef = useRef(activeLinesKey)

  const activeSet = useMemo(
    () => (activeLineCodes.length ? new Set(activeLineCodes) : null),
    [activeLineCodes]
  )

  const filteredStationSet = useMemo(
    () => (filteredStationIds.length ? new Set(filteredStationIds) : null),
    [filteredStationIds]
  )

  const purpleStationSet = useMemo(
    () => (purpleStationIds.length ? new Set<string>(purpleStationIds) : null),
    [purpleStationIds]
  )

  const selectedStationVisible = useMemo(() => {
    if (!selectedStation) return false
    return stationVisible(selectedStation, activeSet, filteredStationSet, purpleStationSet)
  }, [selectedStation, activeSet, filteredStationSet, purpleStationSet])

  useEffect(() => {
    onStatusChange?.('ready')
  }, [onStatusChange, lines.length, stations.length, universities, selectedUniversityId])

  useEffect(() => {
    try {
      void window
    } catch (e) {
      console.error('Error checking Leaflet:', e)
      setError(`Error: ${e}`)
    }
  }, [])

  useEffect(() => {
    if (previousActiveLinesKeyRef.current === activeLinesKey) return
    previousActiveLinesKeyRef.current = activeLinesKey
    if (selectedStation) {
      onStationSelect(null)
    }
  }, [activeLinesKey, selectedStation, onStationSelect])

  useEffect(() => {
    if (selectedStation && !selectedStationVisible) {
      onStationSelect(null)
    }
  }, [selectedStation, selectedStationVisible, onStationSelect])

  const stationConnectors = useMemo(() => {
    const connectors: Array<{ key: string; positions: [number, number][]; color: string }> = []
    const thresholdMiles = 0.01 // ~16 meters, prevents redundant connectors when already aligned

    const lineVerticesCache = new Map<string, [number, number][]>()

    const getLineVertices = (line: TransitLine): [number, number][] => {
      const cached = lineVerticesCache.get(line.lineCode)
      if (cached) return cached
      let verts: [number, number][] = []
      if (line.polyline.type === 'MultiLineString') {
        const segments = line.polyline.coordinates as [number, number][][]
        verts = segments.flat()
      } else {
        verts = line.polyline.coordinates as [number, number][]
      }
      lineVerticesCache.set(line.lineCode, verts)
      return verts
    }

    lines.forEach(line => {
      const vertices = getLineVertices(line)
      if (!vertices.length) return
      const isActive = !activeSet || activeSet.has(line.lineCode)
      const connectorColor = isActive ? line.brandColor : '#cccccc'

      line.stationIds.forEach(stationId => {
        const station = stationIndex[stationId]
        if (!station) return
        const [stationLng, stationLat] = station.position.coordinates
        let bestVertex: [number, number] | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        for (const vertex of vertices) {
          const distance = calculateDistance(vertex, [stationLng, stationLat])
          if (distance < bestDistance) {
            bestDistance = distance
            bestVertex = vertex
          }
        }
        if (!bestVertex || bestDistance <= thresholdMiles) {
          return
        }
        const [vertexLng, vertexLat] = bestVertex
        connectors.push({
          key: `${line.lineCode}-${stationId}`,
          positions: [
            [stationLat, stationLng],
            [vertexLat, vertexLng],
          ],
          color: connectorColor,
        })
      })
    })

    return connectors
  }, [lines, stationIndex, activeSet])

  // Walking route state (road-following path from campus to selected station)
  const [walkingRoute, setWalkingRoute] = useState<[number, number][]>([])
  const [walkingRouteError, setWalkingRouteError] = useState<string | null>(null)
  const [walkingRouteLoading, setWalkingRouteLoading] = useState(false)
  const [walkingRouteDistanceMiles, setWalkingRouteDistanceMiles] = useState<number | null>(null)
  const [walkingRouteDurationMinutes, setWalkingRouteDurationMinutes] = useState<number | null>(null)

  // Fetch real walking route using OSRM public demo server (no key required)
  useEffect(() => {
    // Only in walk radius mode, with campus + selected reachable station
    if (filterMode !== 'radius' || !campusCoordinates || !selectedStation || !filteredStationSet?.has(selectedStation.stationId)) {
      setWalkingRoute([])
      setWalkingRouteError(null)
      return
    }

    const [campusLng, campusLat] = campusCoordinates
    const [stationLng, stationLat] = selectedStation.position.coordinates
    const routeKey = `${campusLng},${campusLat}|${stationLng},${stationLat}`

    // Basic cache in sessionStorage to avoid repeated calls
    if (typeof window !== 'undefined') {
      const cached = sessionStorage.getItem(`walkRoute:${routeKey}`)
      if (cached) {
        try {
          const coords: [number, number][] = JSON.parse(cached)
          setWalkingRoute(coords)
          setWalkingRouteError(null)
          return
        } catch {
          // ignore parse error
        }
      }
    }

    let abort = false
    setWalkingRouteLoading(true)
    setWalkingRouteError(null)

    const controller = new AbortController()
    const url = `https://router.project-osrm.org/route/v1/foot/${campusLng},${campusLat};${stationLng},${stationLat}?overview=full&geometries=geojson&alternatives=true&steps=false`
    type OSRMRoute = { distance: number; duration: number; geometry: { type: string; coordinates: [number, number][] } }
    type OSRMResponse = { code: string; routes: OSRMRoute[] }

    fetch(url, { signal: controller.signal })
      .then(r => r.json())
      .then((data: OSRMResponse) => {
        if (abort) return
        if (data.code !== 'Ok' || !data.routes?.length) {
          throw new Error('No route')
        }
        // Pick shortest distance route among alternatives
        const bestRoute = data.routes.reduce((min: OSRMRoute, r: OSRMRoute) => (r.distance < min.distance ? r : min), data.routes[0])
        const geometry = bestRoute.geometry
        if (!geometry || geometry.type !== 'LineString') {
          throw new Error('Bad geometry')
        }
        const osrmCoords: [number, number][] = geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng])
        const osrmDistanceMiles = bestRoute.distance / 1609.34
        const osrmDurationMinutes = bestRoute.duration / 60

        // Use OSRM route directly without optimization to ensure it follows roads exactly
        let chosenCoords: [number, number][] = osrmCoords
  // Always use unmodified OSRM route to ensure it follows roads exactly
  setWalkingRoute(osrmCoords)
  setWalkingRouteDistanceMiles(osrmDistanceMiles)
  setWalkingRouteDurationMinutes(osrmDurationMinutes)
  chosenCoords = osrmCoords
        setWalkingRouteLoading(false)
        if (typeof window !== 'undefined') {
          try { sessionStorage.setItem(`walkRoute:${routeKey}`, JSON.stringify(chosenCoords)) } catch {}
        }
      })
      .catch(err => {
        if (abort) return
        setWalkingRouteLoading(false)
        setWalkingRouteError(err.message || 'Route error')
        // Fallback: simple straight polyline so user still sees a connection
        const fallback: [number, number][] = [
          [campusLat, campusLng],
          [stationLat, stationLng],
        ]
        setWalkingRoute(fallback)
        // Approximate fallback metrics using heuristic inflation
        const straightMiles = calculateDistance([campusLng, campusLat], [stationLng, stationLat])
        const routeMiles = straightMiles * WALK_ROUTE_FACTOR
        const minutes = (routeMiles / WALK_SPEED_MPH) * 60 + WALK_OVERHEAD_MINUTES
        setWalkingRouteDistanceMiles(routeMiles)
        setWalkingRouteDurationMinutes(minutes)
      })
    return () => {
      abort = true
      controller.abort()
    }
  }, [filterMode, campusCoordinates, selectedStation, filteredStationSet])
  // Auto zoom & center: maximize zoom while keeping all selected line stations visible
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!activeSet || activeSet.size === 0) return
  if (selectedUniversityId) return // suppress when university focus active
    const targetStations = stations.filter(s => s.lineCodes.some(c => activeSet.has(c)))
    if (!targetStations.length) return

    const latLngs = targetStations.map(s => L.latLng(s.position.coordinates[1], s.position.coordinates[0]))
    const bounds = L.latLngBounds(latLngs)
    const center = bounds.getCenter()
    const maxZoomCap = 18
    const minZoomCap = typeof map.getMinZoom === 'function' && map.getMinZoom() !== undefined ? map.getMinZoom() : 0
    let appliedZoom = map.getZoom()
    for (let z = maxZoomCap; z >= minZoomCap; z--) {
      map.setView(center, z, { animate: false })
      const viewBounds = map.getBounds()
      const allVisible = latLngs.every(ll => viewBounds.contains(ll))
      if (allVisible) {
        appliedZoom = z
        break
      }
    }
    map.setView(center, appliedZoom, { animate: true })
  }, [activeSet, stations, selectedUniversityId])

  // Prepare transit line paths
  const linePaths = useMemo(() => {
    const result: Array<{
      lineCode: string
      displayName: string
      brandColor: string
      strokeWeight: number
      positions: [number, number][]
      segmentIndex: number
    }> = []

    lines
      .filter(line => !activeSet || activeSet.has(line.lineCode))
      .forEach(line => {
        if (line.polyline.type === 'MultiLineString') {
          // Handle MultiLineString: each segment separately
          const segments = line.polyline.coordinates as [number, number][][]
          segments.forEach((segment, index) => {
            result.push({
              lineCode: line.lineCode,
              displayName: line.displayName,
              brandColor: line.brandColor,
              strokeWeight: line.strokeWeight,
              positions: segment.map(([lng, lat]) => [lat, lng] as [number, number]),
              segmentIndex: index,
            })
          })
        } else {
          // Handle LineString: single segment
          const coords = line.polyline.coordinates as [number, number][]
          result.push({
            lineCode: line.lineCode,
            displayName: line.displayName,
            brandColor: line.brandColor,
            strokeWeight: line.strokeWeight,
            positions: coords.map(([lng, lat]) => [lat, lng] as [number, number]),
            segmentIndex: 0,
          })
        }
      })

    return result
  }, [lines, activeSet])

  // Prepare inactive lines (greyed out)
  const inactiveLinePaths = useMemo(() => {
    if (!activeSet) return []
    
    const result: Array<{
      lineCode: string
      positions: [number, number][]
      segmentIndex: number
    }> = []

    lines
      .filter(line => !activeSet.has(line.lineCode))
      .forEach(line => {
        if (line.polyline.type === 'MultiLineString') {
          // Handle MultiLineString: each segment separately
          const segments = line.polyline.coordinates as [number, number][][]
          segments.forEach((segment, index) => {
            result.push({
              lineCode: line.lineCode,
              positions: segment.map(([lng, lat]) => [lat, lng] as [number, number]),
              segmentIndex: index,
            })
          })
        } else {
          // Handle LineString: single segment
          const coords = line.polyline.coordinates as [number, number][]
          result.push({
            lineCode: line.lineCode,
            positions: coords.map(([lng, lat]) => [lat, lng] as [number, number]),
            segmentIndex: 0,
          })
        }
      })

    return result
  }, [lines, activeSet])

  const handleMapClick = () => {
    onStationSelect(null)
  }

  // Track zoom changes
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const onZoom = () => {
      trackMapZoom(map.getZoom())
    }
    map.on('zoomend', onZoom)
    return () => {
      map.off('zoomend', onZoom)
    }
  }, [mapRef])

  // In university mode, hide the tube network when there are no matching stations
  const isUniversityMode = !!props.universityMode
  const hasAnyStations = !!(
    (filteredStationSet && filteredStationSet.size > 0) ||
    (purpleStationSet && purpleStationSet.size > 0) ||
    selectedStationVisible
  )
  const hideNetworkForNoMatches = isUniversityMode && !hasAnyStations

  return (
    <section className="map-shell">
      <div className="map-canvas">
        <div
          id="live-region"
          aria-live="polite"
          style={{
            position: 'absolute',
            width: '1px',
            height: '1px',
            margin: '-1px',
            border: 0,
            padding: 0,
            clip: 'rect(0 0 0 0)',
            overflow: 'hidden',
          }}
        />
        {error && (
          <div style={{
            position: 'absolute',
            top: '10px',
            left: '10px',
            zIndex: 10001,
            background: 'orange',
            color: 'black',
            padding: '10px',
            borderRadius: '5px',
          }}>
            Error: {error}
          </div>
        )}
        
        <MapContainer
          center={LONDON_CENTER}
          zoom={DEFAULT_ZOOM}
          style={{ position: 'absolute', inset: 0, background: '#ffffff' }}
          zoomControl={true}
          minZoom={MIN_ZOOM}
          maxBounds={MAX_BOUNDS}
          maxBoundsViscosity={1}
          ref={(mapInstance) => {
            if (mapInstance) {
              mapRef.current = mapInstance
            }
          }}
        >
        <ScrollZoomGuard />
        {/* Standard colorful OpenStreetMap tiles - similar to Google Maps */}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          detectRetina
          maxZoom={19}
        />

        {!hideNetworkForNoMatches && (
          <>
            {/* Inactive lines (grey) */}
            {inactiveLinePaths.map(line => (
              <Polyline
                key={`inactive-${line.lineCode}-${line.segmentIndex}`}
                positions={line.positions}
                pathOptions={{
                  color: '#cccccc',
                  weight: 3,
                  opacity: 0.6,
                }}
              />
            ))}

            {/* Active lines with universal outline for clarity */}
            {linePaths.map(line => {
              // Adaptive outline: light inner color gets dark outline; dark inner gets light outline
              const hex = line.brandColor.replace('#', '')
              const r = parseInt(hex.substring(0, 2), 16)
              const g = parseInt(hex.substring(2, 4), 16)
              const b = parseInt(hex.substring(4, 6), 16)
              const brightness = (r * 299 + g * 587 + b * 114) / 1000
              const outlineColor = brightness < 90 ? '#FFFFFF' : '#000000'
              const innerWeight = line.strokeWeight || 4
              const outlineWeight = innerWeight + 2
              return (
                <Fragment key={`${line.lineCode}-${line.segmentIndex}`}>
                  <Polyline
                    key={`${line.lineCode}-outline-${line.segmentIndex}`}
                    positions={line.positions}
                    pathOptions={{
                      color: outlineColor,
                      weight: outlineWeight,
                      opacity: 0.9,
                    }}
                  />
                  <Polyline
                    key={`${line.lineCode}-inner-${line.segmentIndex}`}
                    positions={line.positions}
                    pathOptions={{
                      color: line.brandColor,
                      weight: innerWeight,
                      opacity: 1.0,
                    }}
                  />
                </Fragment>
              )
            })}

            {/* Station connectors to ensure markers touch their lines visually */}
            {stationConnectors.map(connector => (
              <Polyline
                key={`connector-${connector.key}`}
                positions={connector.positions}
                pathOptions={{ color: connector.color, weight: 3, opacity: 0.9 }}
              />
            ))}
          </>
        )}

        {/* Radius circle removed per requirement: no green boundary when adjusting walk time */}

        {/* Walking route polyline (real OSRM road-following or fallback) */}
        {filterMode === 'radius' && walkingRoute.length > 1 && (
          <Polyline
            positions={walkingRoute}
            pathOptions={{
              color: '#0066cc',
              weight: 4,
              opacity: 0.9,
              dashArray: '2,6',
            }}
          >
            {selectedStation && (
              <Popup autoClose={false} closeButton={true}>
                <div style={{ fontSize: '13px' }}>
                  <strong>Walking route</strong><br />
                  {walkingRouteLoading && 'Loading real route…'}
                  {!walkingRouteLoading && walkingRouteError && walkingRouteError}
                  {!walkingRouteLoading && !walkingRouteError && 'Shortest walking route'}
                  <br />
                  {walkingRouteDistanceMiles !== null && walkingRouteDurationMinutes !== null && (
                    <span>
                      Distance: {walkingRouteDistanceMiles.toFixed(2)} mi · Time: {Math.round(walkingRouteDurationMinutes)} min
                    </span>
                  )}
                </div>
              </Popup>
            )}
          </Polyline>
        )}

        {/* Station markers: in university mode, hide when there are no matching stations */}
        {(!isUniversityMode || hasAnyStations) && (
          <StationMarkers
            stations={stations}
            activeSet={activeSet}
            filteredStationSet={filteredStationSet}
            selectedStation={selectedStation}
            onStationSelect={onStationSelect}
            lineLabels={lineLabels}
            lines={lines}
            filterMode={props.filterMode}
            purpleStationSet={purpleStationSet}
            universityMode={props.universityMode}
            purpleReachInfo={props.purpleReachInfo}
            stationPropertySummaries={stationPropertySummaries}
            selectedStationVisible={selectedStationVisible}
            selectedUniversityId={selectedUniversityId}
            universityDisplayName={
              selectedUniversityId
                ? universities?.features.find(f => f.properties.universityId === selectedUniversityId)?.properties.displayName
                : undefined
            }
            renderStationCardContent={renderStationCardContent}
            stationSlugs={stationSlugs}
          />
        )}

        {/* University markers */}
        <UniversityMarkers
          universities={universities}
          selectedUniversityId={selectedUniversityId}
          onUniversityClick={onUniversityClick}
        />

        {/* Map event handlers */}
        <MapEventHandler
          onMapClick={handleMapClick}
          selectedUniversityId={selectedUniversityId ?? null}
        />

        {/* University focus handler */}
        <UniversityFocusHandler
          selectedUniversityId={selectedUniversityId ?? null}
          universities={universities}
        />
      </MapContainer>
      </div>
    </section>
  )
}

// Removed heuristic curve generator (replaced by real OSRM fetch + fallback)
// Removed polylineDistanceMiles and optimizeWalkingPolyline (unused after disabling optimization)
