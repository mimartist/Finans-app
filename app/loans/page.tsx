'use client'
import CoinLoader from '@/components/CoinLoader'
import { IconEdit, IconTrash } from '@/components/Icons'
import { useEffect, useState } from 'react'
import BottomNav from '@/components/BottomNav'
import { supabase, fmt, daysUntil, daysUntilLabel, localDateStr, isActiveInMonth, isLoanPayment } from '@/lib/supabase'
import type { Loan, CreditCard, CreditCardStatement, CreditCardTransaction, ExchangeRate } from '@/lib/supabase'
import { EXPENSE_CATEGORIES, CATEGORY_GROUPS } from '@/lib/categories'
import { linkCards, cardMonthAmount, addCardSpend, adjustStatement, setStatementTotal } from '@/lib/cards'
import OcrUpload from '@/components/OcrUpload'

const emptyLoan = {
  name: '', bank: '', type: 'ihtiyac', currency: 'TRY', original_amount: '',
  remaining_amount: '', monthly_payment: '', payment_day: '', total_installments: '',
  paid_installments: '', interest_rate: '', start_date: '', end_date: '', collateral: '', notes: '',
}

const emptyTx = {
  transaction_date: localDateStr(),
  description: '', category: '', amount: '', currency: 'TRY',
}

const emptyCard = {
  name: '', bank: '', credit_limit: '', currency: 'TRY', due_day: '', statement_day: '', current_spending: '', monthly_estimate: '',
}

