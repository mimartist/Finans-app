'use client'

// Varlık dağılımı halkası. Dilimler açılışta sırayla dolar.
export default function Donut({ parts, center, sub }: {
  parts: { label: string; value: number; color: string }[]
  center: React.ReactNode
  sub?: React.ReactNode
}) {
  const R = 54, C = 2 * Math.PI * R, GAP = 3
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1
  let acc = 0
  return (
    <div className="dn-wrap">
      <svg viewBox="0 0 140 140" className="dn-svg" role="img" aria-label="Varlık dağılımı">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#efefea" strokeWidth="16" />
        {parts.filter(p => p.value > 0).map((p, i) => {
          const len = (p.value / total) * C
          const el = (
            <circle key={p.label} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="16"
              strokeDasharray={`${Math.max(0, len - GAP)} ${C}`} strokeDashoffset={-acc}
              transform="rotate(-90 70 70)" className="dn-seg" style={{ animationDelay: `${i * 120}ms` }} />
          )
          acc += len
          return el
        })}
      </svg>
      <div className="dn-center">
        <div>{center}</div>
        {sub && <div className="dn-sub">{sub}</div>}
      </div>
    </div>
  )
}
