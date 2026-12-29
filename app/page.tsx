'use client'
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import BottomNav from '@/components/BottomNav'
import { supabase, fmt, daysUntil, daysUntilLabel, isDemo, authHeaders, localDateStr, isActiveInMonth, depositGain, loanNote, isLoanPayment } from '@/lib/supabase'
import { getCatIcon, IconWallet, IconPieChart, IconTarget, IconBank, IconTrendUp, IconRefresh, IconCheck, IconDollar, IconBriefcase, IconShield, IconCalendar, IconCreditCard, IconSettings, IconCash } from '@/components/Icons'
import NotificationBell from '@/components/NotificationBell'
import type { Account, Loan, RecurringExpense, ExchangeRate, DebtRecord, CreditCard } from '@/lib/supabase'
import { useRouter } from 'next/navigation'

type PayRecord = { id: number; amount: number; date?: string; notes?: string }

type PaymentItem = {
  id: string
  name: string; amount: number; currency: string; day: number
  type: string; source: 'loan' | 'recurring'; sourceId: number
  days: number; paid: boolean; overdue: boolean
  paidRecordId?: number
  paidNotes?: string
  paidAccountId?: number
  periodYear?: number
  periodMonth?: number
  // Kısmi ödeme: bir kaleme aynı ay içinde birden fazla ödeme yapılabilir.
  // paidAmount o ana kadar ödenenin toplamı, payRecords tek tek kayıtlar.
  paidAmount: number
  payRecords: PayRecord[]
  // Aya özel tutar override'ı: baseAmount giderin normal tutarı,
  // overrideId doluysa bu ay için özel bir tutar girilmiş demektir
  baseAmount?: number
  overrideId?: number
}

type PastUnpaidItem = PaymentItem & {
  monthLabel: string
  periodYear: number
  periodMonth: number
}

type MonthKey = { year: number; month: number }

const MONTH_NAMES = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık']