export default function LoansPage() {
  const [loans, setLoans] = useState<Loan[]>([])
  const [cards, setCards] = useState<CreditCard[]>([])
  const [statements, setStatements] = useState<CreditCardStatement[]>([])
  const [plans, setPlans] = useState<any[]>([])        // kk_odeme giderleri: kartların aylık tahmini
  const [overrides, setOverrides] = useState<any[]>([]) // bu ay için girilen tutarlar
  const [kkPays, setKkPays] = useState<any[]>([])       // bu yıl ve sonrası ödemeler (kart dönemi için)
  const [transactions, setTransactions] = useState<CreditCardTransaction[]>([])
  const [eurTry, setEurTry] = useState<number>(0)
  const [usdTry, setUsdTry] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState(emptyLoan)
  const [saving, setSaving] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null)
  const [paidLoans, setPaidLoans] = useState<any[]>([])
  const [userId, setUserId] = useState<string | null>(null)

  // Credit card form state
  const [showCardForm, setShowCardForm] = useState(false)
  const [editCardId, setEditCardId] = useState<number | null>(null)
  const [cardForm, setCardForm] = useState(emptyCard)
  const [cardSaving, setCardSaving] = useState(false)
  const [cardDeleteConfirm, setCardDeleteConfirm] = useState<number | null>(null)

  // Credit card transaction state
  const [txFormCardId, setTxFormCardId] = useState<number | null>(null)
  const [txForm, setTxForm] = useState(emptyTx)
  const [txSaving, setTxSaving] = useState(false)
  const [txEditId, setTxEditId] = useState<number | null>(null)
  const [expandedCards, setExpandedCards] = useState<Set<number>>(new Set())
  const [txDeleteConfirm, setTxDeleteConfirm] = useState<number | null>(null)

  async function load() {
    const now = new Date()
    const [{ data: lns }, { data: crd }, { data: stm }, { data: rates }, { data: txs }, { data: paidThisMonth }, { data: kk }, ovr, { data: yearPays }] = await Promise.all([
      supabase.from('loans').select('*').eq('is_active', true).order('monthly_payment', { ascending: false }),
      supabase.from('credit_cards').select('*').eq('is_active', true),
      supabase.from('credit_card_statements').select('*').gte('period_year', now.getFullYear()),
      supabase.from('exchange_rates').select('eur_try, usd_try').order('date', { ascending: false }).limit(1),
      supabase.from('credit_card_transactions').select('*').order('transaction_date', { ascending: false }),
      supabase.from('recurring_payments').select('*').eq('period_year', now.getFullYear()).eq('period_month', now.getMonth() + 1).eq('is_paid', true),
      supabase.from('recurring_expenses').select('*').eq('is_active', true).eq('category', 'kk_odeme'),
      supabase.from('recurring_expense_overrides').select('*').gte('period_year', now.getFullYear()),
      supabase.from('recurring_payments').select('*').gte('period_year', now.getFullYear()).eq('is_paid', true),
    ])
    setKkPays(yearPays || []); setPlans(kk || []); setOverrides(ovr?.data || [])
    setLoans(lns || []); setCards(crd || []); setStatements(stm || []); setTransactions(txs || [])
    setPaidLoans(paidThisMonth || [])
    if (rates?.[0]?.eur_try) setEurTry(rates[0].eur_try)
    if ((rates?.[0] as any)?.usd_try) setUsdTry((rates![0] as any).usd_try)
    setLoading(false)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null)
    })
    load()
  }, [])

  const toTry = (loan: Loan, amount: number) => loan.currency === 'EUR' ? amount * eurTry : loan.currency === 'USD' ? amount * usdTry : amount
  // Bu ay gerçekten ödenecek taksitler: başlamamış ya da bitmiş planlar sayılmaz
  const txTry = (a: number, c: string) => c === 'EUR' ? a * eurTry : c === 'USD' ? a * usdTry : a
  const nowD = new Date()
  const totalMonthly = loans
    .filter(l => isActiveInMonth(l.start_date, l.end_date, nowD.getFullYear(), nowD.getMonth() + 1))
    .reduce((s, l) => s + toTry(l, l.monthly_payment), 0)
  const totalRemaining = loans.reduce((s, l) => s + toTry(l, l.remaining_amount || 0), 0)
  // Kart ↔ aylık plan. Bugün ve Plan ekranlarıyla aynı hesap (lib/cards.ts)
  const planOf = linkCards(cards, plans)
  // Kartın sıradaki ödeme ayı: bu ayın son ödeme günü geçtiyse gelecek ay
  const cardPeriod = (dueDay: number) => {
    const d = new Date(nowD.getFullYear(), nowD.getMonth() + (nowD.getDate() > dueDay ? 1 : 0), 1)
    return { y: d.getFullYear(), m: d.getMonth() + 1 }
  }
  const ayAdi = (y: number, m: number) => new Date(y, m - 1, 1).toLocaleDateString('tr-TR', { month: 'long' })
  const cardInfo = (card: CreditCard) => {
    const plan = plans.find(p => planOf.get(p.id)?.id === card.id)
    const ay = (s: any, y: number, m: number) => s.card_id === card.id && s.period_year === y && s.period_month === m
    const { y, m } = cardPeriod(card.due_day || 31)
    const stmt = statements.find(s => ay(s, y, m))
    const next = new Date(y, m, 1)
    const nextStmt = statements.find(s => ay(s, next.getFullYear(), next.getMonth() + 1))
    const ovr = plan ? overrides.find(o => o.expense_id === plan.id && o.period_year === y && o.period_month === m) : null
    const amount = cardMonthAmount(Number(plan?.amount) || 0, ovr ? Number(ovr.amount) : null, stmt?.total_amount)
    const recs = kkPays.filter(p => p.period_year === y && p.period_month === m).filter(p => (plan && p.expense_id === plan.id) || p.notes === `cc_${card.id}`)
    const odenen = recs.reduce((s, p) => s + (Number(p.amount) || 0), 0)
    const paid = recs.length > 0 ? odenen >= amount - 0.01 : stmt?.is_paid === true
    // Girilmiş bir rakam yoksa gösterilen tutar tahmindir
    const tahmini = !ovr && (stmt?.total_amount || 0) < (Number(plan?.amount) || 0)
    return { ay: ayAdi(y, m), plan, stmt, nextStmt, ovr, amount, odenen, paid, tahmini }
  }
  const totalKK = cards.reduce((s, c) => s + cardInfo(c).amount, 0)

  const progressPct = (loan: Loan) => {
    if (!loan.total_installments) return 0
    return Math.round((loan.paid_installments / loan.total_installments) * 100)
  }

  function openAdd() { setEditId(null); setForm(emptyLoan); setShowForm(true) }
  function openEdit(l: Loan) {
    setEditId(l.id)
    setForm({
      name: l.name, bank: l.bank, type: l.type, currency: l.currency,
      original_amount: String(l.original_amount || ''), remaining_amount: String(l.remaining_amount || ''),
      monthly_payment: String(l.monthly_payment || ''), payment_day: String(l.payment_day || ''),
      total_installments: String(l.total_installments || ''), paid_installments: String(l.paid_installments || ''),
      interest_rate: String(l.interest_rate || ''), start_date: l.start_date || '', end_date: l.end_date || '',
      collateral: l.collateral || '', notes: l.notes || '',
    })
    setShowForm(true)
  }
  function closeForm() { setShowForm(false); setEditId(null); setForm(emptyLoan) }

  async function handleSave() {
    if (!form.name || !form.bank || !form.monthly_payment) return
    setSaving(true)
    const payload = {
      name: form.name, bank: form.bank, type: form.type, currency: form.currency,
      original_amount: parseFloat(form.original_amount) || 0, remaining_amount: parseFloat(form.remaining_amount) || 0,
      monthly_payment: parseFloat(form.monthly_payment) || 0, payment_day: parseInt(form.payment_day) || null,
      total_installments: parseInt(form.total_installments) || 0, paid_installments: parseInt(form.paid_installments) || 0,
      interest_rate: parseFloat(form.interest_rate) || 0, start_date: form.start_date || null, end_date: form.end_date || null,
      collateral: form.collateral || null, notes: form.notes || null, is_active: true,
      ...(userId ? { user_id: userId } : {}),
    }
    const { error } = editId
      ? await supabase.from('loans').update(payload).eq('id', editId)
      : await supabase.from('loans').insert(payload)
    setSaving(false)
    if (error) { alert('Hata: ' + error.message); return }
    closeForm(); await load()
  }

  async function handleDelete(id: number) {
    const { error } = await supabase.from('loans').update({ is_active: false }).eq('id', id)
    if (error) { alert('Hata: ' + error.message); return }
    setDeleteConfirm(null); await load()
  }

  function openCardAdd() { setEditCardId(null); setCardForm(emptyCard); setShowCardForm(true) }
  function openCardEdit(card: CreditCard) {
    setEditCardId(card.id)
    const info = cardInfo(card)
    setCardForm({
      name: card.name, bank: card.bank,
      credit_limit: String((card as any).credit_limit || (card as any).limit_amount || ''),
      currency: (card as any).currency || 'TRY',
      due_day: String(card.due_day || ''),
      statement_day: String(card.statement_day || ''),
      current_spending: info.tahmini ? '' : String(info.amount || ''),
      monthly_estimate: info.plan ? String(info.plan.amount || '') : '',
    })
    setShowCardForm(true)
  }
  function closeCardForm() { setShowCardForm(false); setEditCardId(null); setCardForm(emptyCard) }

  async function handleCardSave() {
    if (!cardForm.name || !cardForm.bank) return
    setCardSaving(true)
    const dueDay = parseInt(cardForm.due_day) || 1
    const payload = {
      name: cardForm.name, bank: cardForm.bank,
      limit_amount: parseFloat(cardForm.credit_limit) || 0,
      currency: cardForm.currency,
      due_day: dueDay,
      statement_day: parseInt(cardForm.statement_day) || Math.max(1, dueDay - 10),
      is_active: true,
      ...(userId ? { user_id: userId } : {}),
    }
    // Tabloda currency kolonu olmayabilir; şema hatası verirse onsuz tekrar dene.
    const noCur = (e: { message?: string } | null) => !!e?.message?.includes("'currency'")
    const { currency: _cur, ...payloadNoCur } = payload
    let cardId = editCardId
    if (editCardId) {
      let { error } = await supabase.from('credit_cards').update(payload).eq('id', editCardId)
      if (noCur(error)) ({ error } = await supabase.from('credit_cards').update(payloadNoCur).eq('id', editCardId))
      if (error) { alert('Hata: ' + error.message); setCardSaving(false); return }
    } else {
      let { data: newCard, error } = await supabase.from('credit_cards').insert(payload).select().single()
      if (noCur(error)) ({ data: newCard, error } = await supabase.from('credit_cards').insert(payloadNoCur).select().single())
      if (error || !newCard) { alert('Hata: ' + (error?.message || 'Kart kaydedilemedi')); setCardSaving(false); return }
      cardId = newCard.id
    }

    try {
      // Aylık tahmin = kartın gider planı. Yoksa oluştur, varsa güncelle; böylece
      // kart tek yerden yönetilir ve gelecek aylar Plan'a girer.
      const before = editCardId ? cardInfo(cards.find(c => c.id === editCardId)!) : null
      let plan = before?.plan || plans.find(p => linkCards([...cards, { id: cardId!, name: cardForm.name, bank: cardForm.bank } as CreditCard], plans).get(p.id)?.id === cardId)
      const estimate = parseFloat(cardForm.monthly_estimate)
      if (plan) {
        const upd: any = { payment_day: dueDay }
        if (!isNaN(estimate) && estimate >= 0) upd.amount = estimate
        const { error } = await supabase.from('recurring_expenses').update(upd).eq('id', plan.id)
        if (error) throw new Error(error.message)
      } else if (estimate > 0) {
        const { data, error } = await supabase.from('recurring_expenses').insert({
          name: `${cardForm.name} (${cardForm.bank}) Kredi Kartı`, category: 'kk_odeme', amount: estimate, currency: 'TRY',
          payment_day: dueDay, expense_type: 'recurring', is_variable: true, is_active: true, remind_days_before: 3,
          ...(userId ? { user_id: userId } : {}),
        }).select().single()
        if (error) throw new Error(error.message)
        plan = data
      }

      // Bu ayın borcu yalnızca değiştirildiyse yazılır
      const spending = parseFloat(cardForm.current_spending)
      if (cardId && !isNaN(spending) && spending >= 0 && !(before && !before.tahmini && before.amount === spending)) {
        const { y: year, m: month } = cardPeriod(dueDay)
        await setStatementTotal(cardId, year, month, spending, userId)
        if (plan) {
          const { error } = await supabase.from('recurring_expense_overrides').upsert({
            expense_id: plan.id, period_year: year, period_month: month, amount: spending,
            ...(userId ? { user_id: userId } : {}),
          }, { onConflict: 'expense_id,period_year,period_month' })
          if (error) throw new Error(error.message)
        }
      }
    } catch (e: any) { alert('Kart kaydedildi ama tutarlar yazılamadı: ' + e.message) }

    setCardSaving(false); closeCardForm(); await load()
  }

  async function handleCardDelete(id: number) {
    const { error } = await supabase.from('credit_cards').update({ is_active: false }).eq('id', id)
    if (error) { alert('Hata: ' + error.message); return }
    setCardDeleteConfirm(null); await load()
  }

  // Credit card transaction handlers
  function openTxForm(cardId: number) {
    setTxFormCardId(cardId); setTxEditId(null)
    setTxForm({ ...emptyTx, transaction_date: localDateStr() })
  }
  function openTxEdit(tx: CreditCardTransaction) {
    setTxFormCardId(tx.card_id); setTxEditId(tx.id)
    setTxForm({
      transaction_date: tx.transaction_date,
      description: tx.description,
      category: tx.category,
      amount: String(tx.amount),
      currency: tx.currency,
    })
  }
  function closeTxForm() { setTxFormCardId(null); setTxEditId(null); setTxForm(emptyTx) }

  async function handleTxSave() {
    if (!txFormCardId || !txForm.description || !txForm.amount) return
    setTxSaving(true)
    const card = cards.find(c => c.id === txFormCardId)
    const tx = {
      transaction_date: txForm.transaction_date, description: txForm.description, category: txForm.category,
      amount: parseFloat(txForm.amount) || 0, currency: txForm.currency,
    }
    const oldTx = txEditId ? transactions.find(t => t.id === txEditId) : null
    try {
      if (!card) throw new Error('Kart bulunamadı')
      // Düzenleme = yenisini doğru döneme ekle, eskisini kendi ekstresinden düş
      await addCardSpend(card, tx, txTry(tx.amount, tx.currency), userId)
      if (oldTx) {
        const { error } = await supabase.from('credit_card_transactions').delete().eq('id', oldTx.id)
        if (error) throw new Error(error.message)
        await adjustStatement(oldTx.statement_id, -txTry(oldTx.amount, oldTx.currency))
      }
    } catch (e: any) { alert('Hata: ' + e.message) }

    setTxSaving(false); closeTxForm(); await load()
  }

  async function handleTxDelete(txId: number) {
    const tx = transactions.find(t => t.id === txId)
    if (tx) {
      const { error } = await supabase.from('credit_card_transactions').delete().eq('id', txId)
      if (error) { alert('Hata: ' + error.message); return }
      try { await adjustStatement(tx.statement_id, -txTry(tx.amount, tx.currency)) }
      catch (e: any) { alert('Uyarı: Ekstre toplamı güncellenemedi: ' + e.message) }
    }
    setTxDeleteConfirm(null); await load()
  }

  function toggleExpand(cardId: number) {
    setExpandedCards(prev => {
      const next = new Set(prev)
      if (next.has(cardId)) next.delete(cardId); else next.add(cardId)
      return next
    })
  }

  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }))
  const setTx = (k: string, v: string) => setTxForm(f => ({ ...f, [k]: v }))
  const inp = (label: string, key: string, type = 'text', placeholder = '') => (
    <div>
      <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>{label}</label>
      <input value={(form as any)[key]} onChange={e => set(key, e.target.value)} placeholder={placeholder} type={type} className="input" />
    </div>
  )

  const catLabel = (val: string) => EXPENSE_CATEGORIES.find(c => c.value === val)

  if (loading) return <CoinLoader />

  return (
    <div className="app-layout">
      <div className="bg-blobs"><div className="bg-blob-3" /><div className="bg-blob-4" /></div>
      <BottomNav />
      <div className="app-main pb-32 page-enter">
        <div className="flex justify-between items-center px-5 pt-5 pb-4">
          <div>
            <div className="text-[11px] font-medium" style={{ color: 'var(--muted)' }}>Finans</div>
            <div className="text-xl font-extrabold mt-0.5">Krediler & Kartlar</div>
          </div>
          <div className="flex gap-2">
            <button onClick={openCardAdd}
              className="text-[12px] font-semibold px-3 py-1.5 rounded-xl"
              style={{ background: 'rgba(99,102,241,0.1)', color: 'var(--accent)', border: '1px solid rgba(99,102,241,0.2)' }}>
              + Kart
            </button>
            <button onClick={openAdd}
              className="text-[12px] font-semibold px-3 py-1.5 rounded-xl"
              style={{ background: 'var(--accent)', color: '#fff' }}>
              + Kredi
            </button>
          </div>
        </div>

        {/* Hero Card */}
        <div className="mx-4 mb-4 card-hero p-5" style={{ position: 'relative', zIndex: 1 }}>
          <div className="text-[10px] font-medium uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.5)', position: 'relative', zIndex: 2 }}>Toplam Kalan Borç</div>
          <div className="mono text-2xl font-extrabold mt-1" style={{ position: 'relative', zIndex: 2, color: '#ff8a8a' }}>{fmt(totalRemaining)}</div>
          <div className="flex gap-2 mt-4" style={{ position: 'relative', zIndex: 2 }}>
            <div className="flex-1 rounded-2xl py-2.5 px-3 text-center"
              style={{ border: '1px solid rgba(255,138,138,0.25)', background: 'rgba(255,138,138,0.08)' }}>
              <div className="text-[9px] font-medium" style={{ color: 'rgba(255,138,138,0.7)' }}>BU AY ÖDENECEK</div>
              <div className="mono text-[12px] font-bold mt-0.5" style={{ color: '#ff8a8a' }}>{fmt(totalMonthly)}</div>
            </div>
            <div className="flex-1 rounded-2xl py-2.5 px-3 text-center"
              style={{ border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.06)' }}>
              <div className="text-[9px] font-medium" style={{ color: 'rgba(255,255,255,0.72)' }}>KREDİ KARTI</div>
              <div className="mono text-[12px] font-bold mt-0.5">{fmt(totalKK)}</div>
            </div>
            {loans.length > 0 && (() => {
              const totalOriginal = loans.reduce((s, l) => s + toTry(l, l.original_amount || 0), 0)
              const totalPaid = totalOriginal - totalRemaining
              const paidPct = totalOriginal > 0 ? Math.round((totalPaid / totalOriginal) * 100) : 0
              return (
                <div className="flex-1 rounded-2xl py-2.5 px-3 text-center"
                  style={{ border: '1px solid rgba(134,239,172,0.25)', background: 'rgba(134,239,172,0.08)' }}>
                  <div className="text-[9px] font-medium" style={{ color: 'rgba(134,239,172,0.7)' }}>ÖDENEN</div>
                  <div className="mono text-[12px] font-bold mt-0.5" style={{ color: '#86efac' }}>%{paidPct}</div>
                </div>
              )
            })()}
          </div>
          <div className="text-[10px] mt-3 text-center" style={{ color: 'rgba(255,255,255,0.35)', position: 'relative', zIndex: 2 }}>
            {loans.length} kredi · {cards.length} kart{loans.some(l => l.currency === 'EUR') ? ` · EUR/TRY ${eurTry.toFixed(2)}` : ''}
          </div>
        </div>

        {loans.length === 0 && (
          <div className="mx-4 glass p-6 text-center text-sm mb-4" style={{ color: 'var(--muted)' }}>
            Henuz kredi eklenmemis.<br />
            <button onClick={openAdd} className="mt-2 text-sm font-medium" style={{ color: 'var(--accent)' }}>Kredi Ekle</button>
          </div>
        )}

        {(() => {
          // Bu ay gerçekten ödenecek olanlarla henüz başlamamış/bitmiş planları ayır.
          // Ekim'de başlayan bir plan "19 gün sonra" diye gösterilmemeli.
          const now = new Date()
          const curY = now.getFullYear(), curM = now.getMonth() + 1
          const isLoanPaid = (l: Loan) => paidLoans.some(p => isLoanPayment(p, l.id))
          const byDay = (a: Loan, b: Loan) => (a.payment_day || 32) - (b.payment_day || 32)

          const currentLoans = loans.filter(l => isActiveInMonth(l.start_date, l.end_date, curY, curM))
          const upcomingLoans = loans
            .filter(l => !isActiveInMonth(l.start_date, l.end_date, curY, curM))
            .sort((a, b) => new Date(a.start_date || 0).getTime() - new Date(b.start_date || 0).getTime())
          const unpaidLoans = currentLoans.filter(l => !isLoanPaid(l)).sort(byDay)
          const paidLoansList = currentLoans.filter(isLoanPaid).sort(byDay)

          const renderLoanCard = (loan: Loan, isPaid: boolean, notStarted = false) => {
            const pct = progressPct(loan)
            const days = loan.payment_day ? daysUntil(loan.payment_day) : null
            // Henüz başlamamış planda gün sayacı değil, başlangıç ayı gösterilir
            const startLabel = notStarted && loan.start_date
              ? new Date(loan.start_date).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) + '’da başlıyor'
              : null
            return (
              <div key={loan.id} className="glass p-4" style={{ borderLeft: isPaid ? '3px solid #4ade9a' : undefined }}>
                <div className="flex justify-between items-start mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold">{loan.name}</div>
                    <div className="text-[11px] mt-0.5 uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                      {loan.bank} · {loan.type}{loan.collateral && ` · ${loan.collateral}`}
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="text-right">
                      <div className={isPaid ? 'mono text-base font-bold' : 'mono text-base font-bold amt-red'} style={isPaid ? { color: '#4ade9a' } : undefined}>
                        {fmt(loan.monthly_payment, loan.currency)}
                        {loan.currency === 'EUR' && <span className="text-[11px] font-normal" style={{ color: 'var(--muted)' }}> ({fmt(loan.monthly_payment * eurTry)})</span>}
                        <span className="text-[11px] font-normal" style={{ color: 'var(--muted)' }}>/ay</span>
                      </div>
                      {isPaid ? (
                        <div className="text-[11px] mt-0.5 font-semibold" style={{ color: '#059669' }}>✓ Bu ay ödendi</div>
                      ) : startLabel ? (
                        <div className="text-[11px] mt-0.5 font-medium" style={{ color: '#6366f1' }}>{startLabel}</div>
                      ) : days !== null ? (
                        <div className="text-[11px] mt-0.5" style={{ color: days <= 3 ? '#dc2626' : 'var(--muted)' }}>{daysUntilLabel(days)}</div>
                      ) : null}
                    </div>
                    <div className="flex gap-1 ml-1">
                      <button onClick={() => openEdit(loan)} className="w-7 h-7 rounded-lg flex items-center justify-center text-xs" style={{ background: 'var(--glass-fill-soft)' }}><IconEdit size={14} color="var(--primary)" /></button>
                      <button onClick={() => setDeleteConfirm(loan.id)} className="w-7 h-7 rounded-lg flex items-center justify-center text-xs" style={{ background: 'rgba(220,38,38,0.06)' }}><IconTrash size={14} color="#dc2626" /></button>
                    </div>
                  </div>
                </div>
                <div className="progress-wrap mb-2">
                  <div className="progress-bar" style={{ width: `${pct}%`, background: pct >= 75 ? '#059669' : pct >= 40 ? '#d97706' : '#dc2626' }} />
                </div>
                <div className="flex justify-between text-[11px]" style={{ color: 'var(--muted)' }}>
                  <span>Kalan: <span className="amt-red font-semibold">{fmt(loan.remaining_amount || 0, loan.currency)}</span>
                    {loan.currency === 'EUR' && <span> ({fmt((loan.remaining_amount || 0) * eurTry)})</span>}
                  </span>
                  {loan.total_installments > 0 && (
                    <span style={{ color: pct >= 75 ? '#059669' : 'var(--muted)' }}>{loan.paid_installments}/{loan.total_installments} taksit</span>
                  )}
                  {loan.end_date && (
                    <span>Bitis: {new Date(loan.end_date).toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' })}</span>
                  )}
                </div>
                {loan.paid_installments > 0 && (
                  <div className="text-[10px] mt-1.5" style={{ color: 'var(--muted)' }}>
                    Toplam Ödenen: <span className="amt-green font-semibold">{fmt(loan.paid_installments * loan.monthly_payment, loan.currency)}</span>
                    {loan.currency === 'EUR' && <span> ({fmt(loan.paid_installments * loan.monthly_payment * eurTry)})</span>}
                    <span> · {loan.paid_installments} taksit</span>
                  </div>
                )}
              </div>
            )
          }

          return (
            <>
              {unpaidLoans.length > 0 && (
                <>
                  <div className="px-5 mb-2"><div className="text-[12px] uppercase tracking-wide font-semibold" style={{ color: 'var(--muted)' }}>Bekleyen Krediler</div></div>
                  <div className="flex flex-col gap-2 mx-4 mb-4">
                    {unpaidLoans.map(l => renderLoanCard(l, false))}
                  </div>
                </>
              )}
              {paidLoansList.length > 0 && (
                <>
                  <div className="px-5 mb-2 flex items-center gap-2">
                    <div className="text-[12px] uppercase tracking-wide font-semibold" style={{ color: '#059669' }}>Ödenen Krediler</div>
                    <div className="flex-1 h-px" style={{ background: 'rgba(74,222,154,0.3)' }} />
                    <div className="text-[10px] font-medium" style={{ color: '#059669' }}>{paidLoansList.length} odeme</div>
                  </div>
                  <div className="flex flex-col gap-2 mx-4 mb-4">
                    {paidLoansList.map(l => renderLoanCard(l, true))}
                  </div>
                </>
              )}
              {upcomingLoans.length > 0 && (
                <>
                  <div className="px-5 mb-2 flex items-center gap-2">
                    <div className="text-[12px] uppercase tracking-wide font-semibold" style={{ color: '#6366f1' }}>Henüz Başlamamış</div>
                    <div className="flex-1 h-px" style={{ background: 'rgba(99,102,241,0.25)' }} />
                    <div className="text-[10px] font-medium" style={{ color: '#6366f1' }}>{upcomingLoans.length} plan</div>
                  </div>
                  <div className="flex flex-col gap-2 mx-4 mb-4" style={{ opacity: 0.75 }}>
                    {upcomingLoans.map(l => renderLoanCard(l, false, true))}
                  </div>
                </>
              )}
            </>
          )
        })()}

        <div className="px-5 mb-2"><div className="text-[12px] uppercase tracking-wide font-semibold" style={{ color: 'var(--muted)' }}>Kredi Kartlari</div></div>

        {totalKK > 0 && (
          <div className="mx-4 mb-2 glass px-4 py-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Sıradaki kart ödemeleri</div>
            <div className="mono text-base font-bold amt-amber">{fmt(totalKK)}</div>
          </div>
        )}

        <div className="flex flex-col gap-2 mx-4">
          {cards.map((card) => {
            const info = cardInfo(card)
            const days = card.due_day ? daysUntil(card.due_day) : null
            const cardTxs = transactions.filter(t => t.card_id === card.id).slice(0, 5)
            const isExpanded = expandedCards.has(card.id)
            const isCardPaid = info.paid
            return (
              <div key={card.id} className="glass" style={isCardPaid ? { borderLeft: '3px solid #4ade9a' } : undefined}>
                <div className="px-4 py-3 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: isCardPaid ? 'rgba(74,222,154,0.08)' : 'var(--accent-light)' }}>
                    {isCardPaid ? (
                      <span className="text-lg" style={{ color: '#4ade9a' }}>✓</span>
                    ) : (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="1" y="4" width="22" height="16" rx="2" ry="2" /><line x1="1" y1="10" x2="23" y2="10" />
                      </svg>
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-medium">{card.name}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>Ekstre günü {card.statement_day} · son ödeme {card.due_day} {info.ay}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: info.plan ? 'var(--muted)' : '#b45309' }}>
                      {info.plan ? `Planda ayda ${fmt(info.plan.amount)}` : 'Aylık tahmin yok, Plan\'a girmiyor'}
                      {(info.nextStmt?.total_amount || 0) > 0 && ` · sonraki ay şimdiden ${fmt(info.nextStmt!.total_amount)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      {info.amount > 0 ? (
                        <>
                          <div className={isCardPaid ? 'mono text-sm font-semibold' : 'mono text-sm font-semibold amt-amber'} style={isCardPaid ? { color: '#4ade9a' } : undefined}>{fmt(info.amount)}</div>
                          {isCardPaid ? (
                            <div className="text-[11px] mt-0.5 font-semibold" style={{ color: '#059669' }}>✓ Ödendi</div>
                          ) : (
                            <div className="text-[11px] mt-0.5" style={{ color: days && days <= 3 ? '#dc2626' : 'var(--muted)' }}>{info.odenen > 0 ? `${fmt(info.odenen)} ödendi` : `${info.tahmini ? 'tahmini · ' : ''}${days !== null ? daysUntilLabel(days) : ''}`}</div>
                          )}
                        </>
                      ) : (
                        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>ekstre girilmedi</div>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => openCardEdit(card)} className="w-7 h-7 rounded-lg flex items-center justify-center text-xs" style={{ background: 'var(--glass-fill-soft)' }}><IconEdit size={14} color="var(--primary)" /></button>
                      <button onClick={() => setCardDeleteConfirm(card.id)} className="w-7 h-7 rounded-lg flex items-center justify-center text-xs" style={{ background: 'rgba(220,38,38,0.06)' }}><IconTrash size={14} color="#dc2626" /></button>
                    </div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="px-4 pb-3 flex flex-wrap gap-2">
                  <button onClick={() => openTxForm(card.id)}
                    className="text-[11px] font-medium px-3 py-1.5 rounded-lg"
                    style={{ background: 'rgba(13,148,136,0.08)', color: '#0d9488', border: '1px solid rgba(13,148,136,0.2)' }}>
                    + Harcama Ekle
                  </button>
                  <OcrUpload card={card} planId={info.plan?.id} onComplete={load} />
                  {cardTxs.length > 0 && (
                    <button onClick={() => toggleExpand(card.id)}
                      className="text-[11px] font-medium px-3 py-1.5 rounded-lg"
                      style={{ background: 'var(--glass-fill-soft)', color: 'var(--muted)' }}>
                      {isExpanded ? 'Gizle' : `Son ${cardTxs.length} işlem`}
                    </button>
                  )}
                </div>

                {/* Collapsible transactions */}
                {isExpanded && cardTxs.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--border)' }}>
                    {cardTxs.map(tx => {
                      const cat = catLabel(tx.category)
                      return (
                        <div key={tx.id} className="px-4 py-2.5 flex items-center gap-3" style={{ borderBottom: '1px solid var(--border)' }}>
                          <div className="text-[13px] flex-shrink-0" style={{ width: 24, textAlign: 'center' }}>{cat?.icon || '📦'}</div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-medium truncate">{tx.description}</div>
                            <div className="text-[10px] mt-0.5" style={{ color: 'var(--muted)' }}>
                              {new Date(tx.transaction_date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}
                              {cat && <span> · {cat.label}</span>}
                            </div>
                          </div>
                          <div className="mono text-[13px] font-semibold amt-red flex-shrink-0">{fmt(tx.amount, tx.currency)}</div>
                          <div className="flex gap-1 flex-shrink-0">
                            <button onClick={() => openTxEdit(tx)} className="w-6 h-6 rounded flex items-center justify-center text-[10px]" style={{ background: 'var(--glass-fill-soft)' }}><IconEdit size={14} color="var(--primary)" /></button>
                            <button onClick={() => setTxDeleteConfirm(tx.id)} className="w-6 h-6 rounded flex items-center justify-center text-[10px]" style={{ background: 'rgba(220,38,38,0.06)' }}><IconTrash size={14} color="#dc2626" /></button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Delete Loan Confirm */}
        {deleteConfirm !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass p-5 w-full max-w-sm">
              <div className="text-sm font-semibold mb-2">Krediyi Sil</div>
              <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>Bu krediyi silmek istediğinize emin misiniz?</div>
              <div className="flex gap-2">
                <button onClick={() => setDeleteConfirm(null)} className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={() => handleDelete(deleteConfirm)} className="btn-danger flex-1 py-2.5 text-sm">Sil</button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Transaction Confirm */}
        {txDeleteConfirm !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass p-5 w-full max-w-sm">
              <div className="text-sm font-semibold mb-2">Harcamayi Sil</div>
              <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>Bu harcamayi silmek istediğinize emin misiniz?</div>
              <div className="flex gap-2">
                <button onClick={() => setTxDeleteConfirm(null)} className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={() => handleTxDelete(txDeleteConfirm)} className="btn-danger flex-1 py-2.5 text-sm">Sil</button>
              </div>
            </div>
          </div>
        )}

        {/* Loan Form Modal */}
        {showForm && (
          <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass-bold slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
              <div className="flex justify-center mb-3"><div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--border2)' }} /></div>
              <div className="flex justify-between items-center mb-4">
                <div className="text-sm font-semibold">{editId ? 'Krediyi Düzenle' : 'Yeni Kredi'}</div>
                <button onClick={closeForm} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--glass-fill-soft)' }}>✕</button>
              </div>
              <div className="flex flex-col gap-3">
                {inp('Kredi Adi', 'name', 'text', 'Örn: Mercedes Kredi')}
                <div className="flex gap-3">
                  {inp('Banka', 'bank', 'text', 'Örn: Garanti')}
                  <div>
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Tür</label>
                    <select value={form.type} onChange={e => set('type', e.target.value)} className="input">
                      <option value="ihtiyac">İhtiyaç</option><option value="tasit">Taşıt</option>
                      <option value="konut">Konut</option><option value="ticari">Ticari</option><option value="diger">Diğer</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Döviz</label>
                    <select value={form.currency} onChange={e => set('currency', e.target.value)} className="input">
                      <option value="TRY">TRY</option><option value="EUR">EUR</option><option value="USD">USD</option>
                    </select>
                  </div>
                  {inp('Faiz %', 'interest_rate', 'number', '0')}
                </div>
                <div className="flex gap-3">{inp('Orijinal Tutar', 'original_amount', 'number', '0')}{inp('Kalan Tutar', 'remaining_amount', 'number', '0')}</div>
                <div className="flex gap-3">{inp('Aylık Ödeme', 'monthly_payment', 'number', '0')}{inp('Ödeme Günü', 'payment_day', 'number', '1-31')}</div>
                <div className="flex gap-3">{inp('Toplam Taksit', 'total_installments', 'number', '0')}{inp('Ödenen Taksit', 'paid_installments', 'number', '0')}</div>
                <div className="flex gap-3">{inp('Baslangic', 'start_date', 'date')}{inp('Bitis', 'end_date', 'date')}</div>
                {inp('Teminat', 'collateral', 'text', 'Örn: Arac rehni')}
                {inp('Notlar', 'notes', 'text')}
              </div>
              <button onClick={handleSave} disabled={saving || !form.name || !form.bank || !form.monthly_payment}
                className="btn-primary w-full mt-4 py-3">{saving ? 'Kaydediliyor...' : editId ? 'Güncelle' : 'Ekle'}</button>
            </div>
          </div>
        )}

        {/* Transaction Form Modal */}
        {txFormCardId !== null && (
          <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass-bold slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
              <div className="flex justify-center mb-3"><div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--border2)' }} /></div>
              <div className="flex justify-between items-center mb-4">
                <div className="text-sm font-semibold">{txEditId ? 'Harcamayi Düzenle' : 'Yeni Harcama'}</div>
                <button onClick={closeTxForm} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--glass-fill-soft)' }}>✕</button>
              </div>
              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Tarih</label>
                  <input value={txForm.transaction_date} onChange={e => setTx('transaction_date', e.target.value)} type="date" className="input" />
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Aciklama</label>
                  <input value={txForm.description} onChange={e => setTx('description', e.target.value)} placeholder="Örn: Migros alisveris" className="input" />
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Kategori</label>
                  <select value={txForm.category} onChange={e => setTx('category', e.target.value)} className="input">
                    <option value="">Secin...</option>
                    {CATEGORY_GROUPS.map(group => (
                      <optgroup key={group} label={group}>
                        {EXPENSE_CATEGORIES.filter(c => c.group === group).map(c => (
                          <option key={c.value} value={c.value}>{c.icon} {c.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Tutar</label>
                    <input value={txForm.amount} onChange={e => setTx('amount', e.target.value)} type="number" placeholder="0" className="input" />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Para Birimi</label>
                    <select value={txForm.currency} onChange={e => setTx('currency', e.target.value)} className="input">
                      <option value="TRY">TRY</option><option value="EUR">EUR</option><option value="USD">USD</option>
                    </select>
                  </div>
                </div>
              </div>
              <button onClick={handleTxSave} disabled={txSaving || !txForm.description || !txForm.amount}
                className="btn-primary w-full mt-4 py-3">{txSaving ? 'Kaydediliyor...' : txEditId ? 'Güncelle' : 'Ekle'}</button>
            </div>
          </div>
        )}
        {/* Card Form Modal */}
        {showCardForm && (
          <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass-bold slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
              <div className="flex justify-center mb-3"><div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--border2)' }} /></div>
              <div className="flex justify-between items-center mb-4">
                <div className="text-sm font-semibold">{editCardId ? 'Kartı Düzenle' : 'Yeni Kredi Kartı'}</div>
                <button onClick={closeCardForm} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--glass-fill-soft)' }}>✕</button>
              </div>
              <div className="flex flex-col gap-3">
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Kart Adi</label>
                    <input value={cardForm.name} onChange={e => setCardForm(f => ({ ...f, name: e.target.value }))} placeholder="Örn: Bonus, Miles" className="input" />
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Banka</label>
                    <input value={cardForm.bank} onChange={e => setCardForm(f => ({ ...f, bank: e.target.value }))} placeholder="Örn: Garanti" className="input" />
                  </div>
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Limit</label>
                    <input value={cardForm.credit_limit} onChange={e => setCardForm(f => ({ ...f, credit_limit: e.target.value }))} type="number" placeholder="0" className="input mono" />
                  </div>
                  <div className="w-28">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Döviz</label>
                    <select value={cardForm.currency} onChange={e => setCardForm(f => ({ ...f, currency: e.target.value }))} className="input">
                      <option value="TRY">TRY</option><option value="EUR">EUR</option><option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Son Ödeme Günü</label>
                    <input value={cardForm.due_day} onChange={e => setCardForm(f => ({ ...f, due_day: e.target.value }))} type="number" placeholder="1-31" min="1" max="31" className="input" />
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Ekstre Günü</label>
                    <input value={cardForm.statement_day} onChange={e => setCardForm(f => ({ ...f, statement_day: e.target.value }))} type="number" placeholder="1-31" min="1" max="31" className="input" />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: '#d97706' }}>{(() => { const g = parseInt(cardForm.due_day); if (!g) return 'Sıradaki ekstre borcu'; const p = cardPeriod(g); return `${g} ${ayAdi(p.y, p.m)} ekstre borcu` })()}</label>
                  <input value={cardForm.current_spending} onChange={e => setCardForm(f => ({ ...f, current_spending: e.target.value }))} type="number" placeholder="Ekstre gelmediyse boş bırak" className="input mono" style={{ borderColor: 'rgba(217,119,6,0.3)' }} />
                  <div className="text-[10px] mt-1" style={{ color: 'var(--muted)' }}>Boşsa aylık tahmin kullanılır.</div>
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Aylık Tahmin</label>
                  <input value={cardForm.monthly_estimate} onChange={e => setCardForm(f => ({ ...f, monthly_estimate: e.target.value }))} type="number" placeholder="Örn: 150000" className="input mono" />
                  <div className="text-[10px] mt-1" style={{ color: 'var(--muted)' }}>Gelecek aylar Plan'da bu tutarla sayılır.</div>
                </div>
              </div>
              <button onClick={handleCardSave} disabled={cardSaving || !cardForm.name || !cardForm.bank}
                className="btn-primary w-full mt-4 py-3">{cardSaving ? 'Kaydediliyor...' : editCardId ? 'Güncelle' : 'Ekle'}</button>
            </div>
          </div>
        )}

        {/* Delete Card Confirm */}
        {cardDeleteConfirm !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)' }}>
            <div className="glass p-5 w-full max-w-sm">
              <div className="text-sm font-semibold mb-2">Kartı Sil</div>
              <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>Bu karti silmek istediğinize emin misiniz?</div>
              <div className="flex gap-2">
                <button onClick={() => setCardDeleteConfirm(null)} className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={() => handleCardDelete(cardDeleteConfirm)} className="btn-danger flex-1 py-2.5 text-sm">Sil</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
