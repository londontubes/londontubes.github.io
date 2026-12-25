import Link from 'next/link'

import styles from './SiteFooter.module.css'

const groups: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: 'Travel now',
    links: [
      { href: '/status/', label: 'Live line status' },
      { href: '/', label: 'Interactive Tube map' },
      { href: '/bus/', label: 'London bus map' },
    ],
  },
  {
    title: 'Explore',
    links: [
      { href: '/stations/', label: 'All stations' },
      { href: '/lines/', label: 'All lines' },
      { href: '/blog/', label: 'Guides' },
    ],
  },
  {
    title: 'Living in London',
    links: [
      { href: '/property/', label: 'Property by station' },
      { href: '/universities/', label: 'University commutes' },
      { href: '/student-accommodation/', label: 'Student accommodation' },
    ],
  },
  {
    title: 'About',
    links: [
      { href: '/contact-us/', label: 'Contact and feedback' },
      { href: '/privacy/', label: 'Privacy and cookies' },
    ],
  },
]

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className={styles.title}>{group.title}</h2>
            <ul className={styles.list}>
              {group.links.map((link) => (
                <li key={link.href}><Link href={link.href}>{link.label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <p className={styles.legal}>
        London Tube Map is an independent site and is not affiliated with Transport for London. Powered by TfL Open
        Data. Some links are affiliate links: we may earn a commission if you book, at no extra cost to you.
      </p>
    </footer>
  )
}

export default SiteFooter