function monthLabel(m: MonthKey) { return `${MONTH_NAMES[m.month-1]} ${m.year}` }
function sameMonth(a: MonthKey, b: MonthKey) { return a.year === b.year && a.month === b.month }
function monthOffset(base: MonthKey, offset: number): MonthKey {
  const d = new Date(base.year, base.month - 1 + offset, 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

// Mock data
const MOCK_ACCOUNTS: Account[] = [
  { id: 1, name: 'Ziraat TL', bank: 'Ziraat', type: 'vadesiz', currency: 'TRY', balance: 45200, is_active: true, updated_at: '' },
  { id: 2, name: 'Garanti EUR', bank: 'Garanti', type: 'vadesiz', currency: 'EUR', balance: 3200, is_active: true, updated_at: '' },
  { id: 3, name: 'İş Bankası USD', bank: 'Is Bankasi', type: 'vadesiz', currency: 'USD', balance: 1500, is_active: true, updated_at: '' },
]
const MOCK_LOANS: Loan[] = [
  { id: 1, name: 'Konut Kredisi', bank: 'Ziraat', type: 'konut', currency: 'TRY', original_amount: 850000, remaining_amount: 620000, monthly_payment: 14500, payment_day: 15, total_installments: 120, paid_installments: 24, interest_rate: 1.89, start_date: '2024-01-15', end_date: '2034-01-15', is_active: true },
]
const MOCK_RECURRING: RecurringExpense[] = [
  { id: 1, name: 'Elektrik', category: 'elektrik', amount: 350, currency: 'TRY', payment_day: 27, is_variable: true, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 2, name: 'SGK', category: 'sgk', amount: 9000, currency: 'TRY', payment_day: 28, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 3, name: 'Muhasebe', category: 'muhasebe', amount: 3500, currency: 'TRY', payment_day: 28, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 4, name: 'Internet', category: 'internet', amount: 560, currency: 'TRY', payment_day: 13, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 5, name: 'Aidat', category: 'aidat', amount: 12000, currency: 'TRY', payment_day: 15, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 6, name: 'Cep Telefonu', category: 'gsm', amount: 1100, currency: 'TRY', payment_day: 1, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
  { id: 7, name: 'Mimar Fatma', category: 'hizmet', amount: 30000, currency: 'TRY', payment_day: 30, is_variable: false, is_active: true, remind_days_before: 3, expense_type: 'one_time', expense_date: '2026-03-30' },
  { id: 8, name: 'Su Faturası', category: 'su', amount: 250, currency: 'TRY', payment_day: 15, is_variable: true, is_active: true, remind_days_before: 3, expense_type: 'recurring' },
]
const MOCK_RATES: ExchangeRate = { id: 1, date: localDateStr(), usd_try: 38.5, eur_try: 41.2, btc_usd: 84500, eth_usd: 3200, gold_try: 3950 }

export default function Dashboard() {
  const router = useRouter()
  const now = new Date()
  const currentMonth: MonthKey = { year: now.getFullYear(), month: now.getMonth() + 1 }

  const [accounts, setAccounts] = useState<Account[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [recurring, setRecurring] = useState<RecurringExpense[]>([])
  const [creditCards, setCreditCards] = useState<CreditCard[]>([])
  const [rates, setRates] = useState<ExchangeRate | null>(null)
  const [loading, setLoading] = useState(true)
  const [investTotalTry, setInvestTotalTry] = useState(0)
  const [hisseTry, setHisseTry] = useState(0)
  const [fonTry, setFonTry] = useState(0)
  const [payments, setPayments] = useState<PaymentItem[]>([])
  // İçinde olunan ayın kalemleri — hangi aya bakılırsa bakılsın değişmez (zil için)
  const [currentPayments, setCurrentPayments] = useState<PaymentItem[]>([])
  const [pastUnpaid, setPastUnpaid] = useState<PastUnpaidItem[]>([])
  const [projOpen, setProjOpen] = useState(false)   // 12 aylık projeksiyon açık mı
  // Son 6 ayın gerçekleşen (ödenen) gider toplamları — grafik için
  const [monthlySpend, setMonthlySpend] = useState<{ name: string; tutar: number }[]>([])
  const [allAlacak, setAllAlacak] = useState<DebtRecord[]>([])
  // Gerçekleşen tahsilatlar (debt_transactions) — yalnızca gösterim için;
  // projeksiyona girmez, o para zaten hesap bakiyesinde
  const [tahsilatlar, setTahsilatlar] = useState<any[]>([])
  // Tek seferlik giderlere yapılmış ödemeler — firmalara kalan borcu bulmak için
  const [oneTimePays, setOneTimePays] = useState<{ expense_id: number; amount: number }[]>([])
  const [kriptoTry, setKriptoTry] = useState(0)
  const [selectedMonth, setSelectedMonth] = useState<MonthKey>(currentMonth)
  const [monthLoading, setMonthLoading] = useState(false)
  const [heroExpanded, setHeroExpanded] = useState(false)
  // Üç aylık nakit kontrol noktaları (checkpoints tablosu)
  const [checkpoints, setCheckpoints] = useState<{ id: number; check_date: string; target_amount: number; actual_amount: number | null; actual_date: string | null; note: string | null }[]>([])
  const [cpOpen, setCpOpen] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [authUser, setAuthUser] = useState<{ name: string; avatarUrl: string } | null>(null)

  const isCurrent = sameMonth(selectedMonth, currentMonth)
  const isPast = selectedMonth.year < currentMonth.year || (selectedMonth.year === currentMonth.year && selectedMonth.month < currentMonth.month)
  const isFuture = selectedMonth.year > currentMonth.year || (selectedMonth.year === currentMonth.year && selectedMonth.month > currentMonth.month)

  // 6 ay geri, 12 ay ileri — ileriye dönük planlama için (yatay kaydırılır)
  const monthPills: MonthKey[] = []
  for (let i = -6; i <= 12; i++) monthPills.push(monthOffset(currentMonth, i))

  const loadGlobal = useCallback(async () => {
    if (isDemo) {
      setAccounts(MOCK_ACCOUNTS); setLoans(MOCK_LOANS); setRecurring(MOCK_RECURRING)
      setAllAlacak([]); setRates(MOCK_RATES); setInvestTotalTry(85000); setHisseTry(52000); setFonTry(33000); setKriptoTry(22000)
      return { accs: MOCK_ACCOUNTS, lnsList: MOCK_LOANS, recList: MOCK_RECURRING }
    }
    const [{ data: acc }, { data: lns }, { data: rec }, { data: rt }, { data: snaps }, { data: recAlacak }, { data: cryptoSnaps }, { data: crds }, { data: invs }, tahs] = await Promise.all([
      supabase.from('accounts').select('*').eq('is_active', true),
      supabase.from('loans').select('*').eq('is_active', true),
      supabase.from('recurring_expenses').select('*').eq('is_active', true).order('payment_day'),
      supabase.from('exchange_rates').select('*').order('date', { ascending: false }).limit(1),
      supabase.from('investment_snapshots').select('investment_id, total_value_try, snapshot_date').order('snapshot_date', { ascending: false }),
      supabase.from('debt_records').select('*').eq('type', 'alacak').eq('is_settled', false),
      supabase.from('investment_snapshots').select('*, investments!inner(platform, type, is_active)').eq('investments.is_active', true).in('investments.platform', ['Binance']).order('snapshot_date', { ascending: false }),
      supabase.from('credit_cards').select('*').eq('is_active', true),
      supabase.from('investments').select('*').eq('is_active', true),
      // Gerçekleşen tahsilatlar — beklenen gelirden ayrı gösterilir
      supabase.from('debt_transactions').select('*, debt_records(person_name, description)').eq('type', 'tahsilat'),
    ])
    const ratesData = rt?.[0] || null
    setAccounts(acc || []); setLoans(lns || []); setRecurring(rec || []); setAllAlacak(recAlacak || []); setRates(ratesData); setCreditCards(crds || [])
    setTahsilatlar(tahs?.data || [])
    // Tablo henüz kurulmadıysa hata döner; kart gizli kalır
    const { data: cps } = await supabase.from('checkpoints').select('*').order('check_date')
    setCheckpoints((cps || []).map((c: any) => ({ ...c, target_amount: Number(c.target_amount) || 0, actual_amount: c.actual_amount == null ? null : Number(c.actual_amount) })))
    const oneTimeIds = (rec || []).filter((r: any) => r.expense_type === 'one_time').map((r: any) => r.id)
    if (oneTimeIds.length > 0) {
      const { data: otp } = await supabase.from('recurring_payments').select('expense_id, amount').in('expense_id', oneTimeIds)
      setOneTimePays((otp || []).map((p: any) => ({ expense_id: p.expense_id, amount: Number(p.amount) || 0 })))
    } else setOneTimePays([])
    const seen = new Set<number>()
    const latestSnaps = (snaps || []).filter((sn: any) => { if (seen.has(sn.investment_id)) return false; seen.add(sn.investment_id); return true })
    const snapMap = new Map<number, number>()
    latestSnaps.forEach((sn: any) => snapMap.set(sn.investment_id, sn.total_value_try || 0))
    setInvestTotalTry(latestSnaps.reduce((s: number, sn: any) => s + (sn.total_value_try || 0), 0))
    const latestByInvestment = (cryptoSnaps || []).reduce((acc: Record<number, any>, snap: any) => { if (!acc[snap.investment_id]) acc[snap.investment_id] = snap; return acc }, {} as Record<number, any>)
    setKriptoTry(Object.values(latestByInvestment).reduce((s: number, snap: any) => s + (snap.total_value_try || 0), 0))
    // Calculate investment values by type from investments table directly
    const _toTry = (amount: number, currency: string) => currency === 'EUR' ? amount * (ratesData?.eur_try || 0) : currency === 'USD' ? amount * (ratesData?.usd_try || 0) : amount
    let _hisse = 0, _fon = 0, _kripto = 0
    ;(invs || []).forEach((inv: any) => {
      const snapVal = snapMap.get(inv.id)
      const val = snapVal || _toTry(inv.quantity * inv.avg_cost, inv.currency)
      if (inv.type === 'hisse') _hisse += val
      else if (inv.type === 'fon') _fon += val
      else if (inv.type === 'kripto') _kripto += val
    })
    setHisseTry(_hisse); setFonTry(_fon)
    if (_kripto > 0) setKriptoTry(_kripto)
    return { accs: acc || [], lnsList: lns || [], recList: rec || [] }
  }, [])

  const loadMonth = useCallback(async (m: MonthKey, lnsList: Loan[], recList: RecurringExpense[]) => {
    let paidList: any[] = []
    let ccStatements: any[] = []
    let ccCards: any[] = []
    let overrideList: any[] = []
    if (!isDemo) {
      const [{ data: paid }, { data: stmts }, { data: crds }, ovr] = await Promise.all([
        supabase.from('recurring_payments').select('*').eq('period_year', m.year).eq('period_month', m.month).eq('is_paid', true),
        supabase.from('credit_card_statements').select('*').eq('period_year', m.year).eq('period_month', m.month),
        supabase.from('credit_cards').select('*').eq('is_active', true),
        // Aya özel tutar override'ları (tablo henüz migrate edilmemişse sessizce boş geç)
        supabase.from('recurring_expense_overrides').select('*').eq('period_year', m.year).eq('period_month', m.month),
      ])
      paidList = paid || []
      ccStatements = stmts || []
      ccCards = crds || []
      overrideList = ovr?.data || []
    }
    const overrideFor = (expenseId: number) => overrideList.find((o: any) => o.expense_id === expenseId)
    const now = new Date()
    const isCurrentMonth = m.year === now.getFullYear() && m.month === now.getMonth() + 1
    const todayDay = isCurrentMonth ? now.getDate() : 32

    // Bir kaleme aynı ay içinde birden fazla ödeme yapılmış olabilir (kısmi
    // ödeme). Tamamı ödenmiş sayılması için toplamın tutarı karşılaması gerekir.
    const toRecords = (rows: any[]): PayRecord[] => rows
      .map(p => ({ id: p.id, amount: Number(p.amount) || 0, date: p.paid_date, notes: p.notes }))
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id)
    const sumOf = (recs: PayRecord[]) => recs.reduce((s, r) => s + r.amount, 0)
    const isSettled = (recs: PayRecord[], amount: number) =>
      recs.length > 0 && (amount > 0 ? sumOf(recs) >= amount - 0.01 : true)

    const loanItems: PaymentItem[] = lnsList.filter(l => l.payment_day && isActiveInMonth(l.start_date, l.end_date, m.year, m.month)).map(l => {
      const recs = toRecords(paidList.filter(p => isLoanPayment(p, l.id)))
      const isPaid = isSettled(recs, l.monthly_payment)
      return { id: `loan_${l.id}`, name: l.name, amount: l.monthly_payment, currency: l.currency, day: l.payment_day, type: 'kredi', source: 'loan' as const, sourceId: l.id, days: isCurrentMonth ? daysUntil(l.payment_day) : 0, paid: isPaid, overdue: isCurrentMonth && !isPaid && l.payment_day < todayDay, paidRecordId: recs[0]?.id, paidNotes: recs[0]?.notes, paidAmount: sumOf(recs), payRecords: recs }
    })

    const expItems: PaymentItem[] = recList.filter(r => {
      if (!r.payment_day || r.category === 'nakit') return false
      if (r.expense_type === 'one_time' && r.expense_date) { const d = new Date(r.expense_date); return d.getFullYear() === m.year && d.getMonth() + 1 === m.month }
      if (r.end_date) { const end = new Date(r.end_date); if (new Date(m.year, m.month - 1, 1) > end) return false }
      return true
    }).map(r => {
      const recs = toRecords(paidList.filter(p => p.expense_id === r.id))
      // Bu ay için özel tutar girilmişse onu kullan, yoksa giderin normal tutarı
      const ovr = overrideFor(r.id)
      const amount = ovr ? Number(ovr.amount) : r.amount
      const isPaid = isSettled(recs, amount)
      return { id: `exp_${r.id}`, name: r.name, amount, currency: r.currency, day: r.payment_day!, type: r.category, source: 'recurring' as const, sourceId: r.id, days: isCurrentMonth ? daysUntil(r.payment_day!) : 0, paid: isPaid, overdue: isCurrentMonth && !isPaid && r.payment_day! < todayDay, paidRecordId: recs[0]?.id, paidNotes: recs[0]?.notes, paidAmount: sumOf(recs), payRecords: recs, baseAmount: r.amount, overrideId: ovr?.id }
    })

    const ccItems: PaymentItem[] = ccCards.map((card: any) => {
      const stmt = ccStatements.find((s: any) => s.card_id === card.id)
      const dueDay = card.due_day || 10
      const amount = stmt?.total_amount || 0
      const days = isCurrentMonth ? daysUntil(dueDay) : 0
      const recs = toRecords(paidList.filter(p => p.notes === `cc_${card.id}`))
      const isPaid = stmt?.is_paid || isSettled(recs, amount)
      // Ekstresi girilmemiş / borcu olmayan kart ödeme listesinde yer kaplamasın
      if (amount === 0 && !isPaid) return null
      return {
        id: `cc_${card.id}`, name: card.name || 'Kredi Kartı', amount,
        currency: card.currency || 'TRY', day: dueDay, type: 'kredi_karti',
        source: 'recurring' as const, sourceId: card.id,
        days, paid: isPaid,
        overdue: isCurrentMonth && !isPaid && dueDay < todayDay && amount > 0,
        paidRecordId: recs[0]?.id, paidNotes: recs[0]?.notes,
        paidAmount: sumOf(recs), payRecords: recs,
      }
    }).filter(Boolean) as PaymentItem[]

    // Takvim sırası: ayın günü küçükten büyüğe. Ödenmiş/ödenmemiş ayrımı zaten
    // ayrı listelerde yapıldığı için burada tür önceliği uygulanmaz.
    const monthItems = [...loanItems, ...expItems, ...ccItems].sort((a, b) => a.day - b.day)
    setPayments(monthItems)
    // Zil her zaman İÇİNDE OLUNAN ayı gösterir — başka bir aya bakarken
    // o ayın kalemleri "bugün" diye bildirilmemeli
    if (isCurrentMonth) setCurrentPayments(monthItems)

    // Load past unpaid payments (only when viewing current month)
    if (isCurrentMonth && !isDemo) {
      const pastItems: PastUnpaidItem[] = []
      const spendHistory: { name: string; tutar: number }[] = []
      for (let i = 1; i <= 6; i++) {
        const pm = monthOffset(m, -i)
        const [{ data: pastPaid }, pastOvr] = await Promise.all([
          supabase.from('recurring_payments').select('*').eq('period_year', pm.year).eq('period_month', pm.month).eq('is_paid', true),
          // O aya özel tutarlar — bu liste de baz tutarı değil girilen tutarı
          // esas almalı, yoksa tutarı düşürülmüş bir ay hiç kapanmaz
          supabase.from('recurring_expense_overrides').select('*').eq('period_year', pm.year).eq('period_month', pm.month),
        ])
        const pastPaidList = pastPaid || []
        const pastOvrList = pastOvr?.data || []
        const pastAmountFor = (r: any) => {
          const o = pastOvrList.find((x: any) => x.expense_id === r.id)
          return o ? Number(o.amount) : r.amount
        }
        const pmLabel = `${MONTH_NAMES[pm.month - 1]} ${pm.year}`
        // Kayıt bu aydan sonra başladıysa o ay için "ödenmemiş" sayma
        const monthEnd = new Date(pm.year, pm.month, 0)

        // Grafik: geçen 5 ayın gerçekleşen ödeme toplamı
        if (i <= 5) {
          spendHistory.unshift({
            name: new Date(pm.year, pm.month - 1, 1).toLocaleDateString('tr-TR', { month: 'short' }),
            tutar: Math.round(pastPaidList.reduce((s: number, p: any) => s + (p.amount || 0), 0)),
          })
        }

        lnsList.filter(l => l.payment_day && isActiveInMonth(l.start_date, l.end_date, pm.year, pm.month)).forEach(l => {
          const recs = toRecords(pastPaidList.filter((p: any) => isLoanPayment(p, l.id)))
          if (!isSettled(recs, l.monthly_payment)) {
            pastItems.push({
              id: `past_loan_${l.id}_${pm.year}_${pm.month}`,
              name: l.name, amount: l.monthly_payment, currency: l.currency, day: l.payment_day,
              type: 'kredi', source: 'loan', sourceId: l.id,
              days: 0, paid: false, overdue: true,
              paidAmount: sumOf(recs), payRecords: recs,
              monthLabel: pmLabel, periodYear: pm.year, periodMonth: pm.month,
            })
          }
        })

        recList.filter(r => {
          if (!r.payment_day || r.category === 'nakit') return false
          if (r.expense_type === 'one_time') return false
          if (r.end_date) { const end = new Date(r.end_date); if (new Date(pm.year, pm.month - 1, 1) > end) return false }
          const createdAt = (r as any).created_at ? new Date((r as any).created_at) : null
          if (createdAt && createdAt > monthEnd) return false
          return true
        }).forEach(r => {
          const recs = toRecords(pastPaidList.filter((p: any) => p.expense_id === r.id))
          const tutar = pastAmountFor(r)
          if (!isSettled(recs, tutar)) {
            pastItems.push({
              id: `past_exp_${r.id}_${pm.year}_${pm.month}`,
              name: r.name, amount: tutar, currency: r.currency, day: r.payment_day!,
              type: r.category, source: 'recurring', sourceId: r.id,
              days: 0, paid: false, overdue: true,
              paidAmount: sumOf(recs), payRecords: recs,
              baseAmount: r.amount,
              overrideId: pastOvrList.find((x: any) => x.expense_id === r.id)?.id,
              monthLabel: pmLabel, periodYear: pm.year, periodMonth: pm.month,
            })
          }
        })
      }
      // Grafiğin son çubuğu: bu ay şimdiye kadar ödenenler
      spendHistory.push({
        name: new Date(m.year, m.month - 1, 1).toLocaleDateString('tr-TR', { month: 'short' }),
        tutar: Math.round(paidList.reduce((s: number, p: any) => s + (p.amount || 0), 0)),
      })
      setMonthlySpend(spendHistory)
      setPastUnpaid(pastItems)
    } else {
      setPastUnpaid([])
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null)
      if (session?.user) {
        setAuthUser({
          name: session.user.user_metadata?.full_name || '',
          avatarUrl: session.user.user_metadata?.avatar_url || '',
        })
      }
    })
    ;(async () => { const { lnsList, recList } = await loadGlobal(); await loadMonth(currentMonth, lnsList, recList); setLoading(false) })()
  }, []) // eslint-disable-line

  const initialLoadDone = useRef(false)
  useEffect(() => { if (!initialLoadDone.current) { initialLoadDone.current = true; return }; if (loans.length === 0 && recurring.length === 0) return; setMonthLoading(true); loadMonth(selectedMonth, loans, recurring).then(() => setMonthLoading(false)) }, [selectedMonth]) // eslint-disable-line

  const reloadAll = useCallback(async () => { const { lnsList, recList } = await loadGlobal(); await loadMonth(selectedMonth, lnsList, recList) }, [loadGlobal, loadMonth, selectedMonth])

  const eurTry = rates?.eur_try || 0, usdTry = rates?.usd_try || 0
  const toTry = (amount: number, currency: string) => currency === 'EUR' ? amount * eurTry : currency === 'USD' ? amount * usdTry : amount

  const cashTry = accounts.reduce((s, a) => s + toTry(a.balance, a.currency), 0)
  // Varlık toplamına yalnızca TEK SEFERLİK alacaklar girer. Tekrarlayan
  // alacaklar (maaş, kira yardımı) aylık gelirdir; bir aylık tutarlarını
  // varlık saymak, para hesaba geçtiği anda aynı parayı iki kez saymak olur —
  // gelir tarafında zaten projeksiyona ve simülasyona giriyorlar.
  const alacakTry = allAlacak
    .filter(d => !d.is_recurring)
    .reduce((s, d) => s + toTry(d.amount, d.currency), 0)

  // Vadesi geçmiş ya da 14 gün içinde dolacak tek seferlik alacaklar.
  // Giderlerdeki "Geçmiş Ödenmemiş" bölümünün alacak tarafındaki karşılığı.
  const alacakAlerts = useMemo(() => {
    const bugun = new Date(); bugun.setHours(0, 0, 0, 0)
    return allAlacak
      .filter(d => !d.is_recurring && d.due_date && !d.is_settled)
      .map(d => {
        const vade = new Date(d.due_date!); vade.setHours(0, 0, 0, 0)
        const fark = Math.round((vade.getTime() - bugun.getTime()) / 86400000)
        return { ...d, gecikti: fark < 0, gunFarki: Math.abs(fark), siraFark: fark }
      })
      .filter(d => d.siraFark <= 14)
      .sort((a, b) => a.siraFark - b.siraFark)
  }, [allAlacak])
  // Firmalara / tedarikçilere yapılacak ödemeler: bu aydan itibaren vadesi
  // gelen, tamamı ödenmemiş tek seferlik giderler. Alacakların karşılığı —
  // alacak varlığa giriyorsa bu da borç tarafına girmeli.
  const odenecekler = useMemo(() => {
    const ayBasi = `${currentMonth.year}-${String(currentMonth.month).padStart(2, '0')}-01`
    const bugun = new Date(); bugun.setHours(0, 0, 0, 0)
    return recurring
      .filter(r => r.expense_type === 'one_time' && r.expense_date && r.expense_date >= ayBasi)
      .map(r => {
        const odenen = oneTimePays.filter(p => p.expense_id === r.id).reduce((s, p) => s + p.amount, 0)
        const kalan = r.amount - odenen
        const vade = new Date(r.expense_date!); vade.setHours(0, 0, 0, 0)
        const fark = Math.round((vade.getTime() - bugun.getTime()) / 86400000)
        return { id: r.id, name: r.name, currency: r.currency, kalan, odenen, date: r.expense_date!, fark }
      })
      .filter(o => o.kalan > 0.01)
      .sort((a, b) => a.date.localeCompare(b.date))
  }, [recurring, oneTimePays]) // eslint-disable-line
  const odenecekTry = odenecekler.reduce((s, o) => s + toTry(o.kalan, o.currency), 0)
  const allInvestTry = hisseTry + fonTry + kriptoTry
  const totalAssetsTry = cashTry + (allInvestTry > 0 ? allInvestTry : investTotalTry) + alacakTry
  const tryTotal = accounts.filter(a => a.currency === 'TRY').reduce((s, a) => s + a.balance, 0)
  const eurTotal = accounts.filter(a => a.currency === 'EUR' && a.type !== 'kripto').reduce((s, a) => s + a.balance, 0)
  const usdTotal = accounts.filter(a => a.currency === 'USD').reduce((s, a) => s + a.balance, 0)
  const totalDebtTry = loans.reduce((s, l) => s + toTry(l.remaining_amount || 0, l.currency), 0)
  const monthlyTotalAll = payments.reduce((s, p) => s + toTry(p.amount, p.currency), 0)
  // Belirli bir ayın düzenli yükümlülüğü: yalnızca o ay GERÇEKTEN aktif olan
  // taksit planları ve giderler. Henüz başlamamış (Yalova Arsa → Ekim) veya
  // bitmiş (araç kirası → Aralık) kalemler sayılmaz.
  const monthlyObligation = useCallback((y: number, mo: number) => {
    const loanSum = loans
      .filter(l => l.payment_day && isActiveInMonth(l.start_date, l.end_date, y, mo))
      .reduce((s, l) => s + toTry(l.monthly_payment, l.currency), 0)
    const expSum = recurring
      .filter(r => r.payment_day && r.category !== 'nakit' && r.expense_type !== 'one_time'
        && isActiveInMonth(null, r.end_date, y, mo))
      .reduce((s, r) => s + toTry(r.amount, r.currency), 0)
    return loanSum + expSum
  }, [loans, recurring, eurTry, usdTry]) // eslint-disable-line

  // Tek seferlik giderler (perde, yaz ekstra vb.) o aya düşüyorsa
  const oneTimeForMonth = useCallback((y: number, mo: number) =>
    recurring
      .filter(r => r.expense_type === 'one_time' && r.expense_date)
      .filter(r => { const d = new Date(r.expense_date!); return d.getFullYear() === y && d.getMonth() + 1 === mo })
      .reduce((s, r) => s + toTry(r.amount, r.currency), 0)
  , [recurring, eurTry, usdTry]) // eslint-disable-line

  // İçinde olunan ayda zaten ödenmiş tutar. Nakit bakiyesi bu ödemeleri
  // yansıttığı için ilk ayın giderinden düşülür; yoksa aynı para iki kez sayılır.
  const currentPaidTotal = currentPayments.reduce((s, p) => s + toTry(p.paidAmount, p.currency), 0)

  // Belirli bir ayın gelir kalemleri:
  //   1) her ay tekrarlayan alacaklar (maaş, kira yardımı)
  //   2) vadesi o ay dolan mevduatların faiz getirisi
  //   3) vade tarihi o aya düşen tek seferlik alacaklar (Zanzibar, araç güvence…)
  const incomeItemsForMonth = useCallback((y: number, mo: number) => {
    const items: { id: string; name: string; amount: number; currency: string; kind: 'duzenli' | 'mevduat' | 'alacak'; day?: number; debtId?: number }[] = []

    allAlacak.filter(d => d.is_recurring).forEach(d => items.push({
      id: `inc_rec_${d.id}`,
      name: d.person_name, amount: d.amount, currency: d.currency,
      kind: 'duzenli', day: d.expected_day, debtId: d.id,
    }))

    accounts.filter(a => a.type === 'vadeli' && a.maturity_date).forEach(a => {
      const dt = new Date(a.maturity_date!)
      if (dt.getFullYear() !== y || dt.getMonth() + 1 !== mo) return
      const gain = depositGain(a)
      if (gain) items.push({
        id: `inc_dep_${a.id}`,
        name: `${a.name} · faiz getirisi`, amount: gain, currency: a.currency,
        kind: 'mevduat', day: dt.getDate(),
      })
    })

    allAlacak.filter(d => !d.is_recurring && d.due_date).forEach(d => {
      const dt = new Date(d.due_date!)
      if (dt.getFullYear() !== y || dt.getMonth() + 1 !== mo) return
      items.push({
        id: `inc_one_${d.id}`,
        name: d.person_name + (d.description ? ` · ${d.description}` : ''),
        amount: d.amount, currency: d.currency, kind: 'alacak', day: dt.getDate(), debtId: d.id,
      })
    })

    return items.sort((a, b) => (a.day ?? 32) - (b.day ?? 32))
  }, [allAlacak, accounts]) // eslint-disable-line

  const incomeForMonth = useCallback((y: number, mo: number) =>
    incomeItemsForMonth(y, mo).reduce((s, i) => s + toTry(i.amount, i.currency), 0)
  , [incomeItemsForMonth]) // eslint-disable-line

  // ── MEVDUAT SİMÜLASYONU ─────────────────────────────────────────────────
  // 12 aylık projeksiyon parayı ölü kabul eder: sadece harcanır. Burada para
  // vadede kalmaya devam eder, her ay faiz işler ve gerektiği kadarı çekilir.
  // Simülasyonda mevduat faizi AYRICA gelir olarak sayılmaz (vade sonu getirisi
  // burada aylık faiz olarak zaten modelleniyor) — yoksa çift sayılırdı.
  const incomeExDeposit = useCallback((y: number, mo: number) =>
    incomeItemsForMonth(y, mo)
      .filter(i => i.kind !== 'mevduat')
      .reduce((s, i) => s + toTry(i.amount, i.currency), 0)
  , [incomeItemsForMonth]) // eslint-disable-line

  // Varsayılan faiz: mevduatların bakiye ağırlıklı brüt oranı, stopaj sonrası
  const grossDepositRate = useMemo(() => {
    const deps = accounts.filter(a => a.type === 'vadeli' && a.interest_rate)
    const total = deps.reduce((s, a) => s + toTry(a.balance, a.currency), 0)
    if (!total) return 0
    return deps.reduce((s, a) => s + toTry(a.balance, a.currency) * (a.interest_rate || 0), 0) / total
  }, [accounts, eurTry, usdTry]) // eslint-disable-line

  const [simOpen, setSimOpen] = useState(false)
  const [simRate, setSimRate] = useState('')        // net yıllık faiz (%) — boş = varsayılan
  // Stopaj %17,5 — bankanın verdiği vade sonu rakamlarından doğrulandı
  // (üç mevduatın üçü de 32 gün · 365 gün bazı · 0,825 net çarpanı)
  const [simStopaj, setSimStopaj] = useState('17.5')
  const [simExtra, setSimExtra] = useState('0')     // aylık ek gelir (₺)
  const [simInflation, setSimInflation] = useState('0') // yıllık gider artışı (%)
  // Hisse ve fonlar da gerektiğinde bozulabilir — varsayılan olarak dahil
  const [simWithInvest, setSimWithInvest] = useState(true)

  const num = (s: string) => { const v = parseFloat(s.replace(',', '.')); return isNaN(v) ? 0 : v }
  const defaultNetRate = grossDepositRate * (1 - num(simStopaj) / 100)
  const netRate = simRate === '' ? defaultNetRate : num(simRate)

  const SIM_MAX_MONTHS = 360 // 30 yıl — bundan sonrası "tükenmiyor" sayılır

  // Vadeli hesaplardaki tutar faiz işler; vadesiz TL/döviz ve yatırımlar işlemez.
  // Harcama sırası: önce faiz getirmeyenler, mevduat en son kırılır.
  const depositTry = useMemo(() =>
    accounts.filter(a => a.type === 'vadeli').reduce((s, a) => s + toTry(a.balance, a.currency), 0)
  , [accounts, eurTry, usdTry]) // eslint-disable-line
  const investTry = allInvestTry > 0 ? allInvestTry : investTotalTry

  const runSim = useCallback((annualNetPct: number, isGeliri?: number) => {
    const monthlyRate = annualNetPct / 100 / 12
    const infl = num(simInflation) / 100
    const extra = isGeliri ?? num(simExtra)
    // Faiz işlemeyen kova: vadesiz hesaplar (+ istenirse hisse/fon)
    let idle = Math.max(0, cashTry - depositTry) + (simWithInvest ? investTry : 0)
    let deposit = depositTry
    let interestTotal = 0
    const marks: { m: MonthKey; balance: number; interestYear: number }[] = []
    let interestYear = 0

    for (let i = 0; i < SIM_MAX_MONTHS; i++) {
      const m = monthOffset(currentMonth, i)
      const growth = Math.pow(1 + infl, i / 12)
      let out = (monthlyObligation(m.year, m.month) + oneTimeForMonth(m.year, m.month)) * growth
      if (i === 0) out = Math.max(0, out - currentPaidTotal)
      const income = incomeExDeposit(m.year, m.month) + extra
      const interest = deposit > 0 ? deposit * monthlyRate : 0
      deposit += interest
      interestTotal += interest
      interestYear += interest

      const net = income - out
      if (net >= 0) idle += net
      else {
        let need = -net
        const fromIdle = Math.min(idle, need)
        idle -= fromIdle; need -= fromIdle
        deposit -= need            // nakit bitince mevduat kırılır
      }
      const balance = idle + deposit

      if (balance <= 0) {
        marks.push({ m, balance: 0, interestYear })
        return { months: i + 1, endMonth: m, marks, interestTotal, finalBalance: 0 }
      }
      if ((i + 1) % 12 === 0) {
        marks.push({ m, balance, interestYear })
        interestYear = 0
      }
    }
    return { months: null, endMonth: null, marks, interestTotal, finalBalance: idle + deposit }
  }, [cashTry, depositTry, investTry, simWithInvest, currentMonth, currentPaidTotal, monthlyObligation, oneTimeForMonth, incomeExDeposit, simInflation, simExtra]) // eslint-disable-line

  // ── 12 AYLIK PROJEKSİYON ────────────────────────────────────────────────
  // Simülasyonla aynı model (aynı başlangıç parası, aynı faiz, aynı ilk ay
  // düzeltmesi): iki ekran ve "ne kadar dayanırım" aynı ayı göstersin.

  const projection = useMemo(() => {
    const rows: { m: MonthKey; out: number; income: number; faiz: number; net: number; cumulative: number }[] = []
    // İki kova: mevduat faiz işler, vadesiz/döviz işlemez. Harcama önce faiz
    // getirmeyenden karşılanır, mevduat en son kırılır — faiz de bakiye
    // azaldıkça kendiliğinden azalır.
    let mevduat = depositTry
    let bos = Math.max(0, cashTry - depositTry) + investTry
    const aylikFaiz = netRate / 100 / 12
    for (let i = 0; i < 12; i++) {
      const m = monthOffset(currentMonth, i)
      let out = monthlyObligation(m.year, m.month) + oneTimeForMonth(m.year, m.month)
      if (i === 0) out = Math.max(0, out - currentPaidTotal)
      // Vade sonu getirisi ayrıca gelir sayılmaz — aylık faiz zaten onu modelliyor
      const income = incomeExDeposit(m.year, m.month)
      const faiz = mevduat > 0 ? mevduat * aylikFaiz : 0
      mevduat += faiz
      const net = income + faiz - out
      const akis = income - out
      if (akis >= 0) bos += akis
      else {
        let ihtiyac = -akis
        const a = Math.min(bos, ihtiyac); bos -= a; ihtiyac -= a
        mevduat -= ihtiyac
      }
      const cumulative = bos + mevduat
      rows.push({ m, out, income, faiz, net, cumulative })
    }
    return rows
  }, [cashTry, depositTry, investTry, netRate, currentPaidTotal, incomeExDeposit, monthlyObligation, oneTimeForMonth]) // eslint-disable-line

  // Nakit hangi ay tükeniyor (yoksa null)
  const depletionMonth = projection.find(r => r.cumulative < 0)?.m ?? null

  const sim = useMemo(() => runSim(netRate), [runSim, netRate])

  // 34 → "2 yıl 10 ay"
  const durationLabel = (months: number | null) => {
    if (months === null) return '30+ yıl'
    const y = Math.floor(months / 12), mo = months % 12
    if (y === 0) return `${mo} ay`
    if (mo === 0) return `${y} yıl`
    return `${y} yıl ${mo} ay`
  }

  // Projeksiyon tahmindir — kuruş göstermek hem yanıltıcı hem de dar ekranda
  // sütunları taşırıyor. Tam tutar: ₺446.978 · kısa tutar: 447k / 4,1M
  const projAmt = (n: number) => '₺' + Math.round(n).toLocaleString('tr-TR')
  const projShort = (n: number) => {
    const sign = n < 0 ? '−' : ''
    const abs = Math.abs(n)
    if (abs >= 1000000) return sign + '₺' + (abs / 1000000).toFixed(1).replace('.', ',') + 'M'
    if (abs >= 1000) return sign + '₺' + Math.round(abs / 1000) + 'k'
    return sign + '₺' + Math.round(abs)
  }

  const unpaidPayments = payments.filter(p => !p.paid)
  const paidPayments = payments.filter(p => p.paid)
  const overduePayments = payments.filter(p => p.overdue)
  const totalObligation = payments.reduce((s, p) => s + toTry(p.amount, p.currency), 0)
  // Kısmi ödemeler de sayılır: ödenen = her kalemde o ana kadar ödenen toplam,
  // kalan = tutar eksi ödenen (hiçbiri eksiye düşmez)
  const paidTotal = payments.reduce((s, p) => s + toTry(p.paidAmount, p.currency), 0)
  const remainingTotal = payments.reduce((s, p) => s + toTry(Math.max(0, p.amount - p.paidAmount), p.currency), 0)
  const paidPct = totalObligation > 0 ? Math.min(100, Math.round((paidTotal / totalObligation) * 100)) : 0

  // Seçili ayın kasaya giren parası: beklenen gelirler + o ay fiilen yapılan
  // tahsilatlar. Net, ayın kasada artıya mı eksiye mi kapandığını gösterir.
  const ayTahsilat = tahsilatlar
    .filter(t => {
      if (!t.transaction_date) return false
      const d = new Date(t.transaction_date)
      return d.getFullYear() === selectedMonth.year && d.getMonth() + 1 === selectedMonth.month
    })
    .reduce((s2, t) => s2 + toTry(t.amount || 0, t.currency || 'TRY'), 0)
  // Bu ay zaten tahsil edilmiş bir alacak "beklenen" olarak bir daha sayılmaz
  const ayTahsilEdilenIds = new Set(tahsilatlar
    .filter(t => {
      if (!t.transaction_date) return false
      const d = new Date(t.transaction_date)
      return d.getFullYear() === selectedMonth.year && d.getMonth() + 1 === selectedMonth.month
    })
    .map(t => t.debt_id))
  const ayBeklenen = incomeItemsForMonth(selectedMonth.year, selectedMonth.month)
    .filter(i => !i.debtId || !ayTahsilEdilenIds.has(i.debtId))
  const ayGelir = ayTahsilat + ayBeklenen.reduce((s2, i) => s2 + toTry(i.amount, i.currency), 0)
  // Ayın neti: kasaya giren (tahsil edilen + beklenen) eksi o ayın bütün ödemeleri
  const ayNet = ayGelir - totalObligation

  // Gerçek veri: son 6 ayın ödenen toplamları (demo/ilk yüklemede bu ayın yükümlülüğü gösterilir)
  const chartData = monthlySpend.length > 0
    ? monthlySpend
    : Array.from({ length: 6 }, (_, i) => {
        const d = new Date(); d.setMonth(d.getMonth() - (5 - i))
        return { name: d.toLocaleDateString('tr-TR', { month: 'short' }), tutar: Math.round(monthlyTotalAll) }
      })

  const defaultAccountId = () => accounts.find(a => /garanti/i.test(a.bank || ''))?.id ?? accounts[0]?.id ?? null

  const [payModal, setPayModal] = useState<PaymentItem | null>(null)
  const [payAccountId, setPayAccountId] = useState<number | null>(null)
  const [payMethod, setPayMethod] = useState<'hesap' | 'kredi_karti' | 'nakit'>('hesap')
  // Ödeme tutarı düzenlenebilir — kalan tutardan azı girilirse kısmi ödeme olur
  const [payAmount, setPayAmount] = useState('')
  const [deletingRecId, setDeletingRecId] = useState<number | null>(null)
  // Alacak erteleme: vade tarihini ileri taşır, eski vadeyi nota yazar
  const [erteleModal, setErteleModal] = useState<any | null>(null)
  const [erteleDate, setErteleDate] = useState('')
  const [erteleSaving, setErteleSaving] = useState(false)

  async function handleErtele() {
    if (!erteleModal || !erteleDate) return
    setErteleSaving(true)
    const eski = erteleModal.due_date
    const not = `${erteleModal.notes ? erteleModal.notes + ' · ' : ''}${eski} tarihinden ${erteleDate}'e ertelendi`
    const { error } = await supabase.from('debt_records')
      .update({ due_date: erteleDate, notes: not }).eq('id', erteleModal.id)
    setErteleSaving(false)
    if (error) { alert('Hata: ' + error.message); return }
    setErteleModal(null); setErteleDate('')
    await reloadAll()
  }
  const [payCardId, setPayCardId] = useState<number | null>(null)
  const [paying, setPaying] = useState(false)
  const [undoConfirm, setUndoConfirm] = useState<PaymentItem | null>(null)
  const [undoing, setUndoing] = useState(false)

  // Aya özel tutar düzenleme (ör. Garanti KK normalde 125.000, bu ay 200.000)
  const [amountModal, setAmountModal] = useState<PaymentItem | null>(null)
  const [amountInput, setAmountInput] = useState('')
  const [amountSaving, setAmountSaving] = useState(false)

  function openAmountModal(p: PaymentItem) {
    setAmountModal(p)
    setAmountInput(String(p.amount ?? ''))
  }

  // Bu ayın tutarını kaydet (upsert) — giderin normal tutarına dokunmaz
  async function handleAmountSave() {
    if (!amountModal) return
    const value = parseFloat(amountInput.replace(',', '.'))
    if (isNaN(value) || value < 0) { alert('Geçerli bir tutar girin'); return }
    setAmountSaving(true)
    const year = amountModal.periodYear ?? selectedMonth.year
    const month = amountModal.periodMonth ?? selectedMonth.month
    const { error } = await supabase.from('recurring_expense_overrides').upsert({
      expense_id: amountModal.sourceId,
      period_year: year,
      period_month: month,
      amount: value,
      ...(userId ? { user_id: userId } : {}),
    }, { onConflict: 'expense_id,period_year,period_month' })
    setAmountSaving(false)
    if (error) {
      alert(error.message?.includes('recurring_expense_overrides')
        ? 'Bu özellik için veritabanı güncellemesi gerekiyor (20260811_expense_month_overrides.sql)'
        : 'Hata: ' + error.message)
      return
    }
    setAmountModal(null)
    await reloadAll()
  }

  // Override'ı sil → gider normal tutarına döner
  async function handleAmountReset() {
    if (!amountModal?.overrideId) { setAmountModal(null); return }
    setAmountSaving(true)
    const { error } = await supabase.from('recurring_expense_overrides').delete().eq('id', amountModal.overrideId)
    setAmountSaving(false)
    if (error) { alert('Hata: ' + error.message); return }
    setAmountModal(null)
    await reloadAll()
  }

  async function handlePay() {
    if (!payModal) return
    if (payMethod === 'hesap' && !payAccountId) return
    if (payMethod === 'kredi_karti' && !payCardId) return
    // Kısmi ödeme: modalda girilen tutar esas alınır, boşsa kalan tutar
    const payAmt = (() => {
      const v = parseFloat(payAmount.replace(',', '.'))
      return isNaN(v) || v <= 0 ? Math.max(0, payModal.amount - payModal.paidAmount) : v
    })()
    if (payAmt <= 0) return
    setPaying(true)
    if (!isDemo) {
      const year = payModal.periodYear ?? now.getFullYear()
      const month = payModal.periodMonth ?? (now.getMonth() + 1)
      const today = localDateStr(now)
      const paymentNotes = payMethod === 'nakit' ? 'nakit' : payMethod === 'kredi_karti' ? `kk_${payCardId}` : undefined

      // Hesaptan ödemede düşülecek tutarı önceden hesapla — geri alma için
      // ödeme kaydına account_id/account_amount olarak yazılır
      let payAccount: Account | undefined
      let deduct = 0
      if (payMethod === 'hesap' && payAccountId) {
        payAccount = accounts.find(a => a.id === payAccountId)
        if (payAccount) {
          deduct = payAmt
          if (payModal.currency !== payAccount.currency) {
            const tryAmt = toTry(payAmt, payModal.currency)
            deduct = payAccount.currency === 'EUR' ? tryAmt / eurTry : payAccount.currency === 'USD' ? tryAmt / usdTry : tryAmt
          }
        }
      }
      const accountCols = payAccount ? { account_id: payAccount.id, account_amount: deduct } : {}
      // account_id/loan_id kolonları henüz migrate edilmemiş DB'lerde kolonsuz tekrar dene.
      // Kolon düşse bile krediyle bağ notes içindeki "loan_<id>" öneki sayesinde korunur.
      const missingColumn = (e: any) => !!e && (e.code === '42703' || (e.message || '').includes('column'))
      const insertPayment = async (rec: any) => {
        let res = await supabase.from('recurring_payments').insert({ ...rec, ...accountCols })
        if (missingColumn(res.error)) {
          res = await supabase.from('recurring_payments').insert(rec)
          if (missingColumn(res.error)) {
            const { loan_id, ...rest } = rec
            res = await supabase.from('recurring_payments').insert(rest)
          }
        }
        return res
      }

      if (payModal.source === 'recurring') {
        const isCC = payModal.type === 'kredi_karti'
        const { error } = await insertPayment({
          expense_id: isCC ? null : payModal.sourceId,
          notes: isCC ? `cc_${payModal.sourceId}` : (paymentNotes || null),
          period_year: year, period_month: month, amount: payAmt, is_paid: true, paid_date: today,
          ...(userId ? { user_id: userId } : {})
        })
        if (error) { alert('Hata: ' + error.message); setPaying(false); return }
        if (isCC) {
          const stmt = await supabase.from('credit_card_statements').select('id').eq('card_id', payModal.sourceId).eq('period_year', year).eq('period_month', month).single()
          if (stmt.data) {
            const { error: stmtErr } = await supabase.from('credit_card_statements').update({ is_paid: true }).eq('id', stmt.data.id)
            if (stmtErr) alert('Uyarı: Ekstre ödendi olarak işaretlenemedi: ' + stmtErr.message)
          }
        }
      }
      if (payModal.source === 'loan') {
        // Krediyle bağ HEM loan_id kolonuna HEM de notes'a ("loan_<id>|nakit")
        // yazılır. Yöntem bilgisi ikinci parçada durur; böylece nakit/kart ile
        // ödenen taksit de eşleşir ve kolon olmayan kurulumlarda kaybolmaz.
        const { error } = await insertPayment({ expense_id: null, loan_id: payModal.sourceId, notes: loanNote(payModal.sourceId, paymentNotes), period_year: year, period_month: month, amount: payAmt, is_paid: true, paid_date: today, ...(userId ? { user_id: userId } : {}) })
        if (error) { alert('Hata: ' + error.message); setPaying(false); return }
        const loan = loans.find(l => l.id === payModal.sourceId)
        if (loan) {
          const { error: loanErr } = await supabase.from('loans').update({ paid_installments: loan.paid_installments + 1, remaining_amount: Math.max(0, (loan.remaining_amount || 0) - payAmt) }).eq('id', payModal.sourceId)
          if (loanErr) alert('Uyarı: Kredi taksit bilgisi güncellenemedi: ' + loanErr.message)
        }
      }

      if (payMethod === 'hesap' && payAccountId) {
        if (payAccount) {
          const { error: balErr } = await supabase.from('accounts').update({ balance: payAccount.balance - deduct }).eq('id', payAccountId)
          if (balErr) alert('Uyarı: Hesap bakiyesi düşülemedi: ' + balErr.message)
          else setAccounts(prev => prev.map(a => a.id === payAccountId ? { ...a, balance: a.balance - deduct } : a))
        }
      } else if (payMethod === 'kredi_karti' && payCardId) {
        // Add as credit card transaction
        const stmtMonth = month, stmtYear = year
        const { data: existingStmt } = await supabase.from('credit_card_statements').select('*').eq('card_id', payCardId).eq('period_year', stmtYear).eq('period_month', stmtMonth)
        if (existingStmt && existingStmt.length > 0) {
          await supabase.from('credit_card_transactions').insert({ card_id: payCardId, statement_id: existingStmt[0].id, transaction_date: today, description: payModal.name, category: payModal.type, amount: payAmt, currency: payModal.currency, ...(userId ? { user_id: userId } : {}) })
          await supabase.from('credit_card_statements').update({ total_amount: (existingStmt[0].total_amount || 0) + payAmt }).eq('id', existingStmt[0].id)
        } else {
          const { data: newStmt } = await supabase.from('credit_card_statements').insert({ card_id: payCardId, period_year: stmtYear, period_month: stmtMonth, total_amount: payAmt, minimum_payment: 0, is_paid: false, ...(userId ? { user_id: userId } : {}) }).select().single()
          if (newStmt) await supabase.from('credit_card_transactions').insert({ card_id: payCardId, statement_id: newStmt.id, transaction_date: today, description: payModal.name, category: payModal.type, amount: payAmt, currency: payModal.currency, ...(userId ? { user_id: userId } : {}) })
        }
      }
      // nakit: no account deduction, just record the payment
    }
    // Optimistik güncelleme yalnızca bu ayın listesi için — geçmiş bir ayın
    // ödemesi mevcut ayın satırını yanlışlıkla "ödendi" yapmasın
    const isCurrentPeriod = !payModal.periodYear || (payModal.periodYear === now.getFullYear() && payModal.periodMonth === now.getMonth() + 1)
    if (isCurrentPeriod) {
      setPayments(prev => prev.map(p => {
        if (p.source !== payModal.source || p.sourceId !== payModal.sourceId) return p
        // Kısmi ödemede satır "ödendi"ye atlamamalı — yalnızca ödenen artar
        const paidAmount = p.paidAmount + payAmt
        const paid = p.amount > 0 ? paidAmount >= p.amount - 0.01 : true
        return { ...p, paidAmount, paid, overdue: paid ? false : p.overdue }
      }))
    }
    setPaying(false); setPayModal(null); setPayAmount(''); setPayAccountId(null); setPayMethod('hesap'); setPayCardId(null)
    if (!isDemo) reloadAll()
  }

  // notes alanındaki yöntem bilgisini okunur etikete çevirir
  // ('nakit' · 'kk_3' · 'loan_5|nakit' · 'cc_2' · null)
  function methodLabel(notes?: string | null): string {
    const n = (notes || '').split('|').pop() || ''
    if (n === 'nakit') return '· Nakit'
    if (n.startsWith('kk_')) return '· Kredi kartı'
    return ''
  }

  // Tek bir ödeme hareketini sil (kısmi ödemelerde tümünü geri almadan)
  async function handleDeleteRecord(recordId: number) {
    if (!payModal) return
    setDeletingRecId(recordId)
    const { data: rec } = await supabase.from('recurring_payments').select('*').eq('id', recordId).single()
    if (rec) {
      // Hesaptan ödenmişse tutarı iade et
      if (rec.account_id && rec.account_amount) {
        const { data: acc } = await supabase.from('accounts').select('id, balance').eq('id', rec.account_id).single()
        if (acc) await supabase.from('accounts').update({ balance: (acc.balance || 0) + rec.account_amount }).eq('id', acc.id)
      }
      // Kredi taksidiyse ödenen taksit sayacını geri al
      if (payModal.source === 'loan') {
        const loan = loans.find(l => l.id === payModal.sourceId)
        if (loan) {
          await supabase.from('loans').update({
            paid_installments: Math.max(0, loan.paid_installments - 1),
            remaining_amount: (loan.remaining_amount || 0) + (rec.amount || 0),
          }).eq('id', loan.id)
        }
      }
      const { error } = await supabase.from('recurring_payments').delete().eq('id', recordId)
      if (error) { alert('Hata: ' + error.message); setDeletingRecId(null); return }
    }
    setDeletingRecId(null)
    setPayModal(null); setPayAmount('')
    await reloadAll()
  }

  // Beklenen bir geliri "tahsil edildi" olarak işaretle.
  // Tekrarlayan alacaklarda (maaş, kira yardımı) yalnızca hareket yazılır —
  // tutar aylık gelirdir, azaltılmaz. Tek seferliklerde kalan da düşülür.
  const [tahsilEden, setTahsilEden] = useState<string | null>(null)
  async function handleTahsilEt(inc: { id: string; amount: number; currency: string; kind: string; debtId?: number }) {
    if (!inc.debtId || isDemo) return
    setTahsilEden(inc.id)
    const d = allAlacak.find(x => x.id === inc.debtId)
    const { error } = await supabase.from('debt_transactions').insert({
      debt_id: inc.debtId, type: 'tahsilat', amount: inc.amount,
      currency: inc.currency, transaction_date: localDateStr(now),
      ...(userId ? { user_id: userId } : {}),
    })
    if (error) { alert('Hata: ' + error.message); setTahsilEden(null); return }
    if (inc.kind === 'alacak' && d) {
      const kalan = Math.max(0, d.amount - inc.amount)
      const { error: e2 } = await supabase.from('debt_records').update({
        amount: kalan,
        paid_amount: (d.paid_amount || 0) + inc.amount,
        total_amount: d.total_amount || d.amount,
        is_settled: kalan <= 0.01,
      }).eq('id', d.id)
      if (e2) alert('Uyarı: Alacak bakiyesi güncellenemedi: ' + e2.message)
    }
    setTahsilEden(null)
    await reloadAll()
  }

  async function handleUndo() {
    if (!undoConfirm || !undoConfirm.paidRecordId) return
    setUndoing(true)

    const { data: paymentRecord } = await supabase.from('recurring_payments').select('*').eq('id', undoConfirm.paidRecordId).single()

    if (paymentRecord) {
      // Reverse loan installment if it's a loan payment
      if (undoConfirm.source === 'loan') {
        const loan = loans.find(l => l.id === undoConfirm.sourceId)
        if (loan) {
          const { error } = await supabase.from('loans').update({
            paid_installments: Math.max(0, loan.paid_installments - 1),
            remaining_amount: (loan.remaining_amount || 0) + undoConfirm.amount,
          }).eq('id', undoConfirm.sourceId)
          if (error) alert('Uyarı: Kredi taksit bilgisi geri alınamadı: ' + error.message)
        }
      }

      // Ödeme bir hesaptan yapıldıysa düşülen tutarı hesaba iade et
      if (paymentRecord.account_id && paymentRecord.account_amount) {
        const { data: acc } = await supabase.from('accounts').select('id, balance').eq('id', paymentRecord.account_id).single()
        if (acc) {
          const { error } = await supabase.from('accounts').update({ balance: (acc.balance || 0) + paymentRecord.account_amount }).eq('id', acc.id)
          if (error) alert('Uyarı: Hesap bakiyesi iade edilemedi: ' + error.message)
        }
      }

      // Kredi kartı ödemesi geri alınıyorsa ekstredeki is_paid işaretini de kaldır
      if (undoConfirm.source === 'recurring' && undoConfirm.type === 'kredi_karti') {
        const year = undoConfirm.periodYear ?? now.getFullYear()
        const month = undoConfirm.periodMonth ?? (now.getMonth() + 1)
        await supabase.from('credit_card_statements').update({ is_paid: false })
          .eq('card_id', undoConfirm.sourceId).eq('period_year', year).eq('period_month', month)
      }

      // Delete the recurring_payments record
      await supabase.from('recurring_payments').delete().eq('id', undoConfirm.paidRecordId)
    }

    setUndoing(false)
    setUndoConfirm(null)
    await reloadAll()
  }

  const hour = now.getHours()
  const greeting = hour < 12 ? 'Gunaydin' : hour < 18 ? 'Iyi Gunler' : 'Iyi Aksamlar'
  const selMonthShort = MONTH_NAMES[selectedMonth.month - 1].substring(0, 3)

  if (loading) return (
    <div className="flex items-center justify-center h-screen" style={{ color: 'var(--muted)' }}>
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-extrabold text-white" style={{ background: 'linear-gradient(135deg, #2b2d6e, #4a4db0)' }}>F</div>
        <div className="text-sm font-medium">Yukleniyor...</div>
      </div>
    </div>
  )

  const renderPaymentItem = (p: PaymentItem) => {
    const isUrgent = isCurrent && !p.paid && !p.overdue && p.days <= 3
    let statusColor = 'var(--muted)'
    if (p.paid) { statusColor = '#30a46c' }
    else if (p.overdue) { statusColor = '#e5a000' }
    else if (isUrgent) { statusColor = '#e5484d' }

    const isLoan = p.source === 'loan'
    const isCC = p.type === 'kredi_karti'
    // Kısmi ödeme: bir şeyler ödenmiş ama tutar kapanmamış
    const isPartial = !p.paid && p.paidAmount > 0
    // Tüm satırlar aynı biçimde: çerçeve/zemin farkı listeyi okunmaz yapıyordu.
    // Vurgu artık yalnızca ikon ve tutar renginden geliyor.
    const isHighlight = isLoan

    return (
      <div key={p.id} className="tx-item" style={{ opacity: p.paid ? 0.5 : 1 }}>
        <div className="tx-icon">
          {p.paid ? <IconCheck color="#30a46c" size={20} strokeWidth={2.5} /> : getCatIcon(p.type, { color: isLoan ? '#e5484d' : 'var(--primary)', size: 20 })}
        </div>
        <div className="tx-info">
          <div className="tx-name" style={{ textDecoration: p.paid ? 'line-through' : 'none', fontWeight: isHighlight ? 700 : undefined }}>{p.name}</div>
          <div className="tx-detail" style={{ color: isPartial ? '#e5a000' : statusColor }}>
            {p.paid ? 'Ödendi' : (() => {
              const dateStr = `${p.day} ${selMonthShort}`
              // Kısmi ödeme: ne kadarı ödendi, ne kadarı kaldı
              if (isPartial) {
                const kalan = fmt(Math.max(0, p.amount - p.paidAmount), p.currency)
                return `${fmt(p.paidAmount, p.currency)} ödendi · kalan ${kalan}`
              }
              if (p.overdue) return `Gecikti · ${dateStr}`
              // "3 gün sonra / Bugün" yalnızca içinde olunan ay için anlamlı.
              // Başka bir aya bakarken days = 0 olduğundan her satır "Bugün"
              // görünüyordu — orada sadece tarihi göster.
              if (!isCurrent) return dateStr
              return `${dateStr} · ${daysUntilLabel(p.days)}`
            })()}
          </div>
        </div>
        <div className="tx-amount">
          <div className="tx-value" style={{ color: p.paid ? '#30a46c' : isLoan ? '#e5484d' : 'var(--text)', textDecoration: p.paid ? 'line-through' : 'none', fontWeight: isHighlight ? 700 : undefined }}>
            {fmt(p.amount, p.currency)}
            {/* Bu ay normal tutardan farklıysa göster */}
            {p.overrideId && p.baseAmount != null && p.baseAmount !== p.amount && (
              <span className="text-[10px] font-normal ml-1" style={{ color: 'var(--muted)' }}>
                (normal {fmt(p.baseAmount, p.currency)})
              </span>
            )}
          </div>
          {/* Düzenli giderlerde bu ayın tutarını değiştir */}
          {p.source === 'recurring' && !isCC && (
            <button onClick={() => openAmountModal(p)}
              className="tx-badge" style={{ background: 'var(--glass-fill-soft)', color: 'var(--muted)', border: 'none', cursor: 'pointer', marginRight: 4 }}
              title="Bu ayın tutarını düzenle">
              ₺ Tutar
            </button>
          )}
          {isCurrent && !p.paid && (
            <button onClick={() => { setPayModal(p); setPayAmount(String(Math.max(0, p.amount - p.paidAmount))); setPayAccountId(defaultAccountId()); setPayMethod('hesap'); setPayCardId(creditCards[0]?.id || null) }}
              className="tx-badge" style={{ background: p.overdue ? 'rgba(229,160,0,0.08)' : 'rgba(43,45,110,0.06)', color: p.overdue ? '#e5a000' : '#2b2d6e', border: 'none', cursor: 'pointer' }}>
              {p.overdue ? 'Onayla' : 'Öde'}
            </button>
          )}
          {p.paid && p.paidRecordId && (
            <button onClick={() => setUndoConfirm(p)}
              className="text-[10px] font-medium mt-0.5"
              style={{ color: 'var(--muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, opacity: 0.7 }}>
              ↩ Geri Al
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="app-layout">
      {/* Background blobs */}
      <div className="bg-blobs"><div className="bg-blob-3" /><div className="bg-blob-4" /></div>
      <BottomNav />
      <div className="app-main pb-32 page-enter">
        {/* ===== HEADER ===== */}
        <div className="flex justify-between items-center px-5 pt-6 pb-2">
          <div className="flex items-center gap-3">
            {authUser?.avatarUrl ? (
              <img src={authUser.avatarUrl} alt="avatar" className="w-11 h-11 rounded-full object-cover"
                style={{ border: '2.5px solid var(--border)' }} />
            ) : (
              <div className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-extrabold text-white flex-shrink-0"
                style={{ background: 'linear-gradient(135deg, #2b2d6e, #4a4db0)', border: '2.5px solid var(--border)' }}>
                {authUser?.name ? authUser.name.charAt(0).toUpperCase() : 'F'}
              </div>
            )}
            <div>
              <span className="text-lg" style={{ color: 'var(--text)' }}>Merhaba </span>
              <span className="text-lg font-extrabold" style={{ color: 'var(--text)' }}>{authUser?.name ? authUser.name.split(' ')[0] : 'Atakan'}!</span>
              <div className="text-[9px] font-medium" style={{ color: 'var(--muted)' }}>v2.1.0</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={async () => { if (isDemo) return; setLoading(true); await fetch('/api/update-rates', { headers: await authHeaders() }); await reloadAll(); setLoading(false) }}
              className="w-10 h-10 rounded-full flex items-center justify-center"
              style={{ background: 'var(--glass-fill-soft)' }}>
              <IconRefresh color="var(--primary)" size={18} strokeWidth={2} />
            </button>
            <NotificationBell payments={currentPayments} />
            <button onClick={() => router.push('/settings')} className="w-10 h-10 rounded-full flex items-center justify-center"
              style={{ background: 'var(--glass-fill-soft)' }}>
              <IconSettings color="var(--primary)" size={18} strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* ===== HERO CARD ===== */}
        <div className="mx-4 mt-3 card-hero p-6" style={{ position: 'relative', zIndex: 1, cursor: 'pointer', transition: 'all 0.3s ease' }}
          onClick={() => setHeroExpanded(e => !e)}>
          <div className="flex items-center justify-between mb-1" style={{ position: 'relative', zIndex: 2 }}>
            <div className="text-[11px] font-medium uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.7)' }}>Toplam Varlık</div>
            <IconWallet color="rgba(255,255,255,0.55)" size={20} />
          </div>
          <div className="mono text-3xl font-extrabold mb-1" style={{ position: 'relative', zIndex: 2 }}>{fmt(totalAssetsTry)}</div>
          {odenecekTry > 0 && (
            <div className="text-[11px] mb-1" style={{ position: 'relative', zIndex: 2, color: 'rgba(255,255,255,0.8)' }}>
              Firmalara ödenecek <span className="mono font-bold" style={{ color: '#ffb4b4' }}>−{fmt(odenecekTry)}</span>
              {' · '}kalan <span className="mono font-bold">{fmt(totalAssetsTry - odenecekTry)}</span>
            </div>
          )}
          <div className="text-[10px] mb-4" style={{ position: 'relative', zIndex: 2, color: 'rgba(255,255,255,0.72)' }}>
            {heroExpanded ? 'Gizlemek için dokun ↑' : 'Detaylar için dokun ↓'}
          </div>
          <div className="flex gap-2" style={{ position: 'relative', zIndex: 2 }}>
            {[
              { label: 'TRY', value: fmt(tryTotal) },
              { label: 'EUR', value: fmt(eurTotal, 'EUR') },
              { label: 'USD', value: fmt(usdTotal, 'USD') },
            ].map(c => (
              <div key={c.label} className="flex-1 rounded-full py-2 px-3 text-center"
                style={{ border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)' }}>
                <div className="text-[9px] font-medium" style={{ color: 'rgba(255,255,255,0.75)' }}>{c.label}</div>
                <div className="mono text-[11px] font-bold mt-0.5">{c.value}</div>
              </div>
            ))}
          </div>

          {/* Expanded detail section */}
          <div style={{
            position: 'relative', zIndex: 2,
            maxHeight: heroExpanded ? 300 : 0,
            overflow: 'hidden',
            transition: 'max-height 0.35s ease, opacity 0.3s ease, margin 0.3s ease',
            opacity: heroExpanded ? 1 : 0,
            marginTop: heroExpanded ? 20 : 0,
          }}>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 16 }}>
              <div className="text-[9px] font-medium uppercase tracking-wider mb-3" style={{ color: 'rgba(255,255,255,0.72)' }}>Varlık Dağılımı</div>
              <div className="flex flex-col gap-3">
                {[
                  { label: 'Nakit', value: cashTry, icon: '🏦' },
                  { label: 'Hisse', value: hisseTry, icon: '📊' },
                  { label: 'Kripto', value: kriptoTry, icon: '₿' },
                  { label: 'Fon', value: fonTry, icon: '📈' },
                  { label: 'Alacak', value: alacakTry, icon: '💰' },
                ].filter(r => r.value > 0).map(r => {
                  const pct = totalAssetsTry > 0 ? Math.round((r.value / totalAssetsTry) * 100) : 0
                  return (
                    <div key={r.label}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px]">{r.icon}</span>
                          <span className="text-[11px] font-medium" style={{ color: 'rgba(255,255,255,0.7)' }}>{r.label}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="mono text-[11px] font-bold">{fmt(r.value)}</span>
                          <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full"
                            style={{ background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)' }}>%{pct}</span>
                        </div>
                      </div>
                      <div className="w-full rounded-full" style={{ height: 3, background: 'rgba(255,255,255,0.1)' }}>
                        <div className="rounded-full" style={{ height: 3, width: `${pct}%`, background: 'rgba(255,255,255,0.5)', transition: 'width 0.5s ease' }} />
                      </div>
                    </div>
                  )
                })}
              </div>
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', marginTop: 14, paddingTop: 12 }}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px]" style={{ color: 'rgba(255,255,255,0.6)' }}>Toplam Borç</span>
                  <span className="mono text-[11px] font-bold" style={{ color: '#ff8a8a' }}>{fmt(totalDebtTry)}</span>
                </div>
                {odenecekTry > 0 && (
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[10px]" style={{ color: 'rgba(255,255,255,0.6)' }}>Firmalara Ödenecek</span>
                    <span className="mono text-[11px] font-bold" style={{ color: '#ff8a8a' }}>{fmt(odenecekTry)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between mt-2">
                  <span className="text-[10px] font-semibold" style={{ color: 'rgba(255,255,255,0.8)' }}>Net Varlık</span>
                  <span className="mono text-[13px] font-extrabold" style={{ color: totalAssetsTry - totalDebtTry - odenecekTry >= 0 ? '#86efac' : '#ff8a8a' }}>
                    {fmt(totalAssetsTry - totalDebtTry - odenecekTry)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ===== VARLIK DAĞILIMI ===== */}
        {(() => {
          const assetSlices = [
            { label: 'Nakit', value: cashTry, color: '#2b2d6e' },
            { label: 'Hisse', value: hisseTry, color: '#4a4db0' },
            { label: 'Kripto', value: kriptoTry, color: '#8b5cf6' },
            { label: 'Fon', value: fonTry, color: '#6366f1' },
            { label: 'Alacak', value: alacakTry, color: '#059669' },
          ].filter(r => r.value > 0)
          const total = assetSlices.reduce((s, r) => s + r.value, 0)
          return (
            <div className="mx-4 mt-4 glass p-4">
              <div className="text-[11px] font-bold uppercase tracking-wide mb-3" style={{ color: 'var(--primary)' }}>Varlık Dağılımı</div>
              <div className="flex items-center gap-4">
                <div style={{ width: 110, height: 110, flexShrink: 0 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={assetSlices} dataKey="value" cx="50%" cy="50%" innerRadius={30} outerRadius={50} paddingAngle={2} startAngle={90} endAngle={-270}>
                        {assetSlices.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-col gap-2 flex-1">
                  {assetSlices.map(r => {
                    const pct = total > 0 ? Math.round((r.value / total) * 100) : 0
                    return (
                      <div key={r.label}>
                        <div className="flex items-center justify-between mb-0.5">
                          <div className="flex items-center gap-1.5">
                            <div className="w-2 h-2 rounded-full" style={{ background: r.color }} />
                            <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{r.label}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="mono text-[11px] font-bold" style={{ color: r.color }}>{fmt(r.value)}</span>
                            <span className="text-[9px] px-1 py-0.5 rounded-full" style={{ background: 'var(--glass-fill-soft)', color: 'var(--muted)' }}>%{pct}</span>
                          </div>
                        </div>
                        <div className="rounded-full overflow-hidden" style={{ height: 3, background: 'var(--glass-fill-soft)' }}>
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: r.color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })()}

        {/* ===== YÜKÜMLÜLÜK ===== */}
        <div className="mx-4 mt-3 glass p-4">
          <div className="text-[11px] font-bold uppercase tracking-wide mb-3" style={{ color: '#e5484d' }}>Yükümlülük</div>
          <div className="flex flex-col gap-3">
            {[
              { label: 'Kalan kredi borcu', value: totalDebtTry, color: '#e5484d' },
              { label: 'Aylık düzenli gider (taksit dahil)', value: monthlyObligation(currentMonth.year, currentMonth.month), color: '#d97706' },
              ...(oneTimeForMonth(currentMonth.year, currentMonth.month) > 0
                ? [{ label: 'Bu ay tek seferlik', value: oneTimeForMonth(currentMonth.year, currentMonth.month), color: '#94a3b8' }]
                : []),
            ].map(r => (
              <div key={r.label}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full" style={{ background: r.color }} />
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{r.label}</span>
                  </div>
                  <span className="mono text-[11px] font-bold" style={{ color: r.color }}>{fmt(r.value)}</span>
                </div>
              </div>
            ))}
            <div className="pt-2 mt-1" style={{ borderTop: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text)' }}>Ne kadar dayanır</span>
                <span className="mono text-[11px] font-extrabold" style={{ color: sim.months !== null && sim.months <= 12 ? '#e5484d' : 'var(--primary)' }}>
                  {sim.months === null ? 'tükenmiyor' : `${durationLabel(sim.months)} · ${monthLabel(sim.endMonth!)}`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ===== CHART ===== */}
        <div className="mx-4 mt-4 glass p-4">
          <div className="text-xs font-bold mb-2" style={{ color: 'var(--text)' }}>Aylık Gider Trendi</div>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={chartData} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#8790a5' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 9, fill: '#8790a5' }} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : String(v)} />
              <Tooltip formatter={(v: number) => [fmt(v), 'Tutar']} contentStyle={{ borderRadius: 12, border: '1px solid var(--border)', fontSize: 12 }} />
              <Bar dataKey="tutar" fill="url(#navyGrad)" radius={[4, 4, 0, 0]} />
              <defs><linearGradient id="navyGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2b2d6e" /><stop offset="100%" stopColor="#4a4db0" /></linearGradient></defs>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* ===== 12 AYLIK PROJEKSİYON (açılır) ===== */}
        <div className="mx-4 mt-4 glass overflow-hidden">
          <button onClick={() => setProjOpen(o => !o)}
            className="w-full flex items-center justify-between p-4 text-left"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
            <div>
              <div className="text-xs font-bold" style={{ color: 'var(--text)' }}>12 Aylık Projeksiyon</div>
              <div className="text-[11px] font-semibold mt-0.5" style={{ color: depletionMonth ? '#e5484d' : '#30a46c' }}>
                {depletionMonth ? `${monthLabel(depletionMonth)}: nakit biter` : '12 ay boyunca nakit yeterli'}
                <span className="font-normal" style={{ color: 'var(--muted)' }}>
                  {' · '}{projection.length ? projAmt(projection[projection.length - 1].cumulative) : ''} kalır
                </span>
              </div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2.5"
              strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: projOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', flexShrink: 0 }}>
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {projOpen && (
            <div className="px-4 pb-4">
              <div className="text-[10px] mb-3" style={{ color: 'var(--muted)' }}>
                Nakitten başlar (hisse ve fonlar hariç). Mevduat her ay faiz işler; bakiye
                azaldıkça faiz de azalır. Gider: taksit + düzenli gider + o aya düşen tek
                seferlikler — bu ay zaten ödenenler düşülür. Gelir: düzenli gelirler + vade
                tarihi o aya düşen alacaklar; beklenen yeni iş geliri dahil değildir.
                <br />Yeni iş alırsan ne olacağını görmek için aşağıdaki simülasyona bak.
              </div>

              {/* Dar ekranda Gelir/Gider sütunları gizlenir, ayın altında kısa
                  satır olarak görünür — Net ve Kalan'a nefes alacak yer kalır */}
              <div className="flex items-center gap-2 pb-1.5 mb-1 text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                <div className="shrink-0 w-16 sm:w-12">Ay</div>
                <div className="flex-1 text-right hidden sm:block">Gelir</div>
                <div className="flex-1 text-right hidden sm:block">Faiz</div>
                <div className="flex-1 text-right hidden sm:block">Gider</div>
                <div className="flex-1 text-right">Net</div>
                <div className="flex-1 text-right">Kalan</div>
              </div>

              <div className="flex flex-col">
                {projection.map((r, i) => {
                  const negative = r.cumulative < 0
                  const tight = !negative && r.cumulative < 80000 // kendi belirlediğin min tampon
                  return (
                    <div key={`${r.m.year}-${r.m.month}`} className="flex items-center gap-2 py-1.5"
                      style={{ borderBottom: i < projection.length - 1 ? '1px solid var(--border)' : 'none' }}>
                      <div className="shrink-0 w-16 sm:w-12">
                        <div className="text-[11px] font-medium">
                          {MONTH_NAMES[r.m.month - 1].substring(0, 3)} {String(r.m.year).slice(2)}
                        </div>
                        <div className="mono text-[9px] leading-tight sm:hidden" style={{ color: 'var(--muted)' }}>
                          <span style={{ color: '#30a46c' }}>{projShort(r.income + r.faiz)}</span>
                          {' / '}{projShort(r.out)}
                        </div>
                      </div>
                      <div className="flex-1 text-right mono text-[11px] hidden sm:block" style={{ color: '#30a46c' }}>
                        {projAmt(r.income)}
                      </div>
                      <div className="flex-1 text-right mono text-[11px] hidden sm:block" style={{ color: '#30a46c' }}>
                        +{projAmt(r.faiz)}
                      </div>
                      <div className="flex-1 text-right mono text-[11px] hidden sm:block" style={{ color: 'var(--muted)' }}>
                        {projAmt(r.out)}
                      </div>
                      <div className="flex-1 text-right mono text-[11px] font-semibold"
                        style={{ color: r.net >= 0 ? '#30a46c' : '#e5484d' }}>
                        {r.net >= 0 ? '+' : ''}{projAmt(r.net)}
                      </div>
                      <div className="flex-1 text-right mono text-[11px] font-bold"
                        style={{ color: negative ? '#e5484d' : tight ? '#e5a000' : 'var(--text)' }}>
                        {projAmt(r.cumulative)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ===== MEVDUAT SİMÜLASYONU (açılır) ===== */}
        <div className="mx-4 mt-3 glass overflow-hidden">
          <button onClick={() => setSimOpen(o => !o)}
            className="w-full flex items-center justify-between p-4 text-left"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
            <div>
              <div className="text-xs font-bold" style={{ color: 'var(--text)' }}>Mevduat Simülasyonu</div>
              <div className="text-[11px] font-semibold mt-0.5" style={{ color: sim.months === null ? '#30a46c' : '#e5a000' }}>
                {sim.months === null
                  ? 'Para tükenmiyor'
                  : `${durationLabel(sim.months)} dayanır · ${monthLabel(sim.endMonth!)}`}
                <span className="font-normal" style={{ color: 'var(--muted)' }}>
                  {num(simExtra) > 0 ? ` · ayda ${projAmt(num(simExtra))} iş geliriyle` : ' · yeni iş almazsan'}
                </span>
              </div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2.5"
              strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: simOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', flexShrink: 0 }}>
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {simOpen && (
            <div className="px-4 pb-4">
              <div className="text-[10px] mb-3" style={{ color: 'var(--muted)' }}>
                "Ne kadar dayanırım?" sorusunun cevabı. 12 aylık projeksiyon sabit bir ufka
                bakar; bu tablo parayı tükenene kadar takip eder ve beklediğin aylık iş
                gelirini de hesaba katar. Mevduat ({projAmt(depositTry)}) faiz işler; vadesiz
                hesaplar ({projAmt(Math.max(0, cashTry - depositTry))}) ve yatırımlar önce
                harcanır, mevduat en son kırılır.
              </div>

              {/* Hisse ve fonlar da gerektiğinde nakde çevrilebilir */}
              <label className="flex items-center gap-2 mb-3 cursor-pointer">
                <input type="checkbox" checked={simWithInvest} onChange={e => setSimWithInvest(e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: 'var(--primary)' }} />
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text)' }}>
                  Yatırımları da dahil et
                </span>
                <span className="mono text-[11px]" style={{ color: 'var(--muted)' }}>
                  +{projAmt(investTry)} hisse &amp; fon
                </span>
              </label>

              <div className="text-[10px] mb-3 mono" style={{ color: 'var(--muted)' }}>
                Başlangıç: {projAmt(cashTry + (simWithInvest ? investTry : 0))}
              </div>

              <div className="flex flex-wrap gap-2 mb-3">
                {[
                  { label: 'Net yıllık faiz %', value: simRate === '' ? defaultNetRate.toFixed(1) : simRate, set: setSimRate,
                    hint: `brüt %${grossDepositRate.toFixed(1)} · stopaj %${simStopaj}` },
                  { label: 'Stopaj %', value: simStopaj, set: setSimStopaj, hint: 'banka rakamlarından doğrulandı' },
                  { label: 'Ortalama aylık iş geliri ₺', value: simExtra, set: setSimExtra, hint: 'yeni işlerden beklenen net kâr' },
                  { label: 'Yıllık gider artışı %', value: simInflation, set: setSimInflation, hint: 'enflasyon etkisi' },
                ].map(f => (
                  <div key={f.label} style={{ flex: '1 1 45%', minWidth: 130 }}>
                    <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--muted)' }}>{f.label}</label>
                    <input value={f.value} onChange={e => f.set(e.target.value)} inputMode="decimal"
                      className="w-full mono text-[13px] font-semibold px-2 py-1.5 rounded-lg"
                      style={{ background: 'var(--bg4)', border: '1px solid var(--border)', color: 'var(--text)' }} />
                    <div className="text-[9px] mt-0.5" style={{ color: 'var(--muted)' }}>{f.hint}</div>
                  </div>
                ))}
              </div>

              {/* Aylık iş geliri arttıkça ne kadar dayandığı — asıl soru bu */}
              <div className="rounded-xl p-3 mb-3" style={{ background: 'var(--bg4)' }}>
                <div className="text-[10px] uppercase tracking-wide font-semibold mb-2" style={{ color: 'var(--muted)' }}>
                  Ayda ne kadar iş alırsam, ne kadar dayanırım
                </div>
                {[0, 50000, 100000, 150000, 200000].map(k => {
                  const r = runSim(netRate, k)
                  const secili = Math.abs(num(simExtra) - k) < 1
                  return (
                    <div key={k} className="flex items-center justify-between py-1"
                      style={{ borderBottom: '1px solid var(--border)' }}>
                      <span className="mono text-[11px]" style={{ color: secili ? 'var(--text)' : 'var(--muted)', fontWeight: secili ? 700 : 400 }}>
                        {k === 0 ? 'hiç iş yok' : projAmt(k) + '/ay'}
                      </span>
                      <span className="text-[12px] font-semibold"
                        style={{ color: r.months === null ? '#30a46c' : r.months >= 24 ? 'var(--text)' : '#e5a000' }}>
                        {durationLabel(r.months)}
                      </span>
                    </div>
                  )
                })}
                <div className="flex items-center justify-between pt-1.5 mt-1">
                  <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Toplam faiz getirisi</span>
                  <span className="mono text-[12px] font-bold" style={{ color: '#30a46c' }}>
                    {projAmt(sim.interestTotal)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pb-1.5 mb-1 text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                <div className="shrink-0 w-16">Yıl sonu</div>
                <div className="flex-1 text-right">Faiz geliri</div>
                <div className="flex-1 text-right">Bakiye</div>
              </div>
              <div className="flex flex-col">
                {sim.marks.slice(0, 10).map((mk, i, arr) => (
                  <div key={`${mk.m.year}-${mk.m.month}`} className="flex items-center gap-2 py-1.5"
                    style={{ borderBottom: i < arr.length - 1 ? '1px solid var(--border)' : 'none' }}>
                    <div className="shrink-0 w-16 text-[11px] font-medium">
                      {MONTH_NAMES[mk.m.month - 1].substring(0, 3)} {String(mk.m.year).slice(2)}
                    </div>
                    <div className="flex-1 text-right mono text-[11px]" style={{ color: '#30a46c' }}>
                      +{projAmt(mk.interestYear)}
                    </div>
                    <div className="flex-1 text-right mono text-[11px] font-bold"
                      style={{ color: mk.balance <= 0 ? '#e5484d' : 'var(--text)' }}>
                      {mk.balance <= 0 ? 'bitti' : projAmt(mk.balance)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="text-[9px] mt-2" style={{ color: 'var(--muted)' }}>
                Faiz her ay bakiyeye eklenir (bileşik). Kredi taksitleri bitiş tarihlerinde,
                düzenli giderler bitiş tarihi varsa o tarihte düşer. Yatırımlar ve alacaklar
                başlangıç tutarına dahil değildir — yalnızca nakit ve mevduat.
              </div>
            </div>
          )}
        </div>

        {/* ===== MONTH SELECTOR ===== */}
        <div className="mx-4 mt-4 mb-3">
          <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
            {monthPills.map(m => {
              const active = sameMonth(m, selectedMonth)
              const isCurr = sameMonth(m, currentMonth)
              return (
                <button key={`${m.year}-${m.month}`} onClick={() => setSelectedMonth(m)}
                  className="flex-shrink-0 px-4 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap"
                  style={{
                    background: active ? 'linear-gradient(135deg, #2b2d6e, #3d3f8f)' : 'transparent',
                    color: active ? '#fff' : 'var(--text2)',
                    border: active ? '1.5px solid transparent' : '1.5px solid var(--border2)',
                    boxShadow: active ? '0 2px 6px rgba(43,45,110,0.2)' : 'none',
                    transition: 'all 0.2s',
                  }}>
                  {MONTH_NAMES[m.month - 1].substring(0, 3)} {m.year !== currentMonth.year ? m.year : ''}{isCurr ? ' •' : ''}
                </button>
              )
            })}
          </div>
        </div>

        {/* ===== MONTH SUMMARY — nested card style ===== */}
        <div className="mx-4 mb-4" style={{
          background: 'var(--glass-fill-soft)',
          borderRadius: 20,
          padding: '16px 14px',
          border: '1.5px solid var(--border)',
          opacity: monthLoading ? 0.5 : 1,
          transition: 'opacity 0.2s',
        }}>
          {/* Header */}
          <div className="flex items-center justify-between mb-3 px-1">
            <span className="text-xs font-bold" style={{ color: 'var(--text)' }}>{isPast ? monthLabel(selectedMonth) : isFuture ? monthLabel(selectedMonth) : 'Bu Ay'}</span>
            <span className="text-[10px] font-medium" style={{ color: 'var(--muted)' }}>{paidPayments.length}/{payments.length} ödeme</span>
          </div>

          {/* Inner nested cards — Toplam / Ödenen */}
          <div className="flex gap-2.5 mb-2.5">
            <div className="flex-1" style={{ background: 'var(--glass-fill-soft)', borderRadius: 14, padding: '14px 16px', boxShadow: 'var(--shadow-xs)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>Toplam</div>
              <div className="mono text-lg font-extrabold mt-1" style={{ color: 'var(--text)', letterSpacing: '-0.03em' }}>{fmt(totalObligation)}</div>
            </div>
            <div className="flex-1" style={{ background: 'var(--glass-fill-soft)', borderRadius: 14, padding: '14px 16px', boxShadow: 'var(--shadow-xs)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: '#30a46c' }}>Ödenen</div>
              <div className="mono text-lg font-extrabold mt-1 amt-green" style={{ letterSpacing: '-0.03em' }}>{fmt(paidTotal)}</div>
            </div>
          </div>

          {/* Giren para ve ayın net durumu */}
          <div className="flex gap-2.5 mb-2.5">
            <div className="flex-1" style={{ background: 'var(--glass-fill-soft)', borderRadius: 14, padding: '14px 16px', boxShadow: 'var(--shadow-xs)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: '#30a46c' }}>Giren</div>
              <div className="mono text-lg font-extrabold mt-1 amt-green" style={{ letterSpacing: '-0.03em' }}>{fmt(ayGelir)}</div>
              {ayTahsilat > 0 && (
                <div className="text-[9px] mt-0.5" style={{ color: 'var(--muted)' }}>
                  {fmt(ayTahsilat)} tahsil edildi
                </div>
              )}
            </div>
            <div className="flex-1" style={{ background: 'var(--glass-fill-soft)', borderRadius: 14, padding: '14px 16px', boxShadow: 'var(--shadow-xs)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: ayNet >= 0 ? '#30a46c' : '#e5484d' }}>Ay Net</div>
              <div className="mono text-lg font-extrabold mt-1" style={{ color: ayNet >= 0 ? '#30a46c' : '#e5484d', letterSpacing: '-0.03em' }}>
                {ayNet >= 0 ? '+' : ''}{fmt(ayNet)}
              </div>
              <div className="text-[9px] mt-0.5" style={{ color: 'var(--muted)' }}>
                {ayNet >= 0 ? 'kasa artıda' : 'kasadan çıkıyor'}
              </div>
            </div>
          </div>

          {/* Bottom row — Kalan + progress */}
          <div style={{ background: 'var(--glass-fill-soft)', borderRadius: 14, padding: '12px 16px', boxShadow: 'var(--shadow-xs)' }}>
            <div className="flex items-center justify-between mb-2">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: '#e5484d' }}>Kalan</div>
                <div className="mono text-sm font-extrabold amt-red" style={{ letterSpacing: '-0.03em' }}>{fmt(remainingTotal)}</div>
              </div>
              <div className="text-right">
                <div className="mono text-xl font-extrabold" style={{ color: 'var(--primary)', letterSpacing: '-0.03em' }}>%{paidPct}</div>
                <div className="text-[9px]" style={{ color: 'var(--muted)' }}>tamamlandı</div>
              </div>
            </div>
            <div className="progress-wrap">
              <div className="progress-bar" style={{ width: `${paidPct}%`, background: 'linear-gradient(90deg, #2b2d6e, #4a4db0)' }} />
            </div>
          </div>
        </div>

        {/* ===== KONTROL NOKTALARI (3 aylık nakit hedefleri) ===== */}
        {isCurrent && checkpoints.length > 0 && (() => {
          const likit = cashTry + (allInvestTry > 0 ? allInvestTry : investTotalTry)
          const bugunStr = new Date().toISOString().slice(0, 10)
          const siradaki = checkpoints.find(c => c.check_date >= bugunStr)
          const gunKaldi = siradaki ? Math.ceil((new Date(siradaki.check_date).getTime() - Date.now()) / 86400000) : 0
          const ayLabel = (d: string) => new Date(d).toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' })
          const kaydet = async (id: number) => {
            await supabase.from('checkpoints').update({ actual_amount: Math.round(likit), actual_date: bugunStr }).eq('id', id)
            setCheckpoints(cs => cs.map(c => c.id === id ? { ...c, actual_amount: Math.round(likit), actual_date: bugunStr } : c))
          }
          const durum = (deger: number, hedef: number) => deger >= hedef ? { renk: '#30a46c', yazi: 'Hedefin üstünde' } : { renk: '#dc2626', yazi: 'Hedefin altında' }
          return (
            <div className="mx-4 mb-3 mt-1">
              <div className="flex items-center gap-2 mb-2.5 px-1">
                <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #6366f1, #30a46c)' }} />
                <span className="text-xs font-bold px-2" style={{ color: '#6366f1', whiteSpace: 'nowrap' }}>Kontrol Noktaları</span>
                <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #30a46c, #6366f1)' }} />
              </div>
              <div className="card p-4" style={{ cursor: 'pointer' }} onClick={() => setCpOpen(o => !o)}>
                {siradaki ? (() => {
                  const d = durum(likit, siradaki.target_amount)
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <div className="text-[12px] font-semibold">Sıradaki: {ayLabel(siradaki.check_date)}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{gunKaldi} gün kaldı</div>
                      </div>
                      <div className="flex items-end justify-between mt-2">
                        <div>
                          <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Şu an likit (nakit + fon + hisse)</div>
                          <div className="mono text-lg font-extrabold">{fmt(likit)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Hedef (en az)</div>
                          <div className="mono text-sm font-bold">{fmt(siradaki.target_amount)}</div>
                        </div>
                      </div>
                      <div className="text-[11px] font-semibold mt-1.5" style={{ color: d.renk }}>
                        {d.yazi} · {likit >= siradaki.target_amount ? '+' : '−'}{fmt(Math.abs(likit - siradaki.target_amount))}
                      </div>
                      {siradaki.note && <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>{siradaki.note}</div>}
                    </>
                  )
                })() : <div className="text-[12px]">Tüm kontrol noktaları geçti.</div>}
                <div className="text-[10px] mt-2" style={{ color: 'var(--text-secondary)' }}>{cpOpen ? 'Gizle ↑' : 'Tüm takvim ↓'}</div>
                {cpOpen && (
                  <div className="mt-2" onClick={e => e.stopPropagation()}>
                    {checkpoints.map(c => {
                      const gecti = c.check_date < bugunStr
                      const d = c.actual_amount != null ? durum(c.actual_amount, c.target_amount) : null
                      return (
                        <div key={c.id} className="flex items-center justify-between py-2" style={{ borderTop: '1px solid var(--border)' }}>
                          <div>
                            <div className="text-[12px] font-semibold">{ayLabel(c.check_date)}</div>
                            {c.note && <div className="text-[10px]" style={{ color: 'var(--text-secondary)', maxWidth: 190 }}>{c.note}</div>}
                          </div>
                          <div className="text-right">
                            <div className="mono text-[12px]">hedef {fmt(c.target_amount)}</div>
                            {c.actual_amount != null ? (
                              <div className="mono text-[11px] font-bold" style={{ color: d!.renk }}>gerçek {fmt(c.actual_amount)}</div>
                            ) : gecti ? (
                              <button onClick={() => kaydet(c.id)} className="tx-badge mt-0.5"
                                style={{ background: 'rgba(99,102,241,0.12)', color: '#6366f1', border: 'none', cursor: 'pointer' }}>
                                Bugünkü değeri kaydet
                              </button>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* ===== BEKLEYEN ALACAKLAR (vadesi geçmiş / yaklaşan) ===== */}
        {isCurrent && alacakAlerts.length > 0 && (
          <div className="mx-4 mb-3 mt-1">
            <div className="flex items-center gap-2 mb-2.5 px-1">
              <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #30a46c, #6366f1)' }} />
              <span className="text-xs font-bold px-2" style={{ color: '#30a46c', whiteSpace: 'nowrap' }}>Bekleyen Alacaklar</span>
              <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #6366f1, #30a46c)' }} />
            </div>
            <div className="tx-list">
              {alacakAlerts.map(a => (
                <div key={a.id} className="tx-item"
                  style={{ borderLeft: `3px solid ${a.gecikti ? '#dc2626' : '#30a46c'}` }}>
                  <div className="tx-icon">
                    {getCatIcon('alacak', { color: a.gecikti ? '#dc2626' : '#30a46c', size: 20 })}
                  </div>
                  <div className="tx-info">
                    <div className="tx-name">{a.person_name}</div>
                    <div className="tx-detail" style={{ color: a.gecikti ? '#dc2626' : '#30a46c' }}>
                      {a.gecikti ? `${a.gunFarki} gün gecikti` : daysUntilLabel(a.gunFarki)}
                      {a.description ? ` · ${a.description}` : ''}
                    </div>
                  </div>
                  <div className="tx-amount">
                    <div className="tx-value" style={{ color: a.gecikti ? '#dc2626' : '#30a46c' }}>
                      {fmt(a.amount, a.currency)}
                    </div>
                    <div className="flex gap-1 justify-end mt-0.5">
                      <button onClick={() => setErteleModal(a)}
                        className="tx-badge" style={{ background: 'rgba(229,160,0,0.12)', color: '#e5a000', border: 'none', cursor: 'pointer' }}>
                        Ertele
                      </button>
                      <a href="/debts" className="tx-badge"
                        style={{ background: 'rgba(48,164,108,0.12)', color: '#30a46c', textDecoration: 'none' }}>
                        Tahsil
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mx-1 mt-3" style={{ height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)' }} />
          </div>
        )}

        {/* ===== FİRMALARA ÖDENECEKLER (tek seferlik, vadesi bu aydan sonra) ===== */}
        {isCurrent && odenecekler.length > 0 && (
          <div className="mx-4 mb-3 mt-1">
            <div className="flex items-center gap-2 mb-2.5 px-1">
              <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #dc2626, #6366f1)' }} />
              <span className="text-xs font-bold px-2" style={{ color: '#dc2626', whiteSpace: 'nowrap' }}>
                Firmalara Ödenecek · {fmt(odenecekTry)}
              </span>
              <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #6366f1, #dc2626)' }} />
            </div>
            <div className="tx-list">
              {odenecekler.map(o => {
                const gecti = o.fark < 0
                const renk = gecti ? '#dc2626' : o.fark <= 7 ? '#e5a000' : 'var(--text-secondary)'
                return (
                  <div key={o.id} className="tx-item" style={{ borderLeft: `3px solid ${gecti ? '#dc2626' : o.fark <= 7 ? '#e5a000' : '#94a3b8'}` }}>
                    <div className="tx-icon">{getCatIcon('tamir_tadilat', { color: renk, size: 20 })}</div>
                    <div className="tx-info">
                      <div className="tx-name">{o.name.replace(/^İnfosec — /, '')}</div>
                      <div className="tx-detail" style={{ color: renk }}>
                        {new Date(o.date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}
                        {' · '}{gecti ? `${-o.fark} gün gecikti` : o.fark === 0 ? 'bugün' : `${o.fark} gün kaldı`}
                        {o.odenen > 0 ? ` · ${fmt(o.odenen, o.currency)} ödendi` : ''}
                      </div>
                    </div>
                    <div className="tx-amount">
                      <div className="tx-value" style={{ color: '#dc2626' }}>{fmt(o.kalan, o.currency)}</div>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="mx-1 mt-3" style={{ height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)' }} />
          </div>
        )}

        {/* ===== PAYMENT LIST ===== */}
        <div style={{ opacity: monthLoading ? 0.5 : 1 }}>
          {/* Past Unpaid Payments (only shown for current month) */}
          {isCurrent && pastUnpaid.length > 0 && (
            <>
              <div className="mx-4 mb-3 mt-1">
                <div className="flex items-center gap-2 mb-2.5 px-1">
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #dc2626, #f59e0b)' }} />
                  <span className="text-xs font-bold px-2" style={{ color: '#dc2626', whiteSpace: 'nowrap' }}>Gecmis Odenmemis</span>
                  <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, #f59e0b, #dc2626)' }} />
                </div>
                <div className="tx-list">
                  {(() => {
                    const grouped: Record<string, PastUnpaidItem[]> = {}
                    pastUnpaid.forEach(item => {
                      if (!grouped[item.monthLabel]) grouped[item.monthLabel] = []
                      grouped[item.monthLabel].push(item)
                    })
                    return Object.entries(grouped).map(([label, items]) => (
                      <div key={label} className="mb-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide px-2 py-1 mb-1" style={{ color: '#e5a000' }}>
                          {label}
                        </div>
                        {items.map(p => (
                          <div key={p.id} className="tx-item" style={{ opacity: 0.85, borderLeft: '3px solid #dc2626' }}>
                            <div className="tx-icon">
                              {getCatIcon(p.type, { color: '#dc2626', size: 20 })}
                            </div>
                            <div className="tx-info">
                              <div className="tx-name">{p.name}</div>
                              <div className="tx-detail" style={{ color: '#dc2626' }}>
                                Odenmedi · {p.monthLabel}
                              </div>
                            </div>
                            <div className="tx-amount">
                              <div className="tx-value" style={{ color: '#dc2626' }}>{fmt(p.amount, p.currency)}</div>
                              <button onClick={() => { setPayModal(p); setPayAmount(String(Math.max(0, p.amount - p.paidAmount))); setPayAccountId(defaultAccountId()); setPayMethod('hesap'); setPayCardId(creditCards[0]?.id || null) }}
                                className="tx-badge" style={{ background: 'rgba(229,160,0,0.12)', color: '#e5a000', border: 'none', cursor: 'pointer' }}>
                                Öde
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))
                  })()}
                </div>
              </div>
              <div className="mx-4 mb-3" style={{ height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)' }} />
            </>
          )}

          {unpaidPayments.length > 0 && (
            <>
              <div className="flex items-center justify-between mx-5 mb-3">
                <span className="text-xs font-bold">{isFuture ? 'Planlanan' : isPast ? 'Ödenmemiş' : 'Bekleyen Ödemeler'}</span>
                {overduePayments.length > 0 && <span className="badge badge-amber">{overduePayments.length} geçmiş</span>}
              </div>
              <div className="tx-list mx-4 mb-4">{unpaidPayments.map(renderPaymentItem)}</div>
            </>
          )}
          {unpaidPayments.length === 0 && (
            <div className="mx-4 mb-4 glass p-6 text-center">
              <IconCheck color="#30a46c" size={28} strokeWidth={2.5} />
              <div className="text-sm font-semibold mt-2" style={{ color: '#30a46c' }}>Tüm ödemeler tamamlandı</div>
            </div>
          )}
          {paidPayments.length > 0 && (
            <>
              <div className="flex items-center justify-between mx-5 mb-3">
                <span className="text-xs font-bold" style={{ color: '#30a46c' }}>Tamamlanan</span>
                <span className="text-[10px] font-medium" style={{ color: '#30a46c' }}>{paidPayments.length} ödeme</span>
              </div>
              <div className="tx-list mx-4 mb-4">{paidPayments.map(renderPaymentItem)}</div>
            </>
          )}

          {/* ===== BU AYIN GELİRLERİ ===== */}
          {(() => {
            // Seçili ayda GERÇEKLEŞEN tahsilatlar. Beklenen gelirden ayrı tutulur:
            // bu para hesaba girdi, projeksiyona gelir olarak eklenmez.
            const gelenler = tahsilatlar.filter(t => {
              if (!t.transaction_date) return false
              const d = new Date(t.transaction_date)
              return d.getFullYear() === selectedMonth.year && d.getMonth() + 1 === selectedMonth.month
            })
            const totalGelen = gelenler.reduce((s, t) => s + toTry(t.amount || 0, t.currency || 'TRY'), 0)
            // Bu ay zaten tahsil edilmiş bir alacağı tekrar "beklenen" diye gösterme
            const bekleyen = ayBeklenen
            if (bekleyen.length === 0 && gelenler.length === 0) return null
            const totalIncome = ayGelir
            const monthOut = totalObligation
            const net = ayNet
            const kindLabel = { duzenli: 'Düzenli', mevduat: 'Mevduat faizi', alacak: 'Alacak' }
            return (
              <>
                {/* Gider/gelir ayrımı */}
                <div className="mx-4 mb-3 mt-1" style={{ height: 1, background: 'linear-gradient(90deg, transparent, var(--border), transparent)' }} />
                <div className="flex items-center justify-between mx-5 mb-3">
                  <span className="text-xs font-bold" style={{ color: '#30a46c' }}>Gelirler</span>
                  <span className="mono text-[11px] font-bold" style={{ color: '#30a46c' }}>+{fmt(totalIncome)}</span>
                </div>
                {/* Gerçekleşen tahsilatlar — hesaba fiilen giren para */}
                {gelenler.length > 0 && (
                  <>
                    <div className="flex items-center justify-between mx-5 mb-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                        Tahsil edildi
                      </span>
                      <span className="mono text-[10px] font-bold" style={{ color: '#30a46c' }}>+{fmt(totalGelen)}</span>
                    </div>
                    <div className="tx-list mx-4 mb-3">
                      {gelenler.map(t => (
                        <div key={`th_${t.id}`} className="tx-item">
                          <div className="tx-icon" style={{ background: 'rgba(48,164,108,0.08)' }}>
                            <IconCheck color="#30a46c" size={18} strokeWidth={2.5} />
                          </div>
                          <div className="tx-info">
                            <div className="tx-name">
                              {t.debt_records?.person_name || 'Tahsilat'}
                              {t.debt_records?.description ? ` · ${t.debt_records.description}` : ''}
                            </div>
                            <div className="tx-detail" style={{ color: '#30a46c' }}>
                              Tahsil edildi · {new Date(t.transaction_date).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })}
                              {t.notes ? ` · ${t.notes}` : ''}
                            </div>
                          </div>
                          <div className="tx-amount">
                            <div className="tx-value" style={{ color: '#30a46c' }}>+{fmt(t.amount, t.currency || 'TRY')}</div>
                            {(t.currency || 'TRY') !== 'TRY' && (
                              <div className="mono text-[10px]" style={{ color: 'var(--muted)' }}>{fmt(toTry(t.amount, t.currency))}</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {bekleyen.length > 0 && (
                  <div className="flex items-center justify-between mx-5 mb-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                      Beklenen
                    </span>
                  </div>
                )}
                <div className="tx-list mx-4 mb-3">
                  {bekleyen.map(inc => (
                    <div key={inc.id} className="tx-item">
                      <div className="tx-icon" style={{ background: 'rgba(48,164,108,0.08)' }}>
                        <IconTrendUp color="#30a46c" size={18} strokeWidth={2.2} />
                      </div>
                      <div className="tx-info">
                        <div className="tx-name">{inc.name}</div>
                        <div className="tx-detail" style={{ color: 'var(--muted)' }}>
                          {kindLabel[inc.kind]}{inc.day ? ` · ${inc.day} ${selMonthShort}` : ''}
                        </div>
                      </div>
                      <div className="tx-amount">
                        <div className="tx-value" style={{ color: '#30a46c' }}>+{fmt(inc.amount, inc.currency)}</div>
                        {inc.currency !== 'TRY' && (
                          <div className="mono text-[10px]" style={{ color: 'var(--muted)' }}>{fmt(toTry(inc.amount, inc.currency))}</div>
                        )}
                        {inc.debtId && (
                          <button onClick={() => handleTahsilEt(inc)} disabled={tahsilEden === inc.id}
                            className="tx-badge mt-0.5"
                            style={{ background: 'rgba(48,164,108,0.12)', color: '#30a46c', border: 'none', cursor: 'pointer' }}>
                            {tahsilEden === inc.id ? '...' : 'Tahsil edildi'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Ayın net durumu */}
                <div className="mx-4 mb-4 px-4 py-3 rounded-2xl flex items-center justify-between"
                  style={{ background: net >= 0 ? 'rgba(48,164,108,0.06)' : 'rgba(229,72,77,0.05)' }}>
                  <div>
                    <div className="text-[11px] font-bold">{monthLabel(selectedMonth)} Net</div>
                    <div className="text-[10px] mt-0.5" style={{ color: 'var(--muted)' }}>
                      {fmt(totalIncome)} gelir − {fmt(monthOut)} gider
                    </div>
                  </div>
                  <div className="mono text-base font-extrabold" style={{ color: net >= 0 ? '#30a46c' : '#e5484d' }}>
                    {net >= 0 ? '+' : ''}{fmt(net)}
                  </div>
                </div>
              </>
            )
          })()}
        </div>

        {/* ===== ALACAK ERTELEME MODALI ===== */}
        {erteleModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(30,31,84,0.5)' }}
            onClick={e => { if (e.target === e.currentTarget) { setErteleModal(null); setErteleDate('') } }}>
            <div className="glass p-6 w-full max-w-sm scale-in">
              <div className="text-base font-bold mb-1">Alacağı Ertele</div>
              <div className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>{erteleModal.person_name}</span>
                <span className="mono ml-2 font-bold">{fmt(erteleModal.amount, erteleModal.currency)}</span>
                <div className="text-[11px] mt-1">
                  Mevcut vade: {new Date(erteleModal.due_date).toLocaleDateString('tr-TR')}
                </div>
              </div>
              <label className="text-[11px] uppercase tracking-wide mb-1.5 block font-medium" style={{ color: 'var(--muted)' }}>
                Yeni vade
              </label>
              <input type="date" value={erteleDate} onChange={e => setErteleDate(e.target.value)} className="input mb-2" />
              <div className="text-[10px] mb-4" style={{ color: 'var(--muted)' }}>
                Eski vade nota yazılır, böylece kaç kez ertelendiği kayıtta kalır.
              </div>
              <div className="flex gap-3">
                <button onClick={() => { setErteleModal(null); setErteleDate('') }} className="btn-outline flex-1 py-3 text-sm">İptal</button>
                <button onClick={handleErtele} disabled={erteleSaving || !erteleDate} className="btn-primary flex-1 py-3 text-sm">
                  {erteleSaving ? 'Kaydediliyor...' : 'Ertele'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===== PAY MODAL ===== */}
        {payModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(30,31,84,0.5)' }}
            onClick={e => { if (e.target === e.currentTarget) { setPayModal(null); setPayAmount(''); setPayAccountId(null); setPayMethod('hesap'); setPayCardId(null) } }}>
            <div className="glass p-6 w-full max-w-sm scale-in">
              <div className="text-base font-bold mb-1">{payModal.overdue ? 'Geçmiş Ödemeyi Onayla' : 'Ödeme Yap'}</div>
              <div className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>{payModal.name}</span>
                <span className="mono ml-2 font-bold">{fmt(payModal.amount, payModal.currency)}</span>
                {payModal.paidAmount > 0 && (
                  <span className="mono ml-2 text-[12px]" style={{ color: '#e5a000' }}>
                    · {fmt(payModal.paidAmount, payModal.currency)} ödendi
                  </span>
                )}
              </div>

              {/* O aya ait ödeme hareketleri — muhasebe defteri gibi */}
              {payModal.payRecords.length > 0 && (
                <div className="mb-4 rounded-xl p-3" style={{ background: 'var(--bg4)' }}>
                  <div className="text-[10px] uppercase tracking-wide font-semibold mb-2" style={{ color: 'var(--muted)' }}>
                    Bu ayki ödemeler
                  </div>
                  {payModal.payRecords.map(rec => (
                    <div key={rec.id} className="flex items-center gap-2 py-1">
                      <span className="text-[11px] flex-1" style={{ color: 'var(--muted)' }}>
                        {rec.date ? new Date(rec.date).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }) : '—'}
                        {rec.notes && <span className="ml-1.5">{methodLabel(rec.notes)}</span>}
                      </span>
                      <span className="mono text-[12px] font-semibold" style={{ color: '#30a46c' }}>
                        {fmt(rec.amount, payModal.currency)}
                      </span>
                      <button onClick={() => handleDeleteRecord(rec.id)} disabled={deletingRecId === rec.id}
                        aria-label="Bu ödemeyi sil"
                        className="flex items-center justify-center" style={{ width: 20, height: 20, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0 }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                          <line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" />
                        </svg>
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1.5 mt-1" style={{ borderTop: '1px solid var(--border)' }}>
                    <span className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>Kalan</span>
                    <span className="mono text-[12px] font-bold" style={{ color: '#e5484d' }}>
                      {fmt(Math.max(0, payModal.amount - payModal.paidAmount), payModal.currency)}
                    </span>
                  </div>
                </div>
              )}

              {/* Tutar — kalandan azı girilirse kısmi ödeme olarak kaydedilir */}
              <div className="mb-4">
                <label className="text-[11px] uppercase tracking-wide mb-1.5 block font-medium" style={{ color: 'var(--muted)' }}>
                  Ödenen tutar
                </label>
                <input value={payAmount} onChange={e => setPayAmount(e.target.value)} inputMode="decimal"
                  className="input mono font-semibold" />
                <div className="text-[10px] mt-1" style={{ color: 'var(--muted)' }}>
                  Kalandan az girersen kısmi ödeme olarak kaydedilir, kalem listede kalmaya devam eder.
                </div>
              </div>

              {/* Payment method tabs */}
              <div className="flex gap-1.5 mb-4 p-1 rounded-xl" style={{ background: 'var(--glass-fill-soft)' }}>
                {([['hesap', 'Hesaptan', IconBank], ['kredi_karti', 'Kredi Kartı', IconCreditCard], ['nakit', 'Nakit', IconCash]] as const).map(([val, label, Icon]) => (
                  <button key={val} onClick={() => setPayMethod(val)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11px] font-semibold transition-all"
                    style={{
                      background: payMethod === val ? 'var(--bg2)' : 'transparent',
                      boxShadow: payMethod === val ? 'var(--shadow)' : 'none',
                      color: payMethod === val ? 'var(--primary)' : 'var(--muted)',
                    }}>
                    <Icon size={14} color={payMethod === val ? 'var(--primary)' : undefined} strokeWidth={2} />
                    {label}
                  </button>
                ))}
              </div>

              {/* Payment source selection */}
              {payMethod === 'hesap' && (
                <div className="mb-4">
                  <label className="text-[11px] uppercase tracking-wide mb-1.5 block font-medium" style={{ color: 'var(--muted)' }}>Hangi hesaptan?</label>
                  <select value={payAccountId || ''} onChange={e => setPayAccountId(Number(e.target.value))} className="input">
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} — {fmt(a.balance, a.currency)}</option>)}
                  </select>
                </div>
              )}
              {payMethod === 'kredi_karti' && (
                <div className="mb-4">
                  {creditCards.length === 0 ? (
                    // Kayıtlı kart yokken boş bir açılır menü göstermek "bozuk"
                    // hissi veriyordu — ne olduğunu ve ne yapılacağını söyle
                    <div className="p-3 rounded-xl text-[12px]" style={{ background: 'rgba(229,160,0,0.08)', color: '#e5a000' }}>
                      <div className="font-semibold mb-1">Kayıtlı kredi kartın yok</div>
                      <div style={{ color: 'var(--muted)' }}>
                        Kartla ödeme yapabilmek için önce <a href="/loans" className="font-semibold" style={{ color: '#e5a000' }}>Krediler &rsaquo; Kartlar</a>{' '}
                        bölümünden kart eklemelisin. Şimdilik <b>Nakit</b> veya <b>Hesaptan</b> seçebilirsin.
                      </div>
                    </div>
                  ) : (
                    <>
                      <label className="text-[11px] uppercase tracking-wide mb-1.5 block font-medium" style={{ color: 'var(--muted)' }}>Hangi kart?</label>
                      <select value={payCardId || ''} onChange={e => setPayCardId(Number(e.target.value))} className="input">
                        <option value="">Kart seçin...</option>
                        {creditCards.map(c => <option key={c.id} value={c.id}>{c.name} ({c.bank})</option>)}
                      </select>
                    </>
                  )}
                </div>
              )}
              {payMethod === 'nakit' && (
                <div className="mb-4 p-3 rounded-xl text-[12px]" style={{ background: 'rgba(99,102,241,0.06)', color: '#6366f1' }}>
                  Nakit ödeme olarak kaydedilecek. Hesap bakiyesinden düşülmez.
                </div>
              )}

              <div className="flex gap-3">
                <button onClick={() => { setPayModal(null); setPayAmount(''); setPayAccountId(null); setPayMethod('hesap'); setPayCardId(null) }} className="btn-outline flex-1 py-3 text-sm">İptal</button>
                <button onClick={handlePay}
                  disabled={paying || (payMethod === 'hesap' && !payAccountId) || (payMethod === 'kredi_karti' && !payCardId)}
                  className="btn-primary flex-1 py-3 text-sm">{paying ? 'Kaydediliyor...' : 'Onayla'}</button>
              </div>
            </div>
          </div>
        )}

        {/* ===== UNDO CONFIRMATION MODAL ===== */}
        {undoConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(30,31,84,0.5)' }}
            onClick={e => { if (e.target === e.currentTarget) setUndoConfirm(null) }}>
            <div className="glass p-6 w-full max-w-sm scale-in">
              <div className="text-base font-bold mb-1">Odemeyi Geri Al</div>
              <div className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>{undoConfirm.name}</span>
                <span className="mono ml-2 font-bold">{fmt(undoConfirm.amount, undoConfirm.currency)}</span>
                <div className="mt-2 text-[12px]">Bu odeme kaydini silmek istediginize emin misiniz? Odeme tekrar &quot;bekleyen&quot; durumuna donecektir.</div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setUndoConfirm(null)} className="btn-outline flex-1 py-3 text-sm">İptal</button>
                <button onClick={handleUndo} disabled={undoing}
                  className="flex-1 py-3 text-sm rounded-xl font-semibold"
                  style={{ background: 'rgba(229,72,77,0.1)', color: '#e5484d', border: '1px solid rgba(229,72,77,0.3)' }}>
                  {undoing ? 'Geri aliniyor...' : 'Geri Al'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===== BU AYIN TUTARINI DÜZENLE ===== */}
        {amountModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(30,31,84,0.5)' }}
            onClick={e => { if (e.target === e.currentTarget) setAmountModal(null) }}>
            <div className="glass p-6 w-full max-w-sm scale-in">
              <div className="text-base font-bold mb-1">{amountModal.name}</div>
              <div className="text-[12px] mb-4" style={{ color: 'var(--muted)' }}>
                {monthLabel(selectedMonth)} için tutar. Giderin normal tutarı
                <span className="mono font-semibold" style={{ color: 'var(--text)' }}> {fmt(amountModal.baseAmount ?? amountModal.amount, amountModal.currency)} </span>
                olarak kalır, yalnızca bu ay değişir.
              </div>
              <input
                value={amountInput}
                onChange={e => setAmountInput(e.target.value)}
                type="number"
                inputMode="decimal"
                autoFocus
                className="input mono text-lg"
                placeholder="0"
              />
              <div className="flex gap-3 mt-4">
                <button onClick={() => setAmountModal(null)} className="btn-outline flex-1 py-3 text-sm">İptal</button>
                <button onClick={handleAmountSave} disabled={amountSaving} className="btn-primary flex-1 py-3 text-sm">
                  {amountSaving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
              </div>
              {amountModal.overrideId && (
                <button onClick={handleAmountReset} disabled={amountSaving}
                  className="w-full mt-2 py-2.5 text-[12px] rounded-xl font-semibold"
                  style={{ background: 'transparent', color: 'var(--muted)', border: 'none', cursor: 'pointer' }}>
                  Normal tutara dön ({fmt(amountModal.baseAmount ?? 0, amountModal.currency)})
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
