'use client'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { cardInfo, cardPeriod, linkCards, setStatementTotal, type CardData } from '@/lib/cards'

type Props = {
  card: any | null      // düzenlenen kart; yeni kartta null
  plan?: any            // kartı olmayan kart gideri düzenleniyorsa
  data: CardData
  userId: string | null
  onClose: () => void
  onSaved: () => void | Promise<void>
}

// Kart ekle / düzenle / sil — Varlıklar ve Krediler ekranlarında ortak
export default function CardSheet({ card, plan: orphan, data, userId, onClose, onSaved }: Props) {
  const info = card || orphan ? cardInfo(card, data, orphan) : null
  const [f, setF] = useState({
    name: card?.name || orphan?.name?.replace(/ kredi kartı$/i, '') || '',
    bank: card?.bank || orphan?.name?.split(' ')[0] || '',
    due: String(card?.due_day || orphan?.payment_day || ''),
    cut: String(card?.statement_day || ''),
    limit: String(card?.limit_amount || ''),
    estimate: info?.plan ? String(info.plan.amount ?? '') : '',
    month: info && !info.tahmini ? String(info.amount || '') : '',
  })
  const ilkAy = useState(f.month)[0]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  const n = (s: string) => parseFloat(s.replace(',', '.'))
  const due = parseInt(f.due)
  const valid = f.name.trim() && f.bank.trim() && due >= 1 && due <= 31
  const check = (e: any) => { if (e) throw new Error(e.message) }
  const own = userId ? { user_id: userId } : {}

  async function save() {
    if (!valid) return
    setBusy(true); setError(null)
    try {
      const payload = {
        name: f.name.trim(), bank: f.bank.trim(), due_day: due,
        statement_day: parseInt(f.cut) || (due > 10 ? due - 10 : due + 20),
        limit_amount: n(f.limit) || 0, is_active: true, ...own,
      }
      let id = card?.id as number
      if (card) check((await supabase.from('credit_cards').update(payload).eq('id', id)).error)
      else {
        const res = await supabase.from('credit_cards').insert(payload).select().single()
        check(res.error); id = res.data.id
      }

      // Varsayılan aylık tutar = kartın gider planı
      const yeniKartlar = [...data.cards.filter(c => c.id !== id), { ...payload, id }]
      let plan = info?.plan || data.plans.find(p => linkCards(yeniKartlar, data.plans).get(p.id)?.id === id)
      const est = n(f.estimate)
      const planAdi = `${payload.name} (${payload.bank}) Kredi Kartı`
      if (plan) {
        const bagli = linkCards(yeniKartlar, data.plans).get(plan.id)?.id === id
        check((await supabase.from('recurring_expenses').update({
          payment_day: due, amount: est >= 0 ? est : 0, ...(bagli ? {} : { name: planAdi }),
        }).eq('id', plan.id)).error)
      } else if (est > 0) {
        const res = await supabase.from('recurring_expenses').insert({
          name: planAdi, category: 'kk_odeme', amount: est, currency: 'TRY', payment_day: due,
          expense_type: 'recurring', is_variable: true, is_active: true, remind_days_before: 3, ...own,
        }).select().single()
        check(res.error); plan = res.data
      }

      // Bu ayın tutarı yalnızca değiştirildiyse yazılır; boşaltılırsa varsayılana döner
      if (f.month !== ilkAy) {
        const p = cardPeriod(due), v = n(f.month)
        if (v >= 0) {
          await setStatementTotal(id, p.y, p.m, v, userId)
          if (plan) check((await supabase.from('recurring_expense_overrides').upsert(
            { expense_id: plan.id, period_year: p.y, period_month: p.m, amount: v, ...own },
            { onConflict: 'expense_id,period_year,period_month' })).error)
        } else {
          if (plan) check((await supabase.from('recurring_expense_overrides').delete()
            .eq('expense_id', plan.id).eq('period_year', p.y).eq('period_month', p.m)).error)
          await setStatementTotal(id, p.y, p.m, 0, userId)
        }
      }
      await onSaved(); onClose()
    } catch (e: any) { setError('Kaydedilemedi: ' + e.message); setBusy(false) }
  }

  // Kart silinince gelecek aylardaki gideri de kalkar; eski ödemeler kalır
  async function remove() {
    setBusy(true); setError(null)
    try {
      if (info?.plan) check((await supabase.from('recurring_expenses').update({ is_active: false }).eq('id', info.plan.id)).error)
      if (card) check((await supabase.from('credit_cards').update({ is_active: false }).eq('id', card.id)).error)
      await onSaved(); onClose()
    } catch (e: any) { setError('Silinemedi: ' + e.message); setBusy(false) }
  }

  const field = (label: string, k: keyof typeof f, ph: string, num = false, hint?: string) => (
    <label className="flex-1 min-w-0 block">
      <span className="text-[12px] font-medium mb-1 block" style={{ color: 'var(--muted)' }}>{label}</span>
      <input value={f[k]} onChange={e => set(k, e.target.value)} placeholder={ph} inputMode={num ? 'decimal' : undefined} className={`input${num ? ' mono' : ''}`} />
      {hint && <span className="text-[11px] mt-1 block" style={{ color: 'var(--muted)' }}>{hint}</span>}
    </label>
  )
  const per = due >= 1 ? cardPeriod(due) : null

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={card || orphan ? 'Kartı düzenle' : 'Kart ekle'} className="slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ background: 'var(--bg2)', maxHeight: '90vh', overflowY: 'auto', paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
        <div className="flex justify-between items-center mb-3">
          <div className="text-lg font-bold">{card || orphan ? 'Kartı düzenle' : 'Kart ekle'}</div>
          <button onClick={onClose} aria-label="Kapat" className="rounded-xl flex items-center justify-center" style={{ width: 44, height: 44, background: 'var(--bg4)', border: 'none' }}>✕</button>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex gap-3">{field('Kart adı', 'name', 'Örn: Bonus')}{field('Banka', 'bank', 'Örn: Garanti')}</div>
          {field('Her ay varsayılan tutar', 'estimate', 'Örn: 150000', true, 'Ekstresi girilmeyen her ay bu tutar sayılır.')}
          {field(per ? `${due} ${per.ad} ödemesi` : 'Sıradaki ödeme', 'month', 'Boşsa varsayılan tutar', true, 'Ekstre gelince gerçek tutarı yaz, sadece o ayı değiştirir.')}
          <div className="flex gap-3">{field('Son ödeme günü', 'due', '1-31', true)}{field('Ekstre günü', 'cut', '1-31', true)}{field('Limit', 'limit', '0', true)}</div>
        </div>
        {error && <div role="alert" className="text-[13px] mt-3" style={{ color: '#b42318' }}>{error}</div>}
        {confirmDel ? (
          <div className="mt-4 rounded-xl p-3" style={{ background: '#fdf0ee' }}>
            <div className="text-[14px]" style={{ color: 'var(--text)' }}>Kart ve aylık gideri kaldırılsın mı? Geçmiş ödemeler kalır.</div>
            <div className="flex gap-2 mt-3">
              <button onClick={() => setConfirmDel(false)} className="btn-outline flex-1 py-2.5 text-sm">Vazgeç</button>
              <button onClick={remove} disabled={busy} className="btn-danger flex-1 py-2.5 text-sm">{busy ? 'Siliniyor...' : 'Kartı sil'}</button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2 mt-4">
            {(card || orphan) && <button onClick={() => setConfirmDel(true)} className="btn-outline py-3 px-5 text-sm" style={{ color: '#b42318' }}>Sil</button>}
            <button onClick={save} disabled={busy || !valid} className="btn-primary flex-1 py-3 text-sm">{busy ? 'Kaydediliyor...' : 'Kaydet'}</button>
          </div>
        )}
      </div>
    </div>
  )
}
