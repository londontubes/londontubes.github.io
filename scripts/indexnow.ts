/**
 * IndexNow: tell Bing (and the engines it feeds) which pages changed in this
 * build, so they are re-crawled within days instead of weeks.
 *
 *   npx tsx scripts/indexnow.ts            # run after `next build`
 *
 * Writes two files:
 *   out/indexnow-manifest.json   a fingerprint of every sitemap page's text,
 *                                published with the site so the next build
 *                                can tell what changed
 *   indexnow-payload.json        the request body for api.indexnow.org, listing
 *                                only pages whose text differs from the live
 *                                site (empty urlList when nothing changed)
 *
 * The deploy workflow sends the payload once the new site is live. The key is
 * public by design: IndexNow verifies it against public/<key>.txt.
 */
import { createHash } from 'crypto'
import fs from 'fs/promises'
import path from 'path'

const HOST = 'londontubes.co.uk'
const KEY = '29ac43553fca9db8fbf98ab3da977223'
const OUT_DIR = path.join(process.cwd(), 'out')
const MANIFEST_NAME = 'indexnow-manifest.json'
const MAX_URLS = 10000

type Manifest = Record<string, string>

/** Visible text of the page body, so build ids and script hashes are ignored. */
function pageFingerprint(html: string): string {
  const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? html
  const title = html.match(/<title>[\s\S]*?<\/title>/)?.[0] ?? ''
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? ''
  const text = (title + ' ' + main)
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return createHash('sha1').update(`${description} ${text}`).digest('hex')
}

async function buildManifest(): Promise<Manifest> {
  const sitemap = await fs.readFile(path.join(OUT_DIR, 'sitemap.xml'), 'utf-8')
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  const manifest: Manifest = {}
  for (const url of urls) {
    const { hostname, pathname } = new URL(url)
    if (hostname !== HOST) continue
    const file = path.join(OUT_DIR, decodeURIComponent(pathname), 'index.html')
    try {
      manifest[url] = pageFingerprint(await fs.readFile(file, 'utf-8'))
    } catch {
      console.warn(`No built page for ${url}; skipped.`)
    }
  }
  return manifest
}

/** The manifest from the live site, {} on a first run, or null if unknown. */
async function fetchLiveManifest(): Promise<Manifest | null> {
  try {
    const response = await fetch(`https://${HOST}/${MANIFEST_NAME}`, { headers: { Accept: 'application/json' } })
    if (response.status === 404) return {}
    if (!response.ok) return null
    return (await response.json()) as Manifest
  } catch {
    return null
  }
}

async function main() {
  const manifest = await buildManifest()
  await fs.writeFile(path.join(OUT_DIR, MANIFEST_NAME), JSON.stringify(manifest))

  const live = await fetchLiveManifest()
  let urlList: string[] = []
  if (live === null) {
    // Without the previous fingerprints we cannot tell what changed, and
    // resubmitting every page on every deploy would be abuse of the service.
    console.warn('Could not read the live manifest; submitting nothing this time.')
  } else {
    const changed = Object.keys(manifest).filter((url) => live[url] !== manifest[url])
    const removed = Object.keys(live).filter((url) => !(url in manifest))
    urlList = [...changed, ...removed].slice(0, MAX_URLS)
    console.log(`${changed.length} changed or new, ${removed.length} removed, of ${Object.keys(manifest).length} pages.`)
  }

  const payload = { host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList }
  await fs.writeFile(path.join(process.cwd(), 'indexnow-payload.json'), JSON.stringify(payload))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
