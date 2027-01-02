'use client'
import CoinLoader from '@/components/CoinLoader'
import { useEffect, useState } from 'react'
import BottomNav from '@/components/BottomNav'
import { supabase, fmt, localDateStr } from '@/lib/supabase'
import { IconCheck } from '@/components/Icons'

type Project = {
  id: number
  name: string
  client?: string
  contract_amount?: number
  vat_rate: number
  collected: number
  status: string
  start_date?: string
  end_date?: string
  notes?: string
}

type Row = { date?: string; label: string; amount: number; done: boolean }

const emptyForm = { name: '', client: '', contract_amount: '', vat: true, collected: '', end_date: '', status: 'devam' }

const short = (n: number) => {
  const a = Math.abs(n), s = n < 0 ? '−' : ''
  if (a < 500) return '₺0'
  return a >= 1e6 ? `${s}₺${(a / 1e6).toFixed(2).replace('.', ',')}M` : `${s}₺${Math.round(a / 1e3)}k`
}
const tl = (n: number) => `${n < 0 ? '−' : ''}${fmt(Math.abs(Math.round(n)))}`.replace(/,00$/, '')
const GREEN = '#0f5f58', RED = '#b42318'

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [debts, setDebts] = useState<any[]>([])
  const [expenses, setExpenses] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [rates, setRates] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<number | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  async function load() {
    const [pr, db, ex, py, rt] = await Promise.all([
      supabase.from('projects').select('*').order('name'),
      supabase.from('debt_records').select('*').eq('type', 'alacak').eq('is_settled', false),
      supabase.from('recurring_expenses').select('*').eq('is_active', true),
      supabase.from('recurring_payments').select('*').eq('is_paid', true),
      supabase.from('exchange_rates').select('*').order('date', { ascending: false }).limit(1),
    ])
    setProjects(pr.data || []); setDebts(db.data || [])
    setExpenses(ex.data || []); setPayments(py.data || [])
    setRates(rt.data?.[0] || null)
    setLoading(false)
  }
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setUserId(session?.user?.id ?? null))
    load()
  }, [])

  const toTry = (a: number, c: string) => a * (c === 'EUR' ? rates?.eur_try || 1 : c === 'USD' ? rates?.usd_try || 1 : 1)

  function openAdd() { setEditId(null); setForm(emptyForm); setShowForm(true) }
  function openEdit(p: Project) {
    setEditId(p.id)
    setForm({
      name: p.name, client: p.client || '', contract_amount: String(p.contract_amount || ''), vat: p.vat_rate > 0,
      collected: String(p.collected || ''), end_date: p.end_date || '', status: p.status || 'devam',
    })
    setShowForm(true)
  }

  async function handleSave() {
    if (!form.name) return
    setSaving(true)
    const payload = {
      name: form.name, client: form.client || null,
      contract_amount: parseFloat(form.contract_amount) || 0,
      vat_rate: form.vat ? (projects.find(p => p.id === editId)?.vat_rate || 20) : 0,
      collected: parseFloat(form.collected) || 0,
      end_date: form.end_date || null, status: form.status,
      ...(userId ? { user_id: userId } : {}),
    }
    const { error } = editId
      ? await supabase.from('projects').update(payload).eq('id', editId)
      : await supabase.from('projects').insert({ ...payload, start_date: localDateStr() })
    setSaving(false)
    if (error) { alert('Hata: ' + error.message); return }
    setShowForm(false)
    await load()
  }

  if (loading) return <CoinLoader />

  const hesap = (p: Project) => {
    const vat = 1 + (p.vat_rate || 0) / 100
    const sozlesme = (p.contract_amount || 0) * vat
    const alacaklar = debts.filter(d => d.project_id === p.id && !d.is_recurring)
    const gelecek = alacaklar.reduce((s, d) => s + toTry(d.amount, d.currency), 0)
    const giderler = expenses.filter(e => e.project_id === p.id)
    // Ödenen tutar giderin kendi para biriminde tutulur
    const odenenOf = (e: any) => Math.min(payments.filter(x => x.expense_id === e.id).reduce((s, x) => s + (Number(x.amount) || 0), 0), e.amount)
    const maliyet = giderler.reduce((s, e) => s + toTry(e.amount, e.currency), 0)
    const odenen = giderler.reduce((s, e) => s + toTry(odenenOf(e), e.currency), 0)
    const maliyetHaric = giderler.reduce((s, e) => s + toTry(e.amount, e.currency) / (1 + (e.vat_rate || 0) / 100), 0)
    const tahsil = Number(p.collected) || 0
    // Tahsilat ve bekleyen alacak sözleşmeyi aşıyorsa aradaki ek iştir
    const fark = sozlesme - tahsil - gelecek
    return {
      p, sozlesme, tahsil, gelecek, maliyet, odenen, odenecek: Math.max(0, maliyet - odenen), fark,
      kar: (p.contract_amount || 0) - maliyetHaric, maliyetHaric, alacaklar, giderler, odenenOf,
    }
  }
  const hepsi = projects.map(hesap)
  const devam = hepsi.filter(h => h.p.status !== 'bitti')
  const biten = hepsi.filter(h => h.p.status === 'bitti')
  const gruplar = Array.from(new Set(devam.map(h => h.p.client || h.p.name)))
  const topla = (l: typeof hepsi, k: 'gelecek' | 'odenecek' | 'kar') => l.reduce((s, h) => s + h[k], 0)

  const satir = (h: (typeof hepsi)[number]) => {
    const { p } = h
    const isOpen = open === p.id
    const marj = p.contract_amount ? (h.kar / p.contract_amount) * 100 : 0
    const pct = h.tahsil + h.gelecek > 0 ? (h.tahsil / (h.tahsil + h.gelecek)) * 100 : 0
    const ad = p.client && p.name.startsWith(p.client + ' ') ? p.name.slice(p.client.length + 1) : p.name
    const rows: Row[] = [
      ...(h.tahsil > 0 ? [{ date: p.start_date, label: 'Tahsil edilen toplam', amount: h.tahsil, done: true }] : []),
      ...h.alacaklar.map(d => ({ date: d.due_date, label: d.description || d.person_name, amount: toTry(d.amount, d.currency), done: false })),
      // Kısmen ödenen gider iki satırdır: ödenen ve kalan
      ...h.giderler.flatMap(e => {
        const od = h.odenenOf(e), kalan = e.amount - od, label = e.name.replace(/^[^—]*— /, '')
        return [
          ...(od > 0.01 ? [{ date: e.expense_date, label, amount: -toTry(od, e.currency), done: true }] : []),
          ...(kalan > 0.01 ? [{ date: e.expense_date, label, amount: -toTry(kalan, e.currency), done: false }] : []),
        ]
      }),
    ].sort((a, b) => Number(b.done) - Number(a.done) || (a.date || '9999').localeCompare(b.date || '9999'))

    return (
      <div key={p.id} style={{ borderTop: '1px solid var(--border)' }}>
        <button onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}
          className="w-full text-left px-4 py-3" style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
          <div className="flex justify-between gap-3">
            <div className="text-[15px] font-semibold min-w-0" style={{ color: 'var(--text)' }}>{ad}</div>
            <div className="text-right flex-none">
              <div className="num text-[15px] font-semibold" style={{ color: h.kar >= 0 ? GREEN : RED }}>{short(h.kar)}</div>
              <div className="text-[11px]" style={{ color: 'var(--muted)' }}>{h.giderler.length === 0 ? 'maliyet girilmemiş' : `kâr · %${marj.toFixed(0)}`}</div>
            </div>
          </div>
          <div className="progress-wrap mt-2"><div className="progress-bar" style={{ width: `${pct}%`, background: '#0f766e' }} /></div>
          <div className="text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>
            {short(h.tahsil)} tahsil edildi
            {h.gelecek > 0 && ` · ${short(h.gelecek)} gelecek`}
            {h.odenecek > 0 && <span style={{ color: '#9a3412' }}> · {short(h.odenecek)} ödenecek</span>}
          </div>
        </button>

        {isOpen && (
          <div className="px-4 pb-4">
            <div className="rounded-xl p-3 mb-3" style={{ background: 'var(--bg4)' }}>
              {([
                ['Sözleşme (KDV dahil)', h.sozlesme, 'var(--text)'],
                ['Tahsil edilen', h.tahsil, GREEN],
                ['Gelecek', h.gelecek, GREEN],
                ...(h.fark > 1000 ? [['Alacaklara yazılmamış kısım', h.fark, RED]] : []),
                ...(h.fark < -1000 ? [['Sözleşme üstü ek iş', -h.fark, 'var(--text)']] : []),
                ['Firmalara ödenen', h.odenen, 'var(--text)'],
                ['Firmalara ödenecek', h.odenecek, '#9a3412'],
                ['Bu işten şu an elinde', h.tahsil - h.odenen, h.tahsil >= h.odenen ? GREEN : RED],
                ['İş kapanınca elinde', h.tahsil + h.gelecek - h.maliyet, h.tahsil + h.gelecek >= h.maliyet ? GREEN : RED],
              ] as [string, number, string][]).map(([l, v, c]) => (
                <div key={l} className="flex justify-between py-1">
                  <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{l}</span>
                  <span className="num text-[13px] font-semibold" style={{ color: c }}>{tl(v)}</span>
                </div>
              ))}
            </div>
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-2 py-2" style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
                <div style={{ width: 16, flexShrink: 0 }}>{r.done && <IconCheck color={GREEN} size={14} strokeWidth={3} />}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] truncate" style={{ color: 'var(--text)' }}>{r.label}</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                    {r.date ? new Date(r.date).toLocaleDateString('tr-TR') : 'tarihsiz'}{!r.done && ' · bekliyor'}
                  </div>
                </div>
                <div className="num text-[13px] font-semibold flex-none" style={{ color: r.amount >= 0 ? GREEN : 'var(--text)' }}>{r.amount > 0 ? '+' : ''}{tl(r.amount)}</div>
              </div>
            ))}
            <div className="text-[11px] mt-2" style={{ color: 'var(--muted)' }}>Kâr KDV hariç, diğer tutarlar KDV dahil.</div>
            <button onClick={() => openEdit(p)} className="btn-outline w-full mt-3 py-2.5 text-sm">Projeyi düzenle</button>
          </div>
        )}
      </div>
    )
  }

  const field = (label: string, k: 'name' | 'client' | 'contract_amount' | 'collected' | 'end_date', type = 'text', ph = '') => (
    <div className="flex-1 min-w-0">
      <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>{label}</label>
      <input value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} type={type} placeholder={ph} className="input" />
    </div>
  )

  return (
    <div className="app-layout">
      <div className="bg-blobs" />
      <BottomNav />
      <div className="app-main pb-32 page-enter">
        <div className="flex justify-between items-center px-5 pt-6 pb-4">
          <div>
            <div className="text-[11px] font-medium" style={{ color: 'var(--muted)' }}>Finans</div>
            <div className="text-xl font-extrabold" style={{ color: 'var(--text)' }}>Projeler</div>
          </div>
          <button onClick={openAdd} className="text-[12px] font-semibold px-3 py-1.5 rounded-xl" style={{ background: 'var(--accent)', color: '#fff' }}>+ Proje</button>
        </div>

        {projects.length === 0 && (
          <div className="v2-card mx-4 p-6 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
            Henüz proje yok. Ekledikten sonra alacak ve giderleri projeye bağlayabilirsin.
          </div>
        )}

        {gruplar.map(g => {
          const liste = devam.filter(h => (h.p.client || h.p.name) === g)
          const gelecek = topla(liste, 'gelecek'), odenecek = topla(liste, 'odenecek'), kar = topla(liste, 'kar')
          return (
            <div key={g} className="v2-card mx-4 mb-4 overflow-hidden">
              <div className="px-4 pt-4 pb-3">
                <div className="flex justify-between items-baseline">
                  <h2 className="text-lg font-bold m-0">{g}</h2>
                  <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{liste.length} iş</span>
                </div>
                <div className="v2-stats">
                  {([['Gelecek', gelecek, GREEN], ['Ödenecek', odenecek, '#9a3412'], ['Toplam kâr', kar, kar >= 0 ? GREEN : RED]] as const).map(([l, v, c]) => (
                    <div key={l}><div className="v2-stat-l">{l}</div><div className="num v2-stat-v" style={{ color: c }}>{short(v)}</div></div>
                  ))}
                </div>
                <div className="text-[13px] mt-3" style={{ color: 'var(--muted)' }}>
                  Kapanınca cebine {gelecek >= odenecek ? 'girecek' : 'çıkacak'}: <b className="num" style={{ color: gelecek >= odenecek ? GREEN : RED }}>{short(Math.abs(gelecek - odenecek))}</b>
                </div>
              </div>
              {liste.map(satir)}
            </div>
          )
        })}

        {biten.length > 0 && (
          <div className="v2-card mx-4 mb-4 overflow-hidden" style={{ opacity: .8 }}>
            <h2 className="text-base font-bold m-0 px-4 py-3">Bitenler</h2>
            {biten.map(satir)}
          </div>
        )}

        {showForm && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass-bold slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
              <div className="flex justify-between items-center mb-4">
                <div className="text-sm font-semibold">{editId ? 'Projeyi Düzenle' : 'Yeni Proje'}</div>
                <button onClick={() => setShowForm(false)} aria-label="Kapat" className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--glass-fill-soft)' }}>✕</button>
              </div>
              <div className="flex flex-col gap-3">
                {field('Proje adı', 'name', 'text', 'Örn: Ofis tadilatı')}
                {field('Müşteri', 'client', 'text', 'Aynı müşterinin işleri birlikte görünür')}
                <div className="flex gap-3">
                  {field('Sözleşme (KDV hariç)', 'contract_amount', 'number', '0')}
                  {field('Tahsil edilen', 'collected', 'number', '0')}
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={form.vat} onChange={e => setForm(f => ({ ...f, vat: e.target.checked }))} className="w-4 h-4 rounded accent-[#0d9488]" />
                  <span style={{ color: 'var(--muted)' }}>Faturaya KDV eklenecek</span>
                </label>
                <div className="flex gap-3">
                  {field('Bitiş', 'end_date', 'date')}
                  <div className="flex-1 min-w-0">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Durum</label>
                    <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className="input">
                      <option value="devam">Devam ediyor</option><option value="bitti">Bitti</option>
                    </select>
                  </div>
                </div>
              </div>
              <button onClick={handleSave} disabled={saving || !form.name} className="btn-primary w-full mt-4 py-3">{saving ? 'Kaydediliyor...' : 'Kaydet'}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
