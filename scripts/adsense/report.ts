/**
 * Read-only AdSense reporting for londontubes.co.uk.
 *
 *   npm run adsense:auth     one-off: sign in with Google and store a token
 *   npm run adsense:report   print the last 28 days as JSON
 *
 * Secrets never live in this repository (it is public). The OAuth client file
 * and the token are kept in ~/.config/londontubes-adsense/, readable only by
 * the current user. The only permission requested is adsense.readonly, so this
 * script can read reports but cannot change anything in the AdSense account.
 */
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CONFIG_DIR = join(homedir(), '.config', 'londontubes-adsense')
const CLIENT_FILE = join(CONFIG_DIR, 'client_secret.json')
const TOKEN_FILE = join(CONFIG_DIR, 'token.json')

const SCOPE = 'https://www.googleapis.com/auth/adsense.readonly'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://adsense.googleapis.com/v2'

const METRICS = [
  'ESTIMATED_EARNINGS',
  'PAGE_VIEWS',
  'PAGE_VIEWS_RPM',
  'IMPRESSIONS',
  'IMPRESSIONS_RPM',
  'ACTIVE_VIEW_VIEWABILITY',
  'CLICKS',
  'AD_REQUESTS_COVERAGE',
]

interface OAuthClient {
  client_id: string
  client_secret: string
}

interface ReportResponse {
  headers?: { name: string }[]
  rows?: { cells: { value?: string }[] }[]
  totals?: { cells: { value?: string }[] }
  warnings?: string[]
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function readClient(): OAuthClient {
  if (!existsSync(CLIENT_FILE)) {
    fail(
      `Missing ${CLIENT_FILE}\n` +
        'Create a "Desktop app" OAuth client in Google Cloud, download its JSON and save it at that path.',
    )
  }
  const parsed = JSON.parse(readFileSync(CLIENT_FILE, 'utf8')) as { installed?: OAuthClient }
  if (!parsed.installed?.client_id || !parsed.installed.client_secret) {
    fail(`${CLIENT_FILE} is not a "Desktop app" OAuth client file (expected an "installed" section).`)
  }
  return parsed.installed
}

function writePrivate(path: string, contents: string) {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 })
  writeFileSync(path, contents, { mode: 0o600 })
  chmodSync(path, 0o600)
}

async function postToken(params: Record<string, string>): Promise<Record<string, unknown>> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  const body = (await response.json()) as Record<string, unknown>
  if (!response.ok) fail(`Google token request failed: ${String(body.error_description ?? body.error ?? response.status)}`)
  return body
}

/** One-off browser sign-in using the loopback redirect and PKCE. */
async function auth() {
  const client = readClient()
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('hex')

  const code = await new Promise<{ code: string; redirectUri: string }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(ok ? 'Signed in. You can close this tab.' : 'Sign-in failed. Return to the terminal.')
      const address = server.address()
      server.close()
      if (!ok || typeof address !== 'object' || !address) {
        reject(new Error(url.searchParams.get('error') ?? 'Sign-in was not completed'))
        return
      }
      resolve({ code: url.searchParams.get('code') as string, redirectUri: `http://127.0.0.1:${address.port}/callback` })
    })

    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (typeof address !== 'object' || !address) return reject(new Error('Could not open a local port'))
      const params = new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: `http://127.0.0.1:${address.port}/callback`,
        response_type: 'code',
        scope: SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
      })
      console.log('Open this link in your browser and sign in with the Google account that owns AdSense:\n')
      console.log(`${AUTH_URL}?${params.toString()}\n`)
      console.log('Waiting for sign-in…')
    })
  }).catch((error: Error) => fail(`Sign-in failed: ${error.message}`))

  const token = await postToken({
    client_id: client.client_id,
    client_secret: client.client_secret,
    code: code.code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: code.redirectUri,
  })
  if (typeof token.refresh_token !== 'string') fail('Google did not return a refresh token. Run the command again.')

  writePrivate(TOKEN_FILE, JSON.stringify({ refresh_token: token.refresh_token }, null, 2))
  console.log(`Done. Read-only access saved to ${TOKEN_FILE}`)
}

