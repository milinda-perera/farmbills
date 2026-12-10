// Pure parsing of raw sheet values -> app data. Shared by the build script (node) and the browser.
const num = (v) => {
  if (v === '' || v == null) return null
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null // "none" etc. -> null
}

const toISO = (v) => {
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10)
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/) // d/m/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

export function parseSheets(bills, vege) {
  const vegetables = vege.slice(1).filter((r) => r[0] !== '' && r[0] != null).map((r) => ({ id: String(r[0]), name: String(r[1] ?? r[0]) }))
  const rows = bills
    .slice(1)
    .map((r) => ({
      billId: r[0], vegeId: String(r[1]),
      ws: num(r[2]) ?? 0, wl: num(r[3]) ?? 0, ps: num(r[4]), pl: num(r[5]),
      owner: r[6] ?? '', date: toISO(r[7]),
    }))
    .filter((r) => r.date && r.vegeId !== 'undefined')
  return { vegetables, rows }
}
