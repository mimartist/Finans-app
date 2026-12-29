'use client'

import { useMemo, useRef, useState } from 'react'

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

type Props = {
  start: number                     // bugünkü bakiye
  series: number[]                  // her ay sonu bakiye
  startYear: number
  startMonth: number                // 1–12
  events?: { i: number; label: string }[]   // büyük girişler (hakediş vb.)
  compare?: number[]                // karşılaştırma eğrisi (kesikli, gri)
  targets?: { i: number; v: number; ok: boolean }[]   // kontrol noktaları
  months?: number
  format: (n: number) => string
}

// Bakiye eğrisi: bugünden paranın bittiği aya (ya da 36 aya) kadar.
// Parmakla üzerinde gezinince o ayın bakiyesi görünür.
export default function BalanceChart({ start, series, startYear, startMonth, events = [], compare, targets = [], months = 36, format }: Props) {
  const W = 340, H = 150, PT = 14, PB = 22
  const pts = useMemo(() => [start, ...series.slice(0, months)].map(v => Math.max(0, v)), [start, series, months])
  const cmp = useMemo(() => compare ? [start, ...compare.slice(0, pts.length - 1)].map(v => Math.max(0, v)) : null, [start, compare, pts.length])
  const max = Math.max(...pts, ...(cmp || []), ...targets.filter(t => t.i < pts.length).map(t => t.v), 1)
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * W
  const y = (v: number) => PT + (1 - v / max) * (H - PT - PB)
  const [hover, setHover] = useState<number | null>(null)
  const ref = useRef<SVGSVGElement>(null)

  // Yumuşak eğri (Catmull-Rom → Bézier)
  const curve = (arr: number[]) => {
    const P = arr.map((v, i) => [x(i), y(v)])
    let d = `M${P[0][0]},${P[0][1]}`
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
      d += ` C${c1[0]},${Math.min(H - PB, c1[1])} ${c2[0]},${Math.min(H - PB, c2[1])} ${p2[0]},${p2[1]}`
    }
    return d
  }
  const line = useMemo(() => curve(pts), [pts]) // eslint-disable-line
  const cmpLine = useMemo(() => cmp ? curve(cmp) : null, [cmp]) // eslint-disable-line

  const ayAdi = (i: number) => {
    const t = startMonth - 1 + i
    const yy = startYear + Math.floor(t / 12)
    return { ad: AY[t % 12], yil: yy }
  }
  // Çeyrek başları (Oca/Nis/Tem/Eki); uzun aralıkta yalnızca Oca/Tem. Oca yıl olarak yazılır.
  const ticks = pts.map((_, i) => i).filter(i => {
    if (i < 2) return false
    const mo = (startMonth - 1 + i) % 12
    return pts.length > 24 ? mo % 6 === 0 : mo % 3 === 0
  })
  const onMove = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return
    const i = Math.round(((clientX - r.left) / r.width) * (pts.length - 1))
    setHover(Math.max(0, Math.min(pts.length - 1, i)))
  }

  const h = hover
  return (
    <div className="bc-wrap">
      <div className="bc-readout">
        {h === null ? <span>&nbsp;</span> : (
          <span><b>{ayAdi(h).ad} {ayAdi(h).yil}</b> · {format(pts[h])}{cmp ? <span style={{ color: '#9aa0aa' }}> · işsiz {format(cmp[h])}</span> : null}</span>
        )}
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="bc-svg"
        onPointerDown={e => onMove(e.clientX)} onPointerMove={e => onMove(e.clientX)} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="bcFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f766e" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0f766e" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map(f => (
          <line key={f} x1="0" x2={W} y1={PT + f * (H - PT - PB)} y2={PT + f * (H - PT - PB)} stroke="#e7e7e1" strokeDasharray="2 4" />
        ))}
        {cmpLine && <path d={cmpLine} fill="none" stroke="#9aa0aa" strokeWidth="1.6" strokeDasharray="4 4" className="bc-area" />}
        <path d={`${line} L${x(pts.length - 1)},${H - PB} L0,${H - PB} Z`} fill="url(#bcFill)" className="bc-area" />
        <path d={line} fill="none" stroke="#0f766e" strokeWidth="2.4" strokeLinecap="round" className="bc-line" pathLength={1} />
        {events.filter(ev => ev.i < pts.length).map(ev => (
          <g key={ev.i + ev.label} className="bc-ev">
            <circle cx={x(ev.i)} cy={y(pts[ev.i])} r="4" fill="#fff" stroke="#1e3a5f" strokeWidth="2" />
            <text x={Math.min(W - 4, Math.max(4, x(ev.i)))} y={y(pts[ev.i]) - 9} textAnchor={x(ev.i) > W - 40 ? 'end' : x(ev.i) < 40 ? 'start' : 'middle'} className="bc-evt">{ev.label}</text>
          </g>
        ))}
        {targets.filter(t => t.i < pts.length).map(t => (
          <g key={'t' + t.i} className="bc-ev">
            <rect x={x(t.i) - 4} y={y(t.v) - 4} width="8" height="8" transform={`rotate(45 ${x(t.i)} ${y(t.v)})`}
              fill={t.ok ? '#fff' : '#fdecea'} stroke={t.ok ? '#0f766e' : '#b42318'} strokeWidth="1.8" />
          </g>
        ))}
        {pts[pts.length - 1] <= 0 && (
          <circle cx={x(pts.length - 1)} cy={y(0)} r="4.5" fill="#b42318" />
        )}
        {h !== null && (
          <g>
            <line x1={x(h)} x2={x(h)} y1={PT - 6} y2={H - PB} stroke="#16181d" strokeOpacity=".25" />
            <circle cx={x(h)} cy={y(pts[h])} r="5" fill="#0f766e" stroke="#fff" strokeWidth="2" />
          </g>
        )}
        <text x={0} y={H - 6} textAnchor="start" className="bc-tick">Bugün</text>
        {ticks.map(i => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i >= pts.length - 2 ? 'end' : 'middle'} className="bc-tick" style={ayAdi(i).ad === 'Oca' ? { fontWeight: 600, fill: '#5b6170' } : undefined}>
            {ayAdi(i).ad === 'Oca' ? String(ayAdi(i).yil) : ayAdi(i).ad}
          </text>
        ))}
      </svg>
    </div>
  )
}
