'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import QuickAdd from './QuickAdd'
import { IconHome, IconWallet, IconTrendUp, IconPlus, IconSettings } from './Icons'

const NAVY = '#1e3a5f'
const MUTED = '#5b6170'

// Varlıklar sekmesi, ayrıntı sayfalarında da seçili görünür
const PARA_ROUTES = ['/para', '/accounts', '/investments', '/debts', '/loans', '/recurring', '/projects']

const TABS = [
  { href: '/', label: 'Bugün', Icon: IconHome, slot: 0 },
  { href: '/para', label: 'Varlıklar', Icon: IconWallet, slot: 1 },
  { href: '/plan', label: 'Plan', Icon: IconTrendUp, slot: 3 },
  { href: '/settings', label: 'Ayarlar', Icon: IconSettings, slot: 4 },
]

function activeHref(pathname: string) {
  if (PARA_ROUTES.includes(pathname)) return '/para'
  return TABS.find(t => t.href === pathname)?.href ?? '/'
}

export default function BottomNav() {
  const pathname = usePathname()
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const active = activeHref(pathname)
  const activeSlot = TABS.find(t => t.href === active)?.slot ?? 0

  return (
    <>
      {/* Masaüstü kenar çubuğu */}
      <aside className="app-sidebar">
        <div className="px-6 mb-8 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-extrabold text-white" style={{ background: NAVY }}>F</div>
          <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>Finans</div>
        </div>
        <nav className="flex flex-col gap-1 px-4" aria-label="Ana menü">
          {TABS.map(t => {
            const on = t.href === active
            return (
              <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
                className="flex items-center gap-3 px-3 rounded-xl text-sm"
                style={{ minHeight: 44, background: on ? '#e6edf5' : 'transparent', color: on ? NAVY : MUTED, fontWeight: on ? 700 : 500, textDecoration: 'none', transition: 'background .2s, color .2s' }}>
                <t.Icon color={on ? NAVY : MUTED} size={20} strokeWidth={1.9} />
                <span>{t.label}</span>
              </Link>
            )
          })}
          <button onClick={() => setShowQuickAdd(true)} className="nav-plus flex items-center gap-3 px-3 rounded-xl text-sm font-semibold mt-4"
            style={{ minHeight: 44, background: '#0f766e', color: '#fff', border: 'none', cursor: 'pointer' }}>
            <IconPlus color="#fff" size={20} strokeWidth={2.4} />
            <span>Ekle</span>
          </button>
        </nav>
      </aside>

      {/* Telefon: yüzen hap, ortada + */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 bottom-nav-mobile" aria-label="Ana menü"
        style={{ display: 'flex', justifyContent: 'center', padding: '0 16px calc(env(safe-area-inset-bottom, 0px) + 14px)' }}>
        <div className="nav-pill" style={{
          position: 'relative', width: '100%', maxWidth: 440, padding: 6, borderRadius: 9999,
          background: '#ffffff', border: '1px solid #e8e8e2', boxShadow: '0 10px 30px rgba(30,58,95,0.16)',
          display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 2, alignItems: 'center',
        }}>
          {/* Seçili sekmenin vurgusu sekmeler arasında kayar */}
          <div aria-hidden="true" className="nav-indicator" style={{
            position: 'absolute', top: 6, bottom: 6, left: 6,
            width: 'calc((100% - 12px - 8px) / 5)', borderRadius: 9999, background: '#e6edf5',
            transform: `translateX(calc(${activeSlot} * (100% + 2px)))`,
          }} />
          {[0, 1, 2, 3, 4].map(slot => {
            if (slot === 2) return (
              <button key="plus" onClick={() => setShowQuickAdd(true)} aria-label="Ekle" className="nav-plus"
                style={{ justifySelf: 'center', width: 54, height: 54, borderRadius: 27, border: 'none', cursor: 'pointer',
                  background: '#0f766e', boxShadow: '0 6px 16px rgba(15,118,110,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <IconPlus color="#fff" size={24} strokeWidth={2.4} />
              </button>
            )
            const t = TABS.find(x => x.slot === slot)!
            const on = t.href === active
            return (
              <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
                style={{ position: 'relative', minHeight: 54, borderRadius: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                  fontSize: 11, fontWeight: on ? 700 : 500, color: on ? NAVY : MUTED, textDecoration: 'none', transition: 'color .25s' }}>
                <t.Icon color={on ? NAVY : MUTED} size={20} strokeWidth={1.9} />
                {t.label}
              </Link>
            )
          })}
        </div>
      </nav>

      {showQuickAdd && <QuickAdd onClose={() => setShowQuickAdd(false)} />}
    </>
  )
}
