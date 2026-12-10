// Google Sheets access using a service account, signed entirely in the browser (WebCrypto).
import creds from './credentials.json'

export const SHEET_ID = '1_ArPvn3BTHqgxLs3Oyi4H2aXFIeXIcnXn-mHABLLD2Y'

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)))

async function getToken() {
  const now = Math.floor(Date.now() / 1000)
  const unsigned =
    enc({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    enc({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
      aud: creds.token_uri,
      iat: now,
      exp: now + 3600,
    })
  const pem = creds.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch(creds.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: unsigned + '.' + b64url(sig),
    }),
  })
  if (!res.ok) throw new Error('Google auth failed: ' + (await res.text()))
  return (await res.json()).access_token
}

const num = (v) => {
  if (v === '' || v == null) return null
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null // "none" etc. -> null
}

// Returns a YYYY-MM-DD string from a sheet cell (string or serial number).
const toISO = (v) => {
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/) // d/m/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

export async function loadData() {
  const token = await getToken()
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchGet?ranges=Bills&ranges=vege&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw new Error('Sheets API error: ' + (await res.text()))
  const [bills, vege] = (await res.json()).valueRanges.map((r) => r.values || [])

  const vegetables = vege.slice(1).filter((r) => r[0] !== '' && r[0] != null).map((r) => ({ id: String(r[0]), name: String(r[1] ?? r[0]) }))
  const rows = bills
    .slice(1)
    .map((r) => ({
      billId: r[0],
      vegeId: String(r[1]),
      ws: num(r[2]) ?? 0,
      wl: num(r[3]) ?? 0,
      ps: num(r[4]),
      pl: num(r[5]),
      owner: r[6] ?? '',
      date: toISO(r[7]),
    }))
    .filter((r) => r.date && r.vegeId !== 'undefined')
  return { vegetables, rows }
}
