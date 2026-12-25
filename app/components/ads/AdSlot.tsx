import AdUnit from './AdUnit'
import styles from './AdSlot.module.css'

interface AdSlotProps {
  /** Height reserved before the ad loads, to avoid layout shift. */
  minHeight?: number
  layout?: 'in-article'
}

/**
 * A labelled, full-width ad placement for content pages. The label is the
 * AdSense-approved "Advertisement" wording, and the whole block collapses if
 * Google returns no ad (see the `data-ad-status` rule in globals.css).
 */
export default function AdSlot({ minHeight = 250, layout }: AdSlotProps) {
  return (
    <aside className={styles.slot} aria-label="Advertisement">
      <p className={styles.label}>Advertisement</p>
      <AdUnit layout={layout} style={{ minHeight: `${minHeight}px` }} />
    </aside>
  )
}
