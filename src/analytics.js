// Pure data helpers: range selection, bucketing, series + stats.
const DAY = 86400000
const parse = (iso) => new Date(iso + 'T00:00:00Z')
export const iso = (d) => d.toISOString().slice(0, 10)
export const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY))
const addMonths = (s, n) => {
  const d = parse(s)
  const day = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() + n)
  if (d.getUTCDate() !== day) d.setUTCDate(0) // clamp (e.g. 31st -> end of month)
  return iso(d)
}

export const PRESETS = [
  { id: '1m', label: 'Last month' },
  { id: '3m', label: 'Last 3 months' },
  { id: '6m', label: 'Last 6 months' },
  { id: '1y', label: 'Last year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
]

export function getRange(preset, custom, rows) {
  const today = todayISO()
  switch (preset) {
    case '1m': return { from: addMonths(today, -1), to: today }
    case '3m': return { from: addMonths(today, -3), to: today }
    case '6m': return { from: addMonths(today, -6), to: today }
    case '1y': return { from: addMonths(today, -12), to: today }
    case 'custom': return { from: custom.from || today, to: custom.to || today }
    default: {
      if (!rows.length) return { from: today, to: today }
      const ds = rows.map((r) => r.date).sort()
      return { from: ds[0], to: ds[ds.length - 1] > today ? ds[ds.length - 1] : today }
    }
  }
}

export const autoBucket = (from, to) => {
  const span = (parse(to) - parse(from)) / DAY
  return span <= 45 ? 'day' : span <= 200 ? 'week' : 'month'
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function bucketKey(date, bucket) {
  if (bucket === 'day') return date
  if (bucket === 'month') return date.slice(0, 7)
  const dow = (parse(date).getUTCDay() + 6) % 7 // Monday-based
  return addDays(date, -dow)
}
export function bucketLabel(key, bucket) {
  if (bucket === 'month') return `${MON[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`
  const base = `${+key.slice(8, 10)} ${MON[+key.slice(5, 7) - 1]}`
  return bucket === 'week' ? `Wk ${base}` : base
}

function bucketKeys(from, to, bucket) {
  const keys = []
  let d = from
  while (d <= to && keys.length < 4000) {
    const k = bucketKey(d, bucket)
    if (keys[keys.length - 1] !== k) keys.push(k)
    d = addDays(d, 1)
  }
  return keys
}

export const METRICS = {
  price: { label: 'Unit price', unit: 'Rs / kg', kind: 'line', money: true },
  revenue: { label: 'Income', unit: 'Rs', kind: 'bar', money: true },
  weight: { label: 'Weight sold', unit: 'kg', kind: 'bar' },
  bills: { label: 'Number of bills', unit: 'bills', kind: 'bar' },
}

export const SIZES = [
  { id: 'all', label: 'Combined' },
  { id: 'L', label: 'Large' },
  { id: 'S', label: 'Small' },
  { id: 'split', label: 'Large vs Small' },
]

export const SERIES_META = {
  all: { label: 'All sizes', color: '#34d399' },
  L: { label: 'Large', color: '#38bdf8' },
  S: { label: 'Small', color: '#fb923c' },
}

export const seriesFor = (size) => (size === 'split' ? ['L', 'S'] : [size])

// Split each bill row into per-size "lines" (only sizes that were actually sold).
function lines(row, sizeKey) {
  const out = []
  if ((sizeKey === 'S' || sizeKey === 'all') && row.ws > 0)
    out.push({ w: row.ws, p: row.ps, size: 'S', row })
  if ((sizeKey === 'L' || sizeKey === 'all') && row.wl > 0)
    out.push({ w: row.wl, p: row.pl, size: 'L', row })
  return out.filter((l) => l.p != null)
}

function accumulate(rows, sizeKey) {
  const ls = rows.flatMap((r) => lines(r, sizeKey))
  const w = ls.reduce((a, l) => a + l.w, 0)
  const rev = ls.reduce((a, l) => a + l.w * l.p, 0)
  const bills = new Set(ls.map((l) => l.row.billId + '|' + l.row.vegeId)).size
  const prices = ls.map((l) => l.p)
  return { ls, w, rev, bills, prices }
}

const metricValue = (m, a) =>
  m === 'price' ? (a.w ? a.rev / a.w : null) : m === 'revenue' ? a.rev : m === 'weight' ? a.w : a.bills

export function buildChart(rows, { metric, size, bucket, from, to }) {
  const keys = bucketKeys(from, to, bucket)
  const sKeys = seriesFor(size)
  const groups = {}
  for (const r of rows) (groups[bucketKey(r.date, bucket)] ||= []).push(r)
  const data = keys.map((k) => {
    const pt = { key: k, label: bucketLabel(k, bucket) }
    for (const s of sKeys) {
      const a = accumulate(groups[k] || [], s)
      pt[s] = a.bills ? metricValue(metric, a) : metric === 'price' ? null : 0
      pt[s + '_w'] = a.w; pt[s + '_rev'] = a.rev; pt[s + '_bills'] = a.bills
    }
    return pt
  })
  return { data, sKeys }
}

export function statsFor(rows, sizeKey) {
  const a = accumulate(rows, sizeKey)
  const byDay = {}
  for (const l of a.ls) byDay[l.row.date] = (byDay[l.row.date] || 0) + l.w * l.p
  const days = Object.entries(byDay).sort((x, y) => (x[0] < y[0] ? -1 : 1))
  const sorted = [...a.ls].sort((x, y) => (x.row.date < y.row.date ? -1 : x.row.date > y.row.date ? 1 : 0))
  const first = sorted[0]?.p, last = sorted[sorted.length - 1]?.p
  const best = days.reduce((b, d) => (!b || d[1] > b[1] ? d : b), null)
  const hi = a.ls.reduce((b, l) => (!b || l.p > b.p ? l : b), null)
  const lo = a.ls.reduce((b, l) => (!b || l.p < b.p ? l : b), null)
  return {
    bills: a.bills, weight: a.w, revenue: a.rev,
    avgPrice: a.w ? a.rev / a.w : null,
    minPrice: lo?.p ?? null, minDate: lo?.row.date,
    maxPrice: hi?.p ?? null, maxDate: hi?.row.date,
    firstPrice: first ?? null, lastPrice: last ?? null,
    change: first != null && last != null ? last - first : null,
    changePct: first ? ((last - first) / first) * 100 : null,
    activeDays: days.length,
    avgPerDay: days.length ? a.rev / days.length : null,
    bestDay: best,
  }
}

export function tableRows(rows, { size, bucket, from, to }) {
  const keys = bucketKeys(from, to, bucket)
  const groups = {}
  for (const r of rows) (groups[bucketKey(r.date, bucket)] ||= []).push(r)
  const out = []
  for (const k of keys.reverse())
    for (const s of seriesFor(size)) {
      const a = accumulate(groups[k] || [], s)
      if (a.bills) out.push({ key: k + s, label: bucketLabel(k, bucket), size: s, bills: a.bills, w: a.w, rev: a.rev, avg: a.rev / a.w, min: Math.min(...a.prices), max: Math.max(...a.prices) })
    }
  return out
}

// One point per bill line (no aggregation). x is a timestamp; bills on the same day are spread across that day.
export function buildBillChart(rows, { metric, size, vegName }) {
  const sKeys = seriesFor(size)
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : Number(a.billId) - Number(b.billId)))
  const perDay = {}
  for (const r of sorted) perDay[r.date] = (perDay[r.date] || 0) + 1
  const seen = {}
  const data = []
  for (const r of sorted) {
    const i = (seen[r.date] = (seen[r.date] || 0) + 1)
    const pt = { x: parse(r.date).getTime() + (i / (perDay[r.date] + 1)) * DAY, date: r.date, billId: r.billId, veg: vegName ? vegName(r.vegeId) : '' }
    let any = false
    for (const s of sKeys) {
      const a = accumulate([r], s)
      pt[s] = a.bills ? metricValue(metric, a) : null
      pt[s + '_w'] = a.w
      if (a.bills) any = true
    }
    if (any) data.push(pt)
  }
  return { data, sKeys }
}

export function billTable(rows, { size, vegName }) {
  const out = []
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : Number(b.billId) - Number(a.billId)))
  for (const r of sorted)
    for (const s of seriesFor(size)) {
      const a = accumulate([r], s)
      if (a.bills) out.push({ key: r.billId + '|' + r.vegeId + s, date: r.date, billId: r.billId, veg: vegName(r.vegeId), size: s, w: a.w, price: a.rev / a.w, rev: a.rev })
    }
  return out
}
