'use client'
import CoinLoader from '@/components/CoinLoader'
import { IconEdit, IconTrash } from '@/components/Icons'
import { useEffect, useState } from 'react'
import BottomNav from '@/components/BottomNav'
import { supabase, fmt, localDateStr } from '@/lib/supabase'
import { addProjectCollected } from '@/lib/cards'
import type { DebtRecord, Account, DebtTransaction } from '@/lib/supabase'

const freqLabels: Record<string, string> = { aylik: 'Aylık', haftalik: 'Haftalık', '2haftada1': '2 Haftada 1', duzensiz: 'Düzensiz' }

const emptyForm = {
  person_name: '', type: 'alacak' as 'alacak' | 'verecek', amount: '', currency: 'TRY',
  description: '', transaction_date: '', due_date: '', notes: '',
  is_recurring: false, frequency: 'aylik', expected_day: '', total_amount: '', paid_amount: '',
  vat_included: false, project_id: '',
}

function daysOverdue(due: string): number {
  const diff = new Date().getTime() - new Date(due).getTime()
  return Math.floor(diff / (1000 * 60 * 60 * 24))
}

function daysUntilDue(due: string): number {
  const diff = new Date(due).getTime() - new Date().getTime()
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
}

function sortDebts(list: DebtRecord[]): DebtRecord[] {
  const now = new Date()
  return [...list].sort((a, b) => {
    // Priority: 1=overdue, 2=due within 7d, 3=normal with due, 4=no due
    const scoreA = !a.due_date && !a.is_recurring ? 4 : a.due_date && new Date(a.due_date) < now ? 1 : a.due_date && daysUntilDue(a.due_date) <= 7 ? 2 : 3
    const scoreB = !b.due_date && !b.is_recurring ? 4 : b.due_date && new Date(b.due_date) < now ? 1 : b.due_date && daysUntilDue(b.due_date) <= 7 ? 2 : 3
    if (scoreA !== scoreB) return scoreA - scoreB
    // Within same priority, sort by due date
    if (a.due_date && b.due_date) return new Date(a.due_date).getTime() - new Date(b.due_date).getTime()
    if (a.due_date) return -1
    if (b.due_date) return 1
    return 0
  })
}

