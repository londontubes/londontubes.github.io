'use client'

import { useId, useMemo, useRef, useState } from 'react'
import type { Station, TransitLine } from '@/app/types/transit'
import { searchNetwork, type SearchResult } from '@/app/lib/stationSearch'
import styles from './StationSearch.module.css'

export type { SearchResult }

interface StationSearchProps {
  stations: Station[]
  lines: TransitLine[]
  onSelect: (result: SearchResult) => void
}

export default function StationSearch({ stations, lines, onSelect }: StationSearchProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const lineByCode = useMemo(() => new Map(lines.map((line) => [line.lineCode, line])), [lines])
  const results = useMemo(() => searchNetwork(query, stations, lines), [query, stations, lines])
  const showList = open && query.trim().length >= 2

  const choose = (result: SearchResult) => {
    onSelect(result)
    setQuery(result.name)
    setOpen(false)
    inputRef.current?.blur()
  }

  return (
    <div className={styles.search} role="search">
      <label className="visually-hidden" htmlFor={`${listId}-input`}>Search for a station or line</label>
      <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M13 13l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        ref={inputRef}
        id={`${listId}-input`}
        className={styles.input}
        type="search"
        placeholder="Search a station or line"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        // Delay so a click on a result lands before the list closes.
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
            setActiveIndex((index) => Math.min(index + 1, Math.max(results.length - 1, 0)))
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setActiveIndex((index) => Math.max(index - 1, 0))
          } else if (event.key === 'Enter' && showList && results[activeIndex]) {
            event.preventDefault()
            choose(results[activeIndex])
          } else if (event.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {showList && (
        <ul className={styles.results} id={listId} role="listbox">
          {results.length === 0 && <li className={styles.empty}>No station or line matches “{query.trim()}”</li>}
          {results.map((result, index) => (
            <li
              key={result.kind === 'station' ? result.station.stationId : `line-${result.line.lineCode}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={styles.result}
              data-active={index === activeIndex || undefined}
              onMouseEnter={() => setActiveIndex(index)}
              // mousedown, not click: fires before the input's blur.
              onMouseDown={(event) => {
                event.preventDefault()
                choose(result)
              }}
            >
              <span className={styles.name}>{result.name}</span>
              {result.kind === 'line' ? (
                <span className={styles.kind}>
                  <span className={styles.dot} style={{ backgroundColor: result.line.brandColor }} />
                  Line
                </span>
              ) : (
                <span className={styles.dots} aria-hidden="true">
                  {result.station.lineCodes.slice(0, 6).map((code) => (
                    <span key={code} className={styles.dot} style={{ backgroundColor: lineByCode.get(code)?.brandColor ?? '#64748b' }} />
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