async function accessToken(): Promise<string> {
  const client = readClient()
  if (!existsSync(TOKEN_FILE)) fail('Not signed in yet. Run: npm run adsense:auth')
  const { refresh_token } = JSON.parse(readFileSync(TOKEN_FILE, 'utf8')) as { refresh_token: string }
  const token = await postToken({
    client_id: client.client_id,
    client_secret: client.client_secret,
    refresh_token,
    grant_type: 'refresh_token',
  })
  return token.access_token as string
}

async function apiGet<T>(path: string, token: string, query?: URLSearchParams): Promise<T> {
  const response = await fetch(`${API}/${path}${query ? `?${query.toString()}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = (await response.json()) as T & { error?: { message?: string } }
  if (!response.ok) fail(`AdSense API error (${response.status}): ${body.error?.message ?? 'unknown error'}`)
  return body
}

function ymd(date: Date) {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

async function generate(account: string, token: string, dimension: string, days: number, limit?: number) {
  const end = new Date()
  const start = new Date(end.getTime() - (days - 1) * 86_400_000)
  const query = new URLSearchParams({ dateRange: 'CUSTOM', currencyCode: 'GBP' })
  for (const [prefix, date] of [['startDate', ymd(start)], ['endDate', ymd(end)]] as const) {
    query.set(`${prefix}.year`, String(date.year))
    query.set(`${prefix}.month`, String(date.month))
    query.set(`${prefix}.day`, String(date.day))
  }
  query.append('dimensions', dimension)
  for (const metric of METRICS) query.append('metrics', metric)
  query.append('orderBy', dimension === 'DATE' ? '+DATE' : '-ESTIMATED_EARNINGS')
  if (limit) query.set('limit', String(limit))

  const report = await apiGet<ReportResponse>(`${account}/reports:generate`, token, query)
  const names = (report.headers ?? []).map((h) => h.name)
  const toRecord = (cells: { value?: string }[]) =>
    Object.fromEntries(cells.map((cell, i) => [names[i], cell.value ?? '']))

  return {
    rows: (report.rows ?? []).map((row) => toRecord(row.cells)),
    totals: report.totals ? toRecord(report.totals.cells) : null,
    warnings: report.warnings ?? [],
  }
}

async function report() {
  const days = Number(process.argv[3] ?? 28)
  if (!Number.isInteger(days) || days < 1 || days > 365) fail('Days must be a whole number between 1 and 365.')

  const token = await accessToken()
  const { accounts } = await apiGet<{ accounts?: { name: string }[] }>('accounts', token)
  // The publisher id the live site serves ads with (see app/layout.tsx).
  const expected = 'accounts/pub-2691145261785175'
  const account = accounts?.find((entry) => entry.name === expected)?.name
  if (!account) {
    const seen = accounts?.map((entry) => entry.name).join(', ') || 'none'
    fail(
      `The signed-in Google account cannot see ${expected}, the AdSense account londontubes.co.uk uses (visible: ${seen}). ` +
        'Run "npm run adsense:auth" again and sign in with the Google account that owns that AdSense account.',
    )
  }

  const [byDate, byPage, byAdUnit, byFormat, byPlatform, byCountry] = await Promise.all([
    generate(account, token, 'DATE', days),
    generate(account, token, 'PAGE_URL', days, 100),
    generate(account, token, 'AD_UNIT_NAME', days, 50),
    generate(account, token, 'AD_FORMAT_NAME', days, 20),
    generate(account, token, 'PLATFORM_TYPE_NAME', days, 10),
    generate(account, token, 'COUNTRY_NAME', days, 20),
  ])

  console.log(
    JSON.stringify(
      { generatedAt: new Date().toISOString(), days, currency: 'GBP', byDate, byPage, byAdUnit, byFormat, byPlatform, byCountry },
      null,
      2,
    ),
  )
}

const command = process.argv[2]
if (command === 'auth') void auth()
else if (command === 'report') void report()
else fail('Usage: tsx scripts/adsense/report.ts <auth|report [days]>')
