// The vault (encrypted in data.enc.json) holds a snapshot and the read-only service-account key.
// Only someone with the passphrase can open it; once open, the page can read the sheet live.
import { decryptJSON } from './vault'
import { parseSheets } from './parse'

let vault = null

export async function loadData(passphrase) {
  const res = await fetch(`${import.meta.env.BASE_URL}data.enc.json?t=${Date.now()}`)
  if (!res.ok) throw new Error('Data file not found. Run the "Deploy" workflow, or locally: npm run data')
  vault = await decryptJSON(await res.json(), passphrase)
  return vault.snapshot
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)))

async function getToken(sa) {
  const now = Math.floor(Date.now() / 1000)
  const unsigned = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: sa.token_uri, iat: now, exp: now + 3600 })
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch(sa.token_uri, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64url(sig) }),
  })
  if (!res.ok) throw new Error('Google auth failed: ' + res.status)
  return (await res.json()).access_token
}

// Fresh read straight from Google Sheets (needs an unlocked vault).
export async function loadLive() {
  if (!vault) throw new Error('Locked')
  const token = await getToken(vault.sa)
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${vault.sheetId}/values:batchGet?ranges=Bills&ranges=vege&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw new Error('Sheets API error: ' + res.status)
  const [bills, vege] = (await res.json()).valueRanges.map((r) => r.values || [])
  return { ...parseSheets(bills, vege), updated: new Date().toISOString() }
}
