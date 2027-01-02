import Link from 'next/link'

// Ayrıntı sayfalarından bir üst sayfaya dönüş
export default function BackLink({ href = '/para', label = 'Varlıklar' }: { href?: string; label?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-[14px] font-semibold"
      style={{ color: '#0f5f58', textDecoration: 'none', minHeight: 44, marginLeft: -6, paddingRight: 12 }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      {label}
    </Link>
  )
}
