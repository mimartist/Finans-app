'use client'
import { usePathname } from 'next/navigation'
import Dashboard, { type DashboardView } from '@/components/Dashboard'

// Bugün, Para ve Plan aynı veriyi kullanır. Ortak düzende tek bir Dashboard
// açık kalır; sekme değişince veri yeniden yüklenmez, yalnızca görünüm değişir.
export default function AnaLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const view: DashboardView = path === '/para' ? 'para' : path === '/plan' ? 'plan' : 'bugun'
  return (
    <>
      <Dashboard view={view} />
      {children}
    </>
  )
}