export default function DebtsPage() {
  const [debts, setDebts] = useState<DebtRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'alacak' | 'verecek'>('alacak')
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null)
  const [payModal, setPayModal] = useState<DebtRecord | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [paying, setPaying] = useState(false)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [collectAccountId, setCollectAccountId] = useState<number | ''>('')
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [debtTransactions, setDebtTransactions] = useState<Record<number, DebtTransaction[]>>({})
  const [loadingTransactions, setLoadingTransactions] = useState<number | null>(null)
  const [ilaveModal, setIlaveModal] = useState<DebtRecord | null>(null)
  const [ilaveAmount, setIlaveAmount] = useState('')
  const [ilaveNotes, setIlaveNotes] = useState('')
  const [ilaveSaving, setIlaveSaving] = useState(false)

  const [eurTry, setEurTry] = useState(0)
  const [usdTry, setUsdTry] = useState(0)

  async function load() {
    const [{ data }, { data: rt }, { data: accs }, { data: prj }] = await Promise.all([
      supabase.from('debt_records').select('*').eq('is_settled', false).order('due_date', { nullsFirst: false }),
      supabase.from('exchange_rates').select('eur_try, usd_try').order('date', { ascending: false }).limit(1),
      supabase.from('accounts').select('*').eq('is_active', true).order('name'),
      supabase.from('projects').select('id, name').order('name'),
    ])
    setProjects(prj || [])
    setDebts(data || [])
    setAccounts(accs || [])
    if (rt?.[0]?.eur_try) setEurTry(rt[0].eur_try)
    if (rt?.[0]?.usd_try) setUsdTry(rt[0].usd_try)
    setLoading(false)
  }
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null)
    })
    load()
  }, [])

  const toTry = (amount: number, currency: string) => {
    if (currency === 'EUR') return amount * eurTry
    if (currency === 'USD') return amount * usdTry
    return amount
  }

  const alacaklar = debts.filter(d => d.type === 'alacak')
  const verecekler = debts.filter(d => d.type === 'verecek')
  const totalAlacak = alacaklar.reduce((s, d) => s + toTry(d.amount, d.currency), 0)
  const totalVerecek = verecekler.reduce((s, d) => s + toTry(d.amount, d.currency), 0)
  const shown = sortDebts(tab === 'alacak' ? alacaklar : verecekler)

  function openAdd() { setEditId(null); setForm({ ...emptyForm, type: tab }); setShowForm(true) }
  function openEdit(d: DebtRecord) {
    setEditId(d.id)
    setForm({
      person_name: d.person_name, type: d.type, amount: String(d.amount), currency: d.currency,
      description: d.description || '', transaction_date: d.transaction_date || '',
      due_date: d.due_date || '', notes: d.notes || '',
      is_recurring: d.is_recurring || false,
      frequency: d.frequency || 'aylik',
      expected_day: String(d.expected_day || ''),
      total_amount: String(d.total_amount || ''),
      paid_amount: String(d.paid_amount || ''),
      vat_included: (d as any).vat_rate > 0,
      project_id: String((d as any).project_id || ''),
    })
    setShowForm(true)
  }
  function closeForm() { setShowForm(false); setEditId(null); setForm(emptyForm) }

  async function handleSave() {
    if (!form.person_name || !form.amount) return
    setSaving(true)
    const payload: any = {
      person_name: form.person_name,
      type: form.type,
      amount: parseFloat(form.amount) || 0,
      currency: form.currency,
      description: form.description || null,
      transaction_date: form.transaction_date || localDateStr(),
      due_date: form.is_recurring ? null : (form.due_date || null),
      notes: form.notes || null,
      is_settled: false,
      vat_rate: form.vat_included ? (Number((debts.find(d => d.id === editId) as any)?.vat_rate) || 20) : 0,
      ...(projects.length ? { project_id: form.project_id ? Number(form.project_id) : null } : {}),
      is_recurring: form.is_recurring || false,
      frequency: form.is_recurring ? form.frequency : null,
      expected_day: form.is_recurring ? (parseInt(form.expected_day) || null) : null,
      // Tek seferliklerde bu ikisi tahsilat geçmişidir; düzenlerken silinmesin
      ...(form.is_recurring ? { total_amount: parseFloat(form.total_amount) || null, paid_amount: parseFloat(form.paid_amount) || 0 } : {}),
      ...(userId ? { user_id: userId } : {}),
    }

    if (editId) {
      const { error } = await supabase.from('debt_records').update(payload).eq('id', editId)
      if (error) { alert('Hata: ' + error.message); setSaving(false); return }
      setDebts(prev => prev.map(d => d.id === editId ? { ...d, ...payload, id: editId } : d))
    } else {
      const { data, error } = await supabase.from('debt_records').insert(payload).select()
      if (error) { alert('Hata: ' + error.message); setSaving(false); return }
      if (data?.[0]) setDebts(prev => [...prev, data[0]])
    }

    setSaving(false)
    closeForm()
  }

  async function handleSettle(id: number) {
    const { error } = await supabase.from('debt_records').update({ is_settled: true }).eq('id', id)
    if (error) { alert('Hata: ' + error.message); return }
    setDebts(prev => prev.filter(d => d.id !== id))
    setExpandedId(null)
  }

  async function handleDelete(id: number) {
    const { error } = await supabase.from('debt_records').delete().eq('id', id)
    if (error) { alert('Hata: ' + error.message); return }
    setDebts(prev => prev.filter(d => d.id !== id))
    setDeleteConfirm(null)
    setExpandedId(null)
  }

  async function handlePartialPay() {
    if (!payModal || !payAmount) return
    setPaying(true)
    const amt = parseFloat(payAmount) || 0
    const newPaid = (payModal.paid_amount || 0) + amt
    const newRemaining = payModal.amount - amt
    const isSettled = newRemaining <= 0

    // 1) Debt kaydını güncelle
    const { error } = await supabase.from('debt_records').update({
      amount: Math.max(0, newRemaining),
      paid_amount: newPaid,
      is_settled: isSettled,
    }).eq('id', payModal.id)
    if (error) { alert('Hata: ' + error.message); setPaying(false); return }

    // 2) Hesap bakiyesini güncelle (seçildiyse)
    if (collectAccountId) {
      const acc = accounts.find(a => a.id === collectAccountId)
      if (acc) {
        // Alacak tahsilatı → hesaba para giriyor (+)
        // Verecek ödemesi → hesaptan para çıkıyor (-)
        const newBalance = payModal.type === 'alacak'
          ? acc.balance + amt
          : acc.balance - amt
        await supabase.from('accounts').update({ balance: Math.max(0, newBalance) }).eq('id', collectAccountId)
        setAccounts(prev => prev.map(a => a.id === collectAccountId ? { ...a, balance: Math.max(0, newBalance) } : a))
      }
    }

    // Create debt_transaction record for tahsilat
    await supabase.from('debt_transactions').insert({
      debt_id: payModal.id,
      type: 'tahsilat',
      amount: amt,
      currency: payModal.currency,
      transaction_date: localDateStr(),
      notes: collectAccountId ? `hesap_${collectAccountId}` : null,
      ...(userId ? { user_id: userId } : {}),
    })

    if (payModal.type === 'alacak') {
      try { await addProjectCollected((payModal as any).project_id, toTry(Math.min(amt, payModal.amount), payModal.currency)) }
      catch (e: any) { alert('Uyarı: Proje tahsilatı güncellenemedi: ' + e.message) }
    }

    if (isSettled) {
      setDebts(prev => prev.filter(d => d.id !== payModal.id))
    } else {
      setDebts(prev => prev.map(d => d.id === payModal.id ? { ...d, amount: Math.max(0, newRemaining), paid_amount: newPaid } : d))
    }
    await loadTransactions(payModal.id)
    setPaying(false); setPayModal(null); setPayAmount(''); setCollectAccountId('')
  }

  async function loadTransactions(debtId: number) {
    setLoadingTransactions(debtId)
    const { data } = await supabase.from('debt_transactions').select('*').eq('debt_id', debtId).order('transaction_date', { ascending: true }).order('created_at', { ascending: true })
    setDebtTransactions(prev => ({ ...prev, [debtId]: data || [] }))
    setLoadingTransactions(null)
  }

  async function handleIlave() {
    if (!ilaveModal || !ilaveAmount) return
    setIlaveSaving(true)
    const amt = parseFloat(ilaveAmount) || 0
    const newTotal = (ilaveModal.total_amount || ((ilaveModal.paid_amount || 0) + ilaveModal.amount)) + amt
    const newRemaining = ilaveModal.amount + amt

    const { error } = await supabase.from('debt_records').update({
      amount: newRemaining,
      total_amount: newTotal,
    }).eq('id', ilaveModal.id)
    if (error) { alert('Hata: ' + error.message); setIlaveSaving(false); return }

    await supabase.from('debt_transactions').insert({
      debt_id: ilaveModal.id,
      type: 'ilave',
      amount: amt,
      currency: ilaveModal.currency,
      transaction_date: localDateStr(),
      notes: ilaveNotes || null,
      ...(userId ? { user_id: userId } : {}),
    })

    setDebts(prev => prev.map(d => d.id === ilaveModal.id ? { ...d, amount: newRemaining, total_amount: newTotal } : d))
    await loadTransactions(ilaveModal.id)

    setIlaveSaving(false)
    setIlaveModal(null)
    setIlaveAmount('')
    setIlaveNotes('')
  }

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }))

  if (loading) return <CoinLoader />

  return (
    <div className="app-layout">
      <div className="bg-blobs" />
      <BottomNav />
      <div className="app-main pb-32 page-enter">
        <div className="flex justify-between items-center px-5 pt-5 pb-4">
          <div>
            <div className="text-[11px] font-medium" style={{ color: 'var(--muted)' }}>Finans</div>
            <div className="text-xl font-extrabold mt-0.5">Alacak & Verecek</div>
          </div>
        </div>

        {/* Summary pills */}
        <div className="flex gap-2 mx-4 mb-4">
          <button onClick={() => setTab('alacak')} className="flex-1 px-3 py-2.5 rounded-lg flex items-center justify-between"
            style={{
              background: tab === 'alacak' ? 'rgba(5,150,105,0.08)' : 'var(--bg3)',
              border: `1.5px solid ${tab === 'alacak' ? 'rgba(5,150,105,0.4)' : 'var(--border)'}`,
            }}>
            <div className="flex items-center gap-1.5">
              <span className="text-[12px]">↙</span>
              <span className="text-[12px] font-semibold" style={{ color: tab === 'alacak' ? '#059669' : 'var(--muted)' }}>Alacak</span>
            </div>
            <div className="text-right">
              <div className="mono text-[13px] font-bold amt-green">{fmt(totalAlacak)}</div>
              <div className="text-[9px]" style={{ color: 'var(--muted)' }}>{alacaklar.length} kayit</div>
            </div>
          </button>
          <button onClick={() => setTab('verecek')} className="flex-1 px-3 py-2.5 rounded-lg flex items-center justify-between"
            style={{
              background: tab === 'verecek' ? 'rgba(220,38,38,0.06)' : 'var(--bg3)',
              border: `1.5px solid ${tab === 'verecek' ? 'rgba(220,38,38,0.3)' : 'var(--border)'}`,
            }}>
            <div className="flex items-center gap-1.5">
              <span className="text-[12px]">↗</span>
              <span className="text-[12px] font-semibold" style={{ color: tab === 'verecek' ? '#dc2626' : 'var(--muted)' }}>Verecek</span>
            </div>
            <div className="text-right">
              <div className="mono text-[13px] font-bold amt-red">{fmt(totalVerecek)}</div>
              <div className="text-[9px]" style={{ color: 'var(--muted)' }}>{verecekler.length} kayit</div>
            </div>
          </button>
        </div>

        {shown.length === 0 ? (
          <div className="mx-4 glass p-6 text-center text-sm rounded-2xl" style={{ color: 'var(--muted)' }}>
            Kayıt bulunamadı.<br />
            <button onClick={openAdd} className="mt-2 text-sm font-medium" style={{ color: 'var(--accent)' }}>Kayıt Ekle</button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 mx-4">
            {shown.map((d) => {
              const isOverdue = d.due_date ? new Date(d.due_date) < new Date() : false
              const dueSoon = d.due_date && !isOverdue ? daysUntilDue(d.due_date) <= 7 : false
              const overdueDays = isOverdue && d.due_date ? daysOverdue(d.due_date) : 0
              const color = d.type === 'alacak' ? '#059669' : '#dc2626'
              const isExpanded = expandedId === d.id
              const totalAmt = d.total_amount || ((d.paid_amount || 0) + d.amount)
              const paidAmt = d.paid_amount || 0
              const hasParts = d.is_recurring || paidAmt > 0
              const paidPct = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0
              const isFullyPaid = paidPct >= 100

              let borderLeft = '3px solid var(--border)'
              if (isOverdue) borderLeft = '3px solid #dc2626'
              else if (dueSoon) borderLeft = '3px solid #f59e0b'

              return (
                <div key={d.id}>
                  {/* Compact row */}
                  <div
                    className="px-3 py-2.5 flex items-center gap-2.5"
                    style={{
                      background: 'var(--glass-fill-soft)',
                      borderRadius: isExpanded ? '12px 12px 0 0' : 12,
                      border: '1px solid var(--border)',
                      borderLeft,
                      borderBottom: isExpanded ? '1px solid var(--border)' : undefined,
                    }}>

                    {/* Tahsilat durumu ikonu — tıklanınca direkt modal açar */}
                    {d.type === 'alacak' ? (
                      <button
                        onClick={e => { e.stopPropagation(); setPayModal(d); setPayAmount(String(d.amount)); setCollectAccountId('') }}
                        className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold"
                        title={paidAmt > 0 ? `Kısmen tahsil edildi — tıkla` : 'Tahsilat yok — tıkla'}
                        style={
                          paidAmt > 0
                            ? { background: 'rgba(251,146,60,0.15)', color: '#f97316', border: '1.5px solid rgba(251,146,60,0.4)' }
                            : { background: 'rgba(5,150,105,0.08)', color: '#059669', border: '1.5px dashed rgba(5,150,105,0.35)' }
                        }>
                        {paidAmt > 0 ? `${paidPct}%` : (d.person_name || '?').trim().slice(0, 1).toLocaleUpperCase('tr-TR')}
                      </button>
                    ) : (
                      <div className="text-base flex-shrink-0 w-9 text-center">
                        {d.is_recurring ? '🔄' : '👤'}
                      </div>
                    )}

                    {/* Name + subtitle — tıklanınca expand */}
                    <div className="flex-1 min-w-0 cursor-pointer" onClick={() => { if (!isExpanded) { loadTransactions(d.id) }; setExpandedId(isExpanded ? null : d.id) }}>
                      <div className="text-[13px] font-semibold truncate">{d.person_name}</div>
                      <div className="text-[10px] mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                          style={{
                            background: d.type === 'alacak' ? 'rgba(5,150,105,0.08)' : 'rgba(220,38,38,0.06)',
                            color,
                          }}>
                          {d.type === 'alacak' ? 'Alacak' : 'Verecek'}
                        </span>
                        {d.is_recurring ? (
                          <span>{freqLabels[d.frequency || 'aylik']} {fmt(d.amount, d.currency)}</span>
                        ) : d.due_date ? (
                          <span>Vade: {new Date(d.due_date).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                        ) : (
                          <span>Tek seferlik</span>
                        )}
                      </div>
                      {isOverdue && (
                        <div className="text-[10px] mt-0.5 font-medium" style={{ color: '#dc2626' }}>
                          {overdueDays} gün gecikti
                        </div>
                      )}
                    </div>

                    {/* Amount + tahsilat butonu + chevron */}
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <div className="text-right cursor-pointer" onClick={() => { if (!isExpanded) { loadTransactions(d.id) }; setExpandedId(isExpanded ? null : d.id) }}>
                        <div className="mono text-[13px] font-bold" style={{ color }}>{fmt(d.amount, d.currency)}</div>
                        {d.currency !== 'TRY' && (
                          <div className="mono text-[10px]" style={{ color: 'var(--muted)' }}>({fmt(toTry(d.amount, d.currency))})</div>
                        )}
                      </div>
                      {/* Tahsilat / Ödeme hızlı buton */}
                      <button
                        onClick={e => { e.stopPropagation(); setPayModal(d); setPayAmount(String(d.amount)); setCollectAccountId('') }}
                        className="flex-shrink-0 rounded-lg text-[11px] font-bold"
                        style={{
                          padding: '6px 10px',
                          background: d.type === 'alacak' ? '#059669' : '#dc2626',
                          color: '#fff',
                          border: 'none',
                          whiteSpace: 'nowrap',
                        }}>
                        {d.type === 'alacak' ? 'Tahsil' : 'Öde'}
                      </button>
                      <span className="text-[12px] cursor-pointer" onClick={() => { if (!isExpanded) { loadTransactions(d.id) }; setExpandedId(isExpanded ? null : d.id) }}
                        style={{ color: 'var(--muted)', transform: isExpanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}>›</span>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="px-4 py-3" style={{
                      background: 'var(--glass-fill-soft)',
                      borderRadius: '0 0 12px 12px',
                      border: '1px solid var(--border)',
                      borderTop: 'none',
                      borderLeft,
                    }}>
                      {/* Progress bar for recurring / partial paid */}
                      {hasParts && (
                        <div className="mb-3">
                          <div className="progress-wrap mb-1.5">
                            <div className="progress-bar" style={{ width: `${paidPct}%`, background: color }} />
                          </div>
                          <div className="flex justify-between text-[10px]" style={{ color: 'var(--muted)' }}>
                            <span>Toplam: <span className="font-semibold" style={{ color: 'var(--text)' }}>{fmt(totalAmt, d.currency)}</span></span>
                            <span>Ödenen: <span className="amt-green font-semibold">{fmt(paidAmt, d.currency)}</span></span>
                            <span>Kalan: <span className="font-semibold" style={{ color }}>{fmt(d.amount, d.currency)}</span></span>
                          </div>
                        </div>
                      )}

                      {/* Detail rows */}
                      <div className="flex flex-col gap-1 mb-3">
                        {d.description && (
                          <div className="flex justify-between text-[11px]">
                            <span style={{ color: 'var(--muted)' }}>Aciklama</span>
                            <span className="text-right max-w-[60%] truncate">{d.description}</span>
                          </div>
                        )}
                        {d.transaction_date && (
                          <div className="flex justify-between text-[11px]">
                            <span style={{ color: 'var(--muted)' }}>İşlem tarihi</span>
                            <span>{new Date(d.transaction_date).toLocaleDateString('tr-TR')}</span>
                          </div>
                        )}
                        {d.due_date && !d.is_recurring && (
                          <div className="flex justify-between text-[11px]">
                            <span style={{ color: 'var(--muted)' }}>Vade</span>
                            <span style={{ color: isOverdue ? '#dc2626' : dueSoon ? '#d97706' : 'var(--text)' }}>
                              {new Date(d.due_date).toLocaleDateString('tr-TR')}
                              {isOverdue && ` (${overdueDays} gün gecikmiş)`}
                              {dueSoon && ` (${daysUntilDue(d.due_date!)} gün)`}
                            </span>
                          </div>
                        )}
                        {d.is_recurring && d.expected_day && (
                          <div className="flex justify-between text-[11px]">
                            <span style={{ color: 'var(--muted)' }}>Ödeme günü</span>
                            <span>Her ayın {d.expected_day}'i</span>
                          </div>
                        )}
                        {d.notes && (
                          <div className="flex justify-between text-[11px]">
                            <span style={{ color: 'var(--muted)' }}>Not</span>
                            <span style={{ color: 'var(--muted)' }}>{d.notes}</span>
                          </div>
                        )}
                      </div>

                      {/* Transaction Timeline */}
                      {debtTransactions[d.id] && debtTransactions[d.id].length > 0 && (
                        <div className="mb-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--muted)' }}>İşlem Geçmişi</div>
                          <div className="relative" style={{ paddingLeft: 16 }}>
                            <div style={{ position: 'absolute', left: 5, top: 4, bottom: 4, width: 2, background: 'var(--border)', borderRadius: 1 }} />
                            {(() => {
                              const txns = debtTransactions[d.id]
                              let runningTotal = 0
                              return txns.map((tx, idx) => {
                                if (tx.type === 'ilk_tutar') runningTotal = tx.amount
                                else if (tx.type === 'ilave') runningTotal += tx.amount
                                else if (tx.type === 'tahsilat') runningTotal -= tx.amount
                                const typeColor = tx.type === 'tahsilat' ? '#059669' : tx.type === 'ilave' ? '#d97706' : '#6366f1'
                                const typeLabel = tx.type === 'tahsilat' ? 'Tahsilat' : tx.type === 'ilave' ? 'Ilave' : 'Ilk Tutar'
                                const typeIcon = tx.type === 'tahsilat' ? '✓' : tx.type === 'ilave' ? '+' : '◆'
                                return (
                                  <div key={tx.id} className="relative flex gap-3 pb-2.5" style={{ minHeight: 36 }}>
                                    <div style={{
                                      position: 'absolute', left: -14, top: 2,
                                      width: 12, height: 12, borderRadius: '50%',
                                      background: typeColor, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                      fontSize: 7, color: '#fff', fontWeight: 700, zIndex: 1,
                                    }}>{typeIcon}</div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${typeColor}15`, color: typeColor }}>{typeLabel}</span>
                                          <span className="text-[10px]" style={{ color: 'var(--muted)' }}>
                                            {new Date(tx.transaction_date).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' })}
                                          </span>
                                        </div>
                                        <div className="text-right">
                                          <span className="mono text-[11px] font-bold" style={{ color: tx.type === 'tahsilat' ? '#059669' : typeColor }}>
                                            {tx.type === 'tahsilat' ? '-' : '+'}{fmt(tx.amount, tx.currency || d.currency)}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="flex items-center justify-between mt-0.5">
                                        {tx.notes ? (
                                          <span className="text-[9px]" style={{ color: 'var(--muted)' }}>{tx.notes.startsWith('hesap_') ? 'Hesaptan' : tx.notes}</span>
                                        ) : <span />}
                                        <span className="mono text-[9px]" style={{ color: 'var(--muted)' }}>
                                          Bakiye: {fmt(Math.max(0, runningTotal), tx.currency || d.currency)}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                )
                              })
                            })()}
                          </div>
                        </div>
                      )}
                      {loadingTransactions === d.id && (
                        <div className="text-[11px] mb-3 text-center" style={{ color: 'var(--muted)' }}>İşlemler yükleniyor...</div>
                      )}

                      {/* Action buttons */}
                      <div className="flex gap-2">
                        <button onClick={() => { setPayModal(d); setPayAmount(String(d.amount)); setCollectAccountId('') }}
                          className="flex-1 py-2 rounded-lg text-[12px] font-semibold"
                          style={{ background: d.type === 'alacak' ? 'rgba(5,150,105,0.08)' : 'rgba(220,38,38,0.06)', color, border: `1px solid ${d.type === 'alacak' ? 'rgba(5,150,105,0.2)' : 'rgba(220,38,38,0.2)'}` }}>
                          {d.type === 'alacak' ? 'Tahsilat Al' : 'Ödeme Yap'}
                        </button>
                        <button onClick={() => { setIlaveModal(d); setIlaveAmount(''); setIlaveNotes('') }}
                          className="py-2 px-3 rounded-lg text-[12px] font-semibold"
                          style={{ background: 'rgba(217,119,6,0.08)', color: '#d97706', border: '1px solid rgba(217,119,6,0.2)' }}>
                          + Ilave
                        </button>
                        <button onClick={() => handleSettle(d.id)}
                          className="py-2 px-3 rounded-lg text-[12px] font-medium"
                          style={{ background: 'rgba(5,150,105,0.08)', color: '#059669' }}>
                          ✓ Tamamı
                        </button>
                        <button onClick={() => openEdit(d)}
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-xs"
                          style={{ background: 'var(--glass-fill-soft)' }}><IconEdit size={14} color="var(--primary)" /></button>
                        <button onClick={() => setDeleteConfirm(d.id)}
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-xs"
                          style={{ background: 'rgba(220,38,38,0.06)' }}><IconTrash size={14} color="#dc2626" /></button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Delete confirmation */}
        {deleteConfirm !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(6px)' }}>
            <div className="glass-bold p-5 w-full max-w-sm rounded-2xl">
              <div className="text-sm font-semibold mb-2">Kaydı Sil</div>
              <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>Bu kaydi kalıcı olarak silmek istediğinize emin misiniz?</div>
              <div className="flex gap-2">
                <button onClick={() => setDeleteConfirm(null)} className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={() => handleDelete(deleteConfirm)} className="btn-danger flex-1 py-2.5 text-sm">Sil</button>
              </div>
            </div>
          </div>
        )}

        {/* Tahsilat / Ödeme modal */}
        {payModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(6px)' }}>
            <div className="glass-bold p-5 w-full max-w-sm rounded-2xl">
              {/* Başlık */}
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base"
                  style={{ background: payModal.type === 'alacak' ? 'rgba(5,150,105,0.1)' : 'rgba(220,38,38,0.08)' }}>
                  {payModal.type === 'alacak' ? '💰' : '💸'}
                </div>
                <div>
                  <div className="text-sm font-semibold">{payModal.type === 'alacak' ? 'Tahsilat Al' : 'Ödeme Yap'}</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>{payModal.person_name}</div>
                </div>
              </div>

              {/* Kalan tutar bilgisi */}
              <div className="rounded-lg px-3 py-2 mb-4 mt-3 flex justify-between items-center"
                style={{ background: 'var(--glass-fill-soft)', border: '1px solid var(--border)' }}>
                <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Kalan tutar</span>
                <span className="mono font-bold text-[14px]" style={{ color: payModal.type === 'alacak' ? '#059669' : '#dc2626' }}>
                  {fmt(payModal.amount, payModal.currency)}
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {/* Tutar */}
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>
                    {payModal.type === 'alacak' ? 'Tahsilat Tutarı' : 'Ödeme Tutarı'}
                  </label>
                  <div className="flex gap-2">
                    <input value={payAmount} onChange={e => setPayAmount(e.target.value)}
                      placeholder="0" type="number" className="input mono flex-1" />
                    <button
                      onClick={() => setPayAmount(String(payModal.amount))}
                      className="px-3 rounded-lg text-[11px] font-semibold flex-shrink-0"
                      style={{ background: 'var(--glass-fill-soft)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
                      Tamamı
                    </button>
                  </div>
                </div>

                {/* Hesap seçimi */}
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>
                    {payModal.type === 'alacak' ? 'Para Hangi Hesaba Geçti?' : 'Hangi Hesaptan Ödendi?'}
                  </label>
                  <select
                    value={collectAccountId}
                    onChange={e => setCollectAccountId(e.target.value ? Number(e.target.value) : '')}
                    className="input">
                    <option value="">— Hesap seçme (sadece kaydet) —</option>
                    {accounts.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.bank}) — {fmt(a.balance, a.currency)}
                      </option>
                    ))}
                  </select>
                  {collectAccountId && (
                    <div className="mt-1 text-[10px]" style={{ color: 'var(--muted)' }}>
                      {payModal.type === 'alacak'
                        ? `✓ Hesap bakiyesi +${fmt(parseFloat(payAmount) || 0)} artacak`
                        : `✓ Hesap bakiyesi -${fmt(parseFloat(payAmount) || 0)} azalacak`}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex gap-2 mt-4">
                <button onClick={() => { setPayModal(null); setPayAmount(''); setCollectAccountId('') }}
                  className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={handlePartialPay} disabled={paying || !payAmount || parseFloat(payAmount) <= 0}
                  className="btn-primary flex-1 py-2.5 text-sm">
                  {paying ? 'Kaydediliyor...' : 'Onayla'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add/Edit Form */}
        {showForm && (
          <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(6px)' }}>
            <div className="glass-bold slide-up w-full max-w-lg rounded-t-3xl p-5" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
              <div className="flex justify-center mb-3"><div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--border2)' }} /></div>
              <div className="flex justify-between items-center mb-4">
                <div className="text-sm font-semibold">{editId ? 'Kaydı Düzenle' : 'Yeni Kayıt'}</div>
                <button onClick={closeForm} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--glass-fill-soft)' }}>✕</button>
              </div>
              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Kişi Adi</label>
                  <input value={form.person_name} onChange={e => set('person_name', e.target.value)} placeholder="Örn: Ahmet" className="input" />
                </div>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Tür</label>
                    <select value={form.type} onChange={e => set('type', e.target.value)} className="input">
                      <option value="alacak">Alacak</option><option value="verecek">Verecek</option>
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Döviz</label>
                    <select value={form.currency} onChange={e => set('currency', e.target.value)} className="input">
                      <option value="TRY">TRY</option><option value="EUR">EUR</option><option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Tutar (kalan)</label>
                  <input value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="0" type="number" className="input mono" />
                </div>

                {projects.length > 0 && (
                  <div>
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Proje</label>
                    <select value={form.project_id} onChange={e => set('project_id', e.target.value)} className="input">
                      <option value="">Projeye bağlı değil</option>
                      {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                )}

                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={form.vat_included} onChange={e => set('vat_included', e.target.checked)} className="w-4 h-4 rounded accent-[#0d9488]" />
                  <span style={{ color: 'var(--muted)' }}>
                    Tutara KDV dahil <span className="text-[11px]">(%20)</span>
                  </span>
                </label>

                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={form.is_recurring} onChange={e => set('is_recurring', e.target.checked)} className="w-4 h-4 rounded accent-[#0d9488]" />
                  <span style={{ color: 'var(--muted)' }}>Düzenli / Tekrar eden ödeme</span>
                </label>

                {form.is_recurring ? (
                  <>
                    <div className="flex gap-3">
                      <div className="flex-1">
                        <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Sıklık</label>
                        <select value={form.frequency} onChange={e => set('frequency', e.target.value)} className="input">
                          <option value="aylik">Aylık</option>
                          <option value="haftalik">Haftalık</option>
                          <option value="2haftada1">2 Haftada 1</option>
                          <option value="duzensiz">Düzensiz</option>
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Ayın kaçında?</label>
                        <input value={form.expected_day} onChange={e => set('expected_day', e.target.value)} placeholder="1-31" type="number" min="1" max="31" className="input" />
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="flex-1">
                        <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Toplam tutar (opsiyonel)</label>
                        <input value={form.total_amount} onChange={e => set('total_amount', e.target.value)} placeholder="0" type="number" className="input mono" />
                      </div>
                      <div className="flex-1">
                        <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Ödenen tutar</label>
                        <input value={form.paid_amount} onChange={e => set('paid_amount', e.target.value)} placeholder="0" type="number" className="input mono" />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Vade Tarihi</label>
                      <input value={form.due_date} onChange={e => set('due_date', e.target.value)} type="date" className="input" />
                    </div>
                    <div className="flex-1">
                      <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Aciklama</label>
                      <input value={form.description} onChange={e => set('description', e.target.value)} placeholder="Opsiyonel" className="input" />
                    </div>
                  </div>
                )}
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>İşlem Tarihi</label>
                    <input value={form.transaction_date} onChange={e => set('transaction_date', e.target.value)} type="date" className="input" />
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Not</label>
                    <input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Opsiyonel" className="input" />
                  </div>
                </div>
              </div>
              <button onClick={handleSave} disabled={saving || !form.person_name || !form.amount}
                className="btn-primary w-full mt-4 py-3">{saving ? 'Kaydediliyor...' : editId ? 'Güncelle' : 'Ekle'}</button>
            </div>
          </div>
        )}

        {/* Ilave (Addition) Modal */}
        {ilaveModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(6px)' }}>
            <div className="glass-bold p-5 w-full max-w-sm rounded-2xl">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base"
                  style={{ background: 'rgba(217,119,6,0.1)' }}>+</div>
                <div>
                  <div className="text-sm font-semibold">Ilave Ekle</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>{ilaveModal.person_name}</div>
                </div>
              </div>

              <div className="rounded-lg px-3 py-2 mb-4 mt-3 flex justify-between items-center"
                style={{ background: 'var(--glass-fill-soft)', border: '1px solid var(--border)' }}>
                <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Mevcut kalan</span>
                <span className="mono font-bold text-[14px]" style={{ color: '#d97706' }}>
                  {fmt(ilaveModal.amount, ilaveModal.currency)}
                </span>
              </div>

              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Ilave Tutari</label>
                  <input value={ilaveAmount} onChange={e => setIlaveAmount(e.target.value)}
                    placeholder="0" type="number" className="input mono" />
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wide mb-1 block" style={{ color: 'var(--muted)' }}>Not (Opsiyonel)</label>
                  <input value={ilaveNotes} onChange={e => setIlaveNotes(e.target.value)}
                    placeholder="Orn: Ek is yapildi" className="input" />
                </div>
              </div>

              {ilaveAmount && parseFloat(ilaveAmount) > 0 && (
                <div className="mt-3 p-2.5 rounded-lg text-[11px]" style={{ background: 'rgba(217,119,6,0.06)', color: '#d97706' }}>
                  Yeni toplam: <span className="mono font-bold">{fmt(ilaveModal.amount + (parseFloat(ilaveAmount) || 0), ilaveModal.currency)}</span>
                </div>
              )}

              <div className="flex gap-2 mt-4">
                <button onClick={() => { setIlaveModal(null); setIlaveAmount(''); setIlaveNotes('') }}
                  className="btn-outline flex-1 py-2.5 text-sm">İptal</button>
                <button onClick={handleIlave} disabled={ilaveSaving || !ilaveAmount || parseFloat(ilaveAmount) <= 0}
                  className="btn-primary flex-1 py-2.5 text-sm">
                  {ilaveSaving ? 'Kaydediliyor...' : 'Ekle'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
