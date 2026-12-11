// Build step: read the Google Sheet with the service account, encrypt, write public/data.enc.json.
// Secrets come from env (GitHub Actions) or, locally, from ./credentials.json and PAGE_PASSPHRASE.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { parseSheets } from '../src/parse.js'
import { encryptJSON } from '../src/vault.js'

const SHEET_ID = process.env.SHEET_ID || '1_ArPvn3BTHqgxLs3Oyi4H2aXFIeXIcnXn-mHABLLD2Y'
const pass = process.env.PAGE_PASSPHRASE
if (!pass || pass.length < 8) throw new Error('Set PAGE_PASSPHRASE (at least 8 characters, longer is better).')
const raw = process.env.GOOGLE_SA_KEY || (fs.existsSync('credentials.json') ? fs.readFileSync('credentials.json', 'utf8') : null)
if (!raw) throw new Error('Set GOOGLE_SA_KEY (or place credentials.json in the project root).')
const k = JSON.parse(raw)

const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const unsigned = b({ alg: 'RS256', typ: 'JWT' }) + '.' + b({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: k.token_uri, iat: now, exp: now + 3600 })
const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(k.private_key).toString('base64url')
const tr = await fetch(k.token_uri, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }),
})
if (!tr.ok) throw new Error('Google auth failed: ' + tr.status)
const token = (await tr.json()).access_token

const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchGet?ranges=Bills&ranges=vege&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } })
if (!res.ok) throw new Error('Sheets API error: ' + res.status)
const [bills, vege] = (await res.json()).valueRanges.map((r) => r.values || [])

const data = { ...parseSheets(bills, vege), updated: new Date().toISOString() }
// The vault holds a snapshot (instant first paint / fallback) plus the read-only key so the page can reload live.
const vault = { snapshot: data, sa: { client_email: k.client_email, private_key: k.private_key, token_uri: k.token_uri }, sheetId: SHEET_ID }
fs.mkdirSync('public', { recursive: true })
fs.writeFileSync('public/data.enc.json', JSON.stringify(await encryptJSON(vault, pass)))
console.log(`Encrypted ${data.rows.length} bill lines, ${data.vegetables.length} vegetables -> public/data.enc.json`)
