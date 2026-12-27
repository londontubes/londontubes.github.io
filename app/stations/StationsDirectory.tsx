'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'

import styles from './Stations.module.css'

export interface DirectoryGroup {
  letter: string
  entries: { name: string; slug: string }[]
}

function normalise(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/** Searchable A–Z list of every station page. */
export default function StationsDirectory({ groups }: { groups: DirectoryGroup[] }) {
  const [query, setQuery] = useState('')
  const needle = normalise(query)

  const visible = useMemo(() => {
    if (!needle) return groups
    return groups
      .map((group) => ({
        letter: group.letter,
        entries: group.entries.filter((entry) => normalise(entry.name).includes(needle)),
      }))
      .filter((group) => group.entries.length > 0)
  }, [groups, needle])

  const matchCount = visible.reduce((total, group) => total + group.entries.length, 0)

  return (
    <>
      <div className={styles.directoryTools}>
        <label className={styles.searchLabel} htmlFor="station-directory-search">
          Find a station
        </label>
        <input
          id="station-directory-search"
          type="search"
          className={styles.searchInput}
          placeholder="Type a station name, e.g. Stratford"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
        />
        {needle ? (
          <p className={styles.searchStatus} role="status">
            {matchCount === 0
              ? `No stations match “${query.trim()}”.`
              : `${matchCount} station${matchCount === 1 ? '' : 's'} match “${query.trim()}”.`}
          </p>
        ) : (
          <nav className={styles.letterBar} aria-label="Jump to a letter">
            {groups.map((group) => (
              <a key={group.letter} href={`#letter-${group.letter}`}>
                {group.letter}
              </a>
            ))}
          </nav>
        )}
      </div>

      {visible.map((group) => (
        <section key={group.letter} className={styles.section} aria-labelledby={`letter-${group.letter}`}>
          <h2 id={`letter-${group.letter}`} className={styles.letterHeading}>
            {group.letter}
          </h2>
          <ul className={`${styles.list} ${styles.columns}`}>
            {group.entries.map((entry) => (
              <li key={entry.slug}>
                <Link href={`/stations/${entry.slug}/`}>{entry.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
