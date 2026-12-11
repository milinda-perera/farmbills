import { useEffect, useMemo, useState, useCallback } from 'react'
import {
  ResponsiveContainer, ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts'
import { loadData, loadLive } from './sheets'
import {
  PRESETS, METRICS, SIZES, SERIES_META, getRange, buildChart, buildBillChart, billTable, statsFor, tableRows, todayISO,
} from './analytics'

const fmt = (n, d = 0) => (n == null || Number.isNaN(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }))
const rs = (n, d = 0) => (n == null ? '—' : 'Rs ' + fmt(n, d))
const niceDate = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

function Seg({ options, value, onChange }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}

function Kpi({ label, value, sub, tone }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub != null && <div className={'kpi-sub ' + (tone || '')}>{sub}</div>}
    </div>
  )
}

export default function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [veg, setVeg] = useState('all')
  const [metric, setMetric] = useState('price')
  const [size, setSize] = useState('all')
  const [preset, setPreset] = useState('3m')
  const [custom, setCustom] = useState({ from: '', to: todayISO() })
  const [bucketSel, setBucketSel] = useState('bill')

  const [pass, setPass] = useState(() => localStorage.getItem('fb_pass') || sessionStorage.getItem('fb_pass') || '')
  const [live, setLive] = useState(false)
  const [locked, setLocked] = useState(!pass)

  const unlock = useCallback(async (p, remember) => {
    setLoading(true); setError(null)
    try {
      setData(await loadData(p)); setLive(false)
      loadLive().then((d) => { setData(d); setLive(true) }).catch(() => {}) // fall back to snapshot if Google is unreachable
      sessionStorage.setItem('fb_pass', p)
      if (remember) localStorage.setItem('fb_pass', p)
      setPass(p); setLocked(false)
    } catch (e) {
      if (e.message === 'WRONG_PASSPHRASE') {
        localStorage.removeItem('fb_pass'); sessionStorage.removeItem('fb_pass')
        setLocked(true); setError('Wrong passphrase.')
      } else { setError(e.message) }
    } finally { setLoading(false) }
  }, [])
  const refresh = useCallback(async () => {
    setLoading(true)
    try { setData(await loadLive()); setLive(true); setError(null) }
    catch { await unlock(pass, !!localStorage.getItem('fb_pass')) } // vault not open yet / Google unreachable
    finally { setLoading(false) }
  }, [unlock, pass])
  const lock = () => { localStorage.removeItem('fb_pass'); sessionStorage.removeItem('fb_pass'); setPass(''); setData(null); setLocked(true) }
  useEffect(() => { if (pass) unlock(pass, !!localStorage.getItem('fb_pass')) }, []) // eslint-disable-line

  const vegName = (id) => data?.vegetables.find((v) => v.id === id)?.name ?? `#${id}`
  const baseRows = useMemo(() => (data ? data.rows.filter((r) => veg === 'all' || r.vegeId === veg) : []), [data, veg])
  const { from, to } = useMemo(() => getRange(preset, custom, baseRows), [preset, custom, baseRows])
  const rows = useMemo(() => baseRows.filter((r) => r.date >= from && r.date <= to), [baseRows, from, to])
  const bucket = bucketSel
  const raw = bucket === 'bill'

  const chart = useMemo(() => (raw ? buildBillChart(rows, { metric, size, vegName }) : buildChart(rows, { metric, size, bucket, from, to })), [rows, metric, size, bucket, from, to, raw, data]) // eslint-disable-line
  const stats = useMemo(() => chart.sKeys.map((s) => ({ s, st: statsFor(rows, s) })), [rows, chart])
  const tbl = useMemo(() => (raw ? [] : tableRows(rows, { size, bucket, from, to })), [rows, size, bucket, from, to, raw])
  const bills = useMemo(() => (raw ? billTable(rows, { size, vegName }) : []), [rows, size, raw, data]) // eslint-disable-line
  const perVeg = useMemo(() => {
    if (!data || veg !== 'all') return []
    const sk = size === 'split' ? 'all' : size
    return data.vegetables
      .map((v) => ({ v, st: statsFor(rows.filter((r) => r.vegeId === v.id), sk) }))
      .filter((x) => x.st.bills)
      .sort((a, b) => b.st.revenue - a.st.revenue)
  }, [data, rows, veg, size])

  const m = METRICS[metric]
  const invalidCustom = preset === 'custom' && custom.from && custom.to && custom.from > custom.to
  const title = `${m.label} · ${veg === 'all' ? 'All vegetables' : vegName(veg)}`
  const hasData = rows.length > 0 && stats.some((x) => x.st.bills)
  const tickFmt = (v) => (m.money ? fmt(v) : fmt(v))

  if (locked) return <Unlock onSubmit={unlock} loading={loading} error={error} />

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1><span className="logo">🥕</span> Farm Bills <em>Analytics</em></h1>
          <p className="muted">{data ? `${data.rows.length} bill lines · ${data.vegetables.length} vegetables · ${live ? 'live from sheet' : 'saved snapshot'} · ${new Date(data.updated).toLocaleString('en-GB')}` : 'Loading…'}</p>
        </div>
        <div className="row"><button className="btn" onClick={refresh} disabled={loading}>{loading ? 'Loading…' : '↻ Reload'}</button><button className="btn" onClick={lock}>🔒 Lock</button></div>
      </header>

      {error && <div className="card error"><b>Couldn't load the sheet.</b><pre>{error}</pre></div>}

      <section className="card controls">
        <div className="ctl">
          <label>Vegetable</label>
          <select value={veg} onChange={(e) => setVeg(e.target.value)}>
            <option value="all">All vegetables</option>
            {data?.vegetables.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div className="ctl">
          <label>What to plot</label>
          <Seg options={Object.entries(METRICS).map(([id, x]) => ({ id, label: x.label }))} value={metric} onChange={setMetric} />
        </div>
        <div className="ctl">
          <label>Size</label>
          <Seg options={SIZES} value={size} onChange={setSize} />
        </div>
        <div className="ctl">
          <label>Period</label>
          <Seg options={PRESETS} value={preset} onChange={setPreset} />
        </div>
        {preset === 'custom' && (
          <div className="ctl">
            <label>From – To</label>
            <div className="dates">
              <input type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <span>→</span>
              <input type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </div>
          </div>
        )}
        <div className="ctl">
          <label>Group by</label>
          <Seg options={[{ id: 'bill', label: 'Each bill' }, { id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} value={bucketSel} onChange={setBucketSel} />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{title}</h2>
            <p className="muted">{niceDate(from)} → {niceDate(to)} · {raw ? 'every bill is a point' : 'by ' + bucket} · {m.unit}</p>
          </div>
        </div>
        {invalidCustom ? <div className="empty">“From” date is after “To” date.</div>
          : !hasData && !loading ? <div className="empty">No sales found for this selection.</div>
          : (
          <div className="chart">
            <ResponsiveContainer width="100%" height={380}>
              <ComposedChart data={chart.data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                {raw
                  ? <XAxis dataKey="x" type="number" scale="time" domain={[new Date(from + 'T00:00:00Z').getTime(), new Date(to + 'T00:00:00Z').getTime() + 86400000]} tickFormatter={(t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} stroke="var(--axis)" tickLine={false} axisLine={{ stroke: 'var(--grid)' }} minTickGap={40} />
                  : <XAxis dataKey="label" stroke="var(--axis)" tickLine={false} axisLine={{ stroke: 'var(--grid)' }} minTickGap={24} />}
                <YAxis stroke="var(--axis)" tickLine={false} axisLine={false} tickFormatter={tickFmt} width={64} domain={metric === 'price' ? ['auto', 'auto'] : [0, 'auto']} />
                <Tooltip content={<Tip metric={metric} raw={raw} />} cursor={{ fill: 'rgba(255,255,255,.04)' }} />
                {chart.sKeys.length > 1 && <Legend />}
                {chart.sKeys.map((s) => (
                  <Line key={s} type="monotone" dataKey={s} name={SERIES_META[s].label} stroke={SERIES_META[s].color} strokeWidth={2.5} dot={{ r: 4, strokeWidth: 0, fill: SERIES_META[s].color }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {hasData && !invalidCustom && (
        <>
          {stats.map(({ s, st }) => (
            <section className="card" key={s}>
              <div className="card-head">
                <h2>
                  <i className="dot" style={{ background: SERIES_META[s].color }} />
                  Summary{chart.sKeys.length > 1 || s !== 'all' ? ` · ${SERIES_META[s].label}` : ''}
                </h2>
              </div>
              <div className="kpis">
                <Kpi label="Total income" value={rs(st.revenue)} sub={`${st.activeDays} selling day${st.activeDays === 1 ? '' : 's'}`} />
                <Kpi label="Weight sold" value={`${fmt(st.weight, 1)} kg`} sub={`${st.bills} bill${st.bills === 1 ? '' : 's'}`} />
                <Kpi label="Avg unit price" value={rs(st.avgPrice, 2)} sub="weighted by kg" />
                <Kpi label="Price change" value={st.change == null ? '—' : (st.change > 0 ? '+' : '') + fmt(st.change, 2)} sub={st.changePct == null ? null : `${st.changePct > 0 ? '▲' : st.changePct < 0 ? '▼' : ''} ${fmt(Math.abs(st.changePct), 1)}% first → last`} tone={st.change > 0 ? 'up' : st.change < 0 ? 'down' : ''} />
                <Kpi label="Highest price" value={rs(st.maxPrice, 2)} sub={niceDate(st.maxDate)} />
                <Kpi label="Lowest price" value={rs(st.minPrice, 2)} sub={niceDate(st.minDate)} />
                <Kpi label="Avg income / day" value={rs(st.avgPerDay)} sub="on selling days" />
                <Kpi label="Best day" value={st.bestDay ? rs(st.bestDay[1]) : '—'} sub={st.bestDay ? niceDate(st.bestDay[0]) : null} />
              </div>
            </section>
          ))}

          <section className="card">
            <div className="card-head"><h2>{raw ? 'All bills in this period' : `Breakdown by ${bucket}`}</h2></div>
            <div className="tbl-wrap">
              {raw ? (
                <table>
                  <thead><tr><th>Date</th><th>Bill</th><th>Vegetable</th><th>Size</th><th className="r">Weight (kg)</th><th className="r">Unit price</th><th className="r">Income</th></tr></thead>
                  <tbody>
                    {bills.map((r) => (
                      <tr key={r.key}><td>{niceDate(r.date)}</td><td>#{r.billId}</td><td>{r.veg}</td>
                        <td><i className="dot" style={{ background: SERIES_META[r.size].color }} />{r.size === 'all' ? 'All' : SERIES_META[r.size].label}</td>
                        <td className="r">{fmt(r.w, 1)}</td><td className="r">{fmt(r.price, 2)}</td><td className="r strong">{rs(r.rev)}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : (
              <table>
                <thead><tr>
                  <th>Period</th>{size === 'split' && <th>Size</th>}<th className="r">Bills</th><th className="r">Weight (kg)</th>
                  <th className="r">Avg price</th><th className="r">Min</th><th className="r">Max</th><th className="r">Income</th>
                </tr></thead>
                <tbody>
                  {tbl.map((r) => (
                    <tr key={r.key}>
                      <td>{r.label}</td>
                      {size === 'split' && <td><i className="dot" style={{ background: SERIES_META[r.size].color }} />{SERIES_META[r.size].label}</td>}
                      <td className="r">{r.bills}</td><td className="r">{fmt(r.w, 1)}</td>
                      <td className="r">{fmt(r.avg, 2)}</td><td className="r">{fmt(r.min, 2)}</td><td className="r">{fmt(r.max, 2)}</td>
                      <td className="r strong">{rs(r.rev)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )}
            </div>
          </section>

          {veg === 'all' && perVeg.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>By vegetable</h2></div>
              <div className="tbl-wrap">
                <table>
                  <thead><tr><th>Vegetable</th><th className="r">Bills</th><th className="r">Weight (kg)</th><th className="r">Avg price</th><th className="r">Income</th><th className="r">Share</th></tr></thead>
                  <tbody>
                    {perVeg.map(({ v, st }) => {
                      const total = perVeg.reduce((a, x) => a + x.st.revenue, 0)
                      return (
                        <tr key={v.id}>
                          <td>{v.name}</td><td className="r">{st.bills}</td><td className="r">{fmt(st.weight, 1)}</td>
                          <td className="r">{fmt(st.avgPrice, 2)}</td><td className="r strong">{rs(st.revenue)}</td>
                          <td className="r"><span className="bar"><span style={{ width: `${(st.revenue / total) * 100}%` }} /></span>{fmt((st.revenue / total) * 100, 1)}%</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function Tip({ active, payload, label, metric, raw }) {
  if (!active || !payload?.length) return null
  const fmtv = (v) => (metric === 'price' || metric === 'revenue' ? 'Rs ' + fmt(v, metric === 'price' ? 2 : 0) : metric === 'weight' ? fmt(v, 1) + ' kg' : fmt(v))
  return (
    <div className="tip">
      <div className="tip-h">{raw ? `${niceDate(payload[0].payload.date)} · bill #${payload[0].payload.billId} · ${payload[0].payload.veg}` : label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="tip-r"><i className="dot" style={{ background: p.color }} />{p.name}<b>{p.value == null ? '—' : fmtv(p.value)}</b></div>
      ))}
    </div>
  )
}

function Unlock({ onSubmit, loading, error }) {
  const [p, setP] = useState('')
  const [remember, setRemember] = useState(true)
  return (
    <div className="lock">
      <form className="card lock-card" onSubmit={(e) => { e.preventDefault(); if (p) onSubmit(p, remember) }}>
        <div className="lock-logo">🥕</div>
        <h1>Farm Bills <em>Analytics</em></h1>
        <p className="muted">Enter the passphrase to unlock your data.</p>
        <input type="password" autoFocus placeholder="Passphrase" value={p} onChange={(e) => setP(e.target.value)} />
        <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device</label>
        {error && <div className="lock-err">{error}</div>}
        <button className="btn primary" disabled={loading || !p}>{loading ? 'Decrypting…' : 'Unlock'}</button>
      </form>
    </div>
  )
}
