'use client'
import Modal from '@/components/Modal'
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import AnimatedNumber from '@/components/AnimatedNumber'
import CoinLoader from '@/components/CoinLoader'
import BalanceChart from '@/components/BalanceChart'
import Donut from '@/components/Donut'
import BottomNav from '@/components/BottomNav'
import { supabase, fmt, daysUntil, daysUntilLabel, isDemo, authHeaders, localDateStr, isActiveInMonth, depositGain, loanNote, isLoanPayment } from '@/lib/supabase'
import { getCatIcon, IconWallet, IconPieChart, IconTarget, IconBank, IconTrendUp, IconRefresh, IconCheck, IconDollar, IconBriefcase, IconShield, IconCalendar, IconCreditCard, IconSettings, IconCash } from '@/components/Icons'
import NotificationBell from '@/components/NotificationBell'
import type { Account, Loan, RecurringExpense, ExchangeRate, DebtRecord, CreditCard } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { readDefaultAccount, saveDefaultAccount, pickDefaultAccount } from '@/lib/defaultAccount'
import CardSheet from '@/components/CardSheet'
import { cardRows, linkCards, cardMonthAmount, isCardSpend, addCardSpend, setStatementTotal, removeCardSpendFor, addProjectCollected } from '@/lib/cards'
import Link from 'next/link'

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
  // Kart borcuysa bağlı kart (credit_cards.id)
  cardId?: number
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

export type DashboardView = 'bugun' | 'para' | 'plan'

export default function Dashboard({ view = 'bugun' }: { view?: DashboardView }) {
  const router = useRouter()
  const now = new Date()
  const currentMonth: MonthKey = { year: now.getFullYear(), month: now.getMonth() + 1 }

  const [accounts, setAccounts] = useState<Account[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [recurring, setRecurring] = useState<RecurringExpense[]>([])
  const [creditCards, setCreditCards] = useState<CreditCard[]>([])
  // Bu yıl ve sonrası: aya özel tutarlar ve kart ekstreleri (plan hesabı için)
  const [aySpecial, setAySpecial] = useState<{ ovr: any[]; stmts: any[]; pays: any[] }>({ ovr: [], stmts: [], pays: [] })
  const [cardSheet, setCardSheet] = useState<{ card: any | null; plan?: any } | null>(null)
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
  // Yatırımların tek tek güncel değeri (Para görünümü)
  const [investList, setInvestList] = useState<{ id: number; name: string; symbol?: string; type: string; value: number; cost: number }[]>([])
  const [planGelir, setPlanGelir] = useState(0)
  const [projeler, setProjeler] = useState<{ id: number; name: string; client?: string }[]>([])          // Plan: aylık iş kârı varsayımı
  const [doneKeys, setDoneKeys] = useState<Set<string>>(new Set())  // "Geldi" animasyonu
  const [oneTimePays, setOneTimePays] = useState<{ expense_id: number; amount: number }[]>([])
  const [kriptoTry, setKriptoTry] = useState(0)
  const [selectedMonth, setSelectedMonth] = useState<MonthKey>(currentMonth)
  const [monthLoading, setMonthLoading] = useState(false)
  const [heroExpanded, setHeroExpanded] = useState(false)
  const [showPaid, setShowPaid] = useState(false)   // tamamlanan ödemeler açık mı
  // Üç aylık nakit kontrol noktaları (checkpoints tablosu)
  const [checkpoints, setCheckpoints] = useState<{ id: number; check_date: string; target_amount: number; actual_amount: number | null; actual_date: string | null; note: string | null }[]>([])
  const [cpOpen, setCpOpen] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [savedAccountId, setSavedAccountId] = useState<number | null>(null)   // ödemelerde varsayılan hesap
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
    const [{ data: acc }, { data: lns }, { data: rec }, { data: rt }, { data: snaps }, { data: recAlacak }, { data: cryptoSnaps }, { data: crds }, { data: invs }, tahs, cpRes, prjRes, ovrRes, stmRes, payRes] = await Promise.all([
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
      supabase.from('checkpoints').select('*').order('check_date'),
      supabase.from('projects').select('id, name, client'),
      supabase.from('recurring_expense_overrides').select('*').gte('period_year', new Date().getFullYear()),
      supabase.from('credit_card_statements').select('*').gte('period_year', new Date().getFullYear()),
      supabase.from('recurring_payments').select('*').gte('period_year', new Date().getFullYear()).eq('is_paid', true),
    ])
    setAySpecial({ ovr: ovrRes?.data || [], stmts: stmRes?.data || [], pays: payRes?.data || [] })
    const ratesData = rt?.[0] || null
    setAccounts(acc || []); setLoans(lns || []); setRecurring(rec || []); setAllAlacak(recAlacak || []); setRates(ratesData); setCreditCards(crds || [])
    setTahsilatlar(tahs?.data || [])
    // Tablo henüz kurulmadıysa hata döner; kart gizli kalır
    const cps = cpRes?.data
    setProjeler((prjRes?.data || []) as any)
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
    setInvestList((invs || []).map((inv: any) => ({
      id: inv.id, name: inv.name, symbol: inv.symbol, type: inv.type,
      value: snapMap.get(inv.id) || _toTry(inv.quantity * inv.avg_cost, inv.currency),
      cost: _toTry(inv.quantity * inv.avg_cost, inv.currency),
    })))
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
    const cardOf = linkCards(ccCards, recList)
    const linkedCardIds = new Set(Array.from(cardOf.values()).map((c: any) => c.id))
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
      if (!r.payment_day || r.category === 'nakit' || isCardSpend(r)) return false
      if (r.expense_type === 'one_time' && r.expense_date) { const d = new Date(r.expense_date); return d.getFullYear() === m.year && d.getMonth() + 1 === m.month }
      if (r.end_date) { const end = new Date(r.end_date); if (new Date(m.year, m.month - 1, 1) > end) return false }
      return true
    }).map(r => {
      // Kart planıysa kartın kendisiyle tek satır: ekstre ve ödemeler birleşir
      const card: any = cardOf.get(r.id)
      const stmt = card ? ccStatements.find((s: any) => s.card_id === card.id) : null
      const recs = toRecords(paidList.filter(p => p.expense_id === r.id || (card && p.notes === `cc_${card.id}`)))
      // Bu ay için özel tutar girilmişse onu kullan, yoksa giderin normal tutarı
      const ovr = overrideFor(r.id)
      const amount = cardMonthAmount(r.amount, ovr ? Number(ovr.amount) : null, stmt?.total_amount)
      const isPaid = isSettled(recs, amount) || (recs.length === 0 && !!stmt?.is_paid)
      return { id: `exp_${r.id}`, name: r.name, amount, currency: r.currency, day: r.payment_day!, type: r.category, source: 'recurring' as const, sourceId: r.id, days: isCurrentMonth ? daysUntil(r.payment_day!) : 0, paid: isPaid, overdue: isCurrentMonth && !isPaid && r.payment_day! < todayDay, paidRecordId: recs[0]?.id, paidNotes: recs[0]?.notes, paidAmount: sumOf(recs), payRecords: recs, baseAmount: r.amount, overrideId: ovr?.id, cardId: card?.id }
    })

    // Planı olmayan kartlar: yalnızca ekstresi girilmişse ayrı satır
    const ccItems: PaymentItem[] = ccCards.filter((c: any) => !linkedCardIds.has(c.id)).map((card: any) => {
      const stmt = ccStatements.find((s: any) => s.card_id === card.id)
      const dueDay = card.due_day || 10
      const amount = stmt?.total_amount || 0
      const days = isCurrentMonth ? daysUntil(dueDay) : 0
      const recs = toRecords(paidList.filter(p => p.notes === `cc_${card.id}`))
      const isPaid = isSettled(recs, amount) || (recs.length === 0 && !!stmt?.is_paid)
      // Ekstresi girilmemiş / borcu olmayan kart ödeme listesinde yer kaplamasın
      if (amount === 0 && !isPaid) return null
      return {
        id: `cc_${card.id}`, name: card.name || 'Kredi Kartı', amount,
        currency: card.currency || 'TRY', day: dueDay, type: 'kredi_karti',
        source: 'recurring' as const, sourceId: card.id,
        days, paid: isPaid,
        overdue: isCurrentMonth && !isPaid && dueDay < todayDay && amount > 0,
        paidRecordId: recs[0]?.id, paidNotes: recs[0]?.notes,
        paidAmount: sumOf(recs), payRecords: recs, cardId: card.id,
      }
    }).filter(Boolean) as PaymentItem[]

    // Takvim sırası: ayın günü küçükten büyüğe. Ödenmiş/ödenmemiş ayrımı zaten
    // ayrı listelerde yapıldığı için burada tür önceliği uygulanmaz.
    const monthItems = [...loanItems, ...expItems, ...ccItems].sort((a, b) => a.day - b.day)
    setPayments(monthItems)
    // Zil her zaman İÇİNDE OLUNAN ayı gösterir — başka bir aya bakarken
    // o ayın kalemleri "bugün" diye bildirilmemeli
    if (isCurrentMonth) setCurrentPayments(monthItems)

    // Kartın bu ayki ekstresi girildiyse önceki ayın borcu onun içindedir
    // (banka kalanı yeni ekstreye devreder); "gecikmiş" diye ikinci kez çıkmasın.
    const ekstresiGirilmis = (r: RecurringExpense) => {
      const c: any = cardOf.get(r.id)
      const st = c && ccStatements.find((s: any) => s.card_id === c.id)
      return r.category === 'kk_odeme' && (!!overrideFor(r.id) || (Number(st?.total_amount) || 0) >= Math.max(1, r.amount))
    }

    // Load past unpaid payments (only when viewing current month)
    if (isCurrentMonth && !isDemo) (async () => {
      const pastItems: PastUnpaidItem[] = []
      const spendHistory: { name: string; tutar: number }[] = []
      // Altı ayın sorguları aynı anda gider (önceden sırayla: 6 kat bekleme).
      // Sayfa bunu beklemez; geçmiş liste birkaç yüz ms sonra dolar.
      const pastResults = await Promise.all([1, 2, 3, 4, 5, 6].map(i => {
        const pm = monthOffset(m, -i)
        return Promise.all([
          supabase.from('recurring_payments').select('*').eq('period_year', pm.year).eq('period_month', pm.month).eq('is_paid', true),
          // O aya özel tutarlar — bu liste de baz tutarı değil girilen tutarı
          // esas almalı, yoksa tutarı düşürülmüş bir ay hiç kapanmaz
          supabase.from('recurring_expense_overrides').select('*').eq('period_year', pm.year).eq('period_month', pm.month),
          supabase.from('credit_card_statements').select('*').eq('period_year', pm.year).eq('period_month', pm.month),
        ])
      }))
      for (let i = 1; i <= 6; i++) {
        const pm = monthOffset(m, -i)
        const [{ data: pastPaid }, pastOvr, pastStm] = pastResults[i - 1]
        const pastPaidList = pastPaid || []
        const pastOvrList = pastOvr?.data || []
        const pastStmtFor = (r: any) => {
          const c: any = cardOf.get(r.id)
          return c ? (pastStm?.data || []).find((s: any) => s.card_id === c.id) : null
        }
        const pastAmountFor = (r: any) => {
          const o = pastOvrList.find((x: any) => x.expense_id === r.id)
          return cardMonthAmount(r.amount, o ? Number(o.amount) : null, pastStmtFor(r)?.total_amount)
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
          if (r.expense_type === 'one_time' || ekstresiGirilmis(r)) return false
          // Daha eski kart ayları da sonraki ekstreye devretmiştir: en fazla son ay
          if (r.category === 'kk_odeme' && i > 1) return false
          if (r.end_date) { const end = new Date(r.end_date); if (new Date(pm.year, pm.month - 1, 1) > end) return false }
          const createdAt = (r as any).created_at ? new Date((r as any).created_at) : null
          if (createdAt && createdAt > monthEnd) return false
          return true
        }).forEach(r => {
          const recs = toRecords(pastPaidList.filter((p: any) => p.expense_id === r.id || (cardOf.get(r.id) && p.notes === `cc_${(cardOf.get(r.id) as any).id}`)))
          const tutar = pastAmountFor(r)
          if (!isSettled(recs, tutar) && !(recs.length === 0 && pastStmtFor(r)?.is_paid)) {
            pastItems.push({
              id: `past_exp_${r.id}_${pm.year}_${pm.month}`,
              name: r.name, amount: tutar, currency: r.currency, day: r.payment_day!,
              type: r.category, source: 'recurring', sourceId: r.id,
              days: 0, paid: false, overdue: true,
              paidAmount: sumOf(recs), payRecords: recs,
              baseAmount: r.amount, cardId: (cardOf.get(r.id) as any)?.id,
              overrideId: pastOvrList.find((x: any) => x.expense_id === r.id)?.id,
              monthLabel: pmLabel, periodYear: pm.year, periodMonth: pm.month,
            })
          }
        })
      }
      // Tarihi geçmiş ama ödenmemiş tek seferlikler (iş maliyetleri dahil):
      // ay değişince listeden ve borçtan düşmesin
      const ilk = monthOffset(m, -6)
      const ilkGun = `${ilk.year}-${String(ilk.month).padStart(2, '0')}-01`
      const ayBas = `${m.year}-${String(m.month).padStart(2, '0')}-01`
      const eski = recList.filter(r => r.expense_type === 'one_time' && !isCardSpend(r) && r.expense_date && r.expense_date >= ilkGun && r.expense_date < ayBas)
      if (eski.length > 0) {
        const { data: eskiPays } = await supabase.from('recurring_payments').select('*').in('expense_id', eski.map(r => r.id)).eq('is_paid', true)
        eski.forEach(r => {
          const recs = toRecords((eskiPays || []).filter((p: any) => p.expense_id === r.id))
          if (isSettled(recs, r.amount)) return
          const [ey, em, ed] = r.expense_date!.slice(0, 10).split('-').map(Number)
          pastItems.push({
            id: `past_one_${r.id}`, name: r.name, amount: r.amount, currency: r.currency, day: ed,
            type: r.category, source: 'recurring', sourceId: r.id, days: 0, paid: false, overdue: true,
            paidAmount: sumOf(recs), payRecords: recs,
            monthLabel: `${ed} ${MONTH_NAMES[em - 1]} ${ey}`, periodYear: ey, periodMonth: em,
          })
        })
      }
      // Grafiğin son çubuğu: bu ay şimdiye kadar ödenenler
      spendHistory.push({
        name: new Date(m.year, m.month - 1, 1).toLocaleDateString('tr-TR', { month: 'short' }),
        tutar: Math.round(paidList.reduce((s: number, p: any) => s + (p.amount || 0), 0)),
      })
      setMonthlySpend(spendHistory)
      setPastUnpaid(pastItems)
    })()
    else {
      setPastUnpaid([])
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null)
      setSavedAccountId(readDefaultAccount(session?.user))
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
    // Son 6 ayın ödenmemişleri de borçtur — tarihi geçti diye silinmez
    const ilk = monthOffset(currentMonth, -6)
    const ayBasi = `${ilk.year}-${String(ilk.month).padStart(2, '0')}-01`
    const bugun = new Date(); bugun.setHours(0, 0, 0, 0)
    return recurring
      .filter(r => r.expense_type === 'one_time' && r.expense_date && r.expense_date >= ayBasi && !isCardSpend(r))
      .map(r => {
        const odenen = oneTimePays.filter(p => p.expense_id === r.id).reduce((s, p) => s + p.amount, 0)
        const kalan = r.amount - odenen
        const vade = new Date(r.expense_date!); vade.setHours(0, 0, 0, 0)
        const fark = Math.round((vade.getTime() - bugun.getTime()) / 86400000)
        return { id: r.id, name: r.name, currency: r.currency, kalan, odenen, date: r.expense_date!, fark, projectId: (r as any).project_id as number | null }
      })
      .filter(o => o.kalan > 0.01)
      .sort((a, b) => a.date.localeCompare(b.date))
  }, [recurring, oneTimePays]) // eslint-disable-line
  const odenecekTry = odenecekler.reduce((s, o) => s + toTry(o.kalan, o.currency), 0)
  const ayBasiSonraki = `${monthOffset(currentMonth, 1).year}-${String(monthOffset(currentMonth, 1).month).padStart(2, '0')}-01`
  const sonrakiOdenecekler = odenecekler.filter(o => o.date >= ayBasiSonraki)
  // Düzenli alacaklarda (maaş, kira yardımı) birikmiş ay: başlangıç ayından bu
  // yana vadesi gelen aylar eksi tahsil edilen ay sayısı (tahsilat / aylık tutar)
  const birikmis = useMemo(() => {
    const cy = now.getFullYear(), cm = now.getMonth() + 1
    return allAlacak.filter(d => d.is_recurring && d.amount > 0).map(d => {
      const bas = new Date(d.transaction_date || now)
      const gun = d.expected_day || 1
      let y = bas.getFullYear(), m = bas.getMonth() + 1, vadesi = 0
      while (y < cy || (y === cy && m <= cm)) {
        if (!(y === cy && m === cm) || now.getDate() >= gun) vadesi++
        m++; if (m > 12) { m = 1; y++ }
      }
      // Başlangıçtan önceki tahsilatlar sayılmaz (başlangıç = ilk ödenmemiş ay)
      const basStr = `${bas.getFullYear()}-${String(bas.getMonth() + 1).padStart(2, '0')}-01`
      const tahsil = tahsilatlar.filter(t => t.debt_id === d.id && (t.transaction_date || '') >= basStr).reduce((s2, t) => s2 + (Number(t.amount) || 0), 0)
      const ay = Math.max(0, vadesi - Math.round(tahsil / d.amount))
      const buAyDahil = now.getDate() >= gun ? 1 : 0
      return { d, ay, gecmisAy: Math.max(0, ay - buAyDahil), baslangic: bas }
    })
  }, [allAlacak, tahsilatlar]) // eslint-disable-line
  const allInvestTry = hisseTry + fonTry + kriptoTry
  // Bir işe (projeye) bağlı alacak ile o işin ödenecek maliyeti birlikte
  // düşünülür: işten gelecek para, aynı işin ödemesiyle netleşir. Yoksa
  // gelecek hakediş varlık, maliyeti ise görünmez kalır ve varlık şişer.
  const projeOzet = (() => {
    const ids = new Set<number>()
    allAlacak.forEach(d => { const pid = (d as any).project_id; if (!d.is_recurring && pid) ids.add(pid) })
    odenecekler.forEach(o => { if (o.projectId) ids.add(o.projectId) })
    // Aynı müşterinin paketleri (İnfosec M-01…M-07) tek satırda toplanır
    const grup = (id: number) => { const pr = projeler.find(p2 => p2.id === id); return pr?.client || pr?.name || 'İş' }
    const gruplar = Array.from(new Set(Array.from(ids).map(grup)))
    return gruplar.map((g, i) => {
      const inG = (pid: number | null | undefined) => !!pid && grup(pid) === g
      const gelecek = allAlacak.filter(d => !d.is_recurring && inG((d as any).project_id)).reduce((t, d) => t + toTry(d.amount, d.currency), 0)
      const odenecek = odenecekler.filter(o => inG(o.projectId)).reduce((t, o) => t + toTry(o.kalan, o.currency), 0)
      return { id: i, name: g, gelecek, odenecek, net: gelecek - odenecek }
    })
  })()
  const projeAlacakTry = projeOzet.reduce((t, p2) => t + p2.gelecek, 0)
  const projeOdenecekTry = projeOzet.reduce((t, p2) => t + p2.odenecek, 0)
  const projeNetTry = projeAlacakTry - projeOdenecekTry
  const digerAlacakTry = alacakTry - projeAlacakTry
  const digerOdenecekTry = odenecekTry - projeOdenecekTry
  const totalAssetsTry = cashTry + (allInvestTry > 0 ? allInvestTry : investTotalTry) + digerAlacakTry + projeNetTry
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
      .filter(r => r.expense_type === 'one_time' && r.expense_date && !isCardSpend(r))
      .filter(r => { const d = new Date(r.expense_date!); return d.getFullYear() === y && d.getMonth() + 1 === mo })
      .reduce((s, r) => s + toTry(r.amount, r.currency), 0)
  , [recurring, eurTry, usdTry]) // eslint-disable-line

  // Aya özel farklar: bu ay farklı girilen tutar (ör. kart 262.000, tahmini
  // 150.000) ve plana bağlı olmayan kartların ekstresi
  const ayFarki = useCallback((y: number, mo: number) => {
    const ay = (x: any) => x.period_year === y && x.period_month === mo
    const cardOf = linkCards(creditCards, recurring)
    const bagli = new Set(Array.from(cardOf.values()).map(c => c.id))
    const fark = recurring
      .filter(r => r.payment_day && r.category !== 'nakit' && r.expense_type !== 'one_time' && isActiveInMonth(null, r.end_date, y, mo))
      .reduce((s, r) => {
        const o = aySpecial.ovr.find(x => ay(x) && x.expense_id === r.id)
        const c = cardOf.get(r.id)
        const st = c && aySpecial.stmts.find(x => ay(x) && x.card_id === c.id)
        return s + toTry(cardMonthAmount(r.amount, o ? Number(o.amount) : null, st?.total_amount) - r.amount, r.currency)
      }, 0)
    return fark + aySpecial.stmts.filter(x => ay(x) && !bagli.has(x.card_id) && creditCards.some(c => c.id === x.card_id))
      .reduce((s, x) => s + (Number(x.total_amount) || 0), 0)
  }, [aySpecial, creditCards, recurring, eurTry, usdTry]) // eslint-disable-line

  // Önceki aylardan kalan: ödenmemiş tek seferlikler bu ay çıkar sayılır. Aynı
  // mantıkla bir işe bağlı gecikmiş alacak da bu ay girer — iş bir bütündür.
  const ayBasiStr = `${currentMonth.year}-${String(currentMonth.month).padStart(2, '0')}-01`
  const gecikenOdenecekTry = odenecekler.filter(o => o.date < ayBasiStr).reduce((s, o) => s + toTry(o.kalan, o.currency), 0)
  const isGecikenAlacak = (d: DebtRecord) => !d.is_recurring && !!(d as any).project_id && !!d.due_date && d.due_date < ayBasiStr
  const gecikenIsAlacakTry = allAlacak.filter(isGecikenAlacak).reduce((s, d) => s + toTry(d.amount, d.currency), 0)

  // İçinde olunan ayda zaten ödenmiş tutar. Nakit bakiyesi bu ödemeleri
  // yansıttığı için ilk ayın giderinden düşülür; yoksa aynı para iki kez sayılır.
  const currentPaidTotal = currentPayments.reduce((s, p) => s + toTry(p.paidAmount, p.currency), 0)

  // Belirli bir ayın gelir kalemleri:
  //   1) her ay tekrarlayan alacaklar (maaş, kira yardımı)
  //   2) vadesi o ay dolan mevduatların faiz getirisi
  //   3) vade tarihi o aya düşen tek seferlik alacaklar (Zanzibar, araç güvence…)
  const incomeItemsForMonth = useCallback((y: number, mo: number) => {
    const items: { id: string; name: string; amount: number; currency: string; kind: 'duzenli' | 'mevduat' | 'alacak'; day?: number; debtId?: number }[] = []

    // "Runway'e katma" işaretli düzenli alacaklar (belirsiz maaş) gelir sayılmaz;
    // biriktikleri ay yine Varlıklar'da ve Bugün'de görünür
    allAlacak.filter(d => d.is_recurring && (d as any).in_forecast !== false)
      .filter(d => { const e = (d as any).end_date; if (!e) return true; const ed = new Date(e); return new Date(y, mo - 1, 1) <= ed })
      .forEach(d => items.push({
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
  // Faiz her ay bu kadar puan düşer (brüt, %15 taban); fon aylık getirisi
  const [simRateDrop, setSimRateDrop] = useState('1')
  const [simFonAylik, setSimFonAylik] = useState('3')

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
    const infl = num(simInflation) / 100
    const extra = isGeliri ?? num(simExtra)
    const netCarpan = 1 - num(simStopaj) / 100
    const dusus = num(simRateDrop) * netCarpan        // net puan / ay
    const taban = 15 * netCarpan
    const fonAylik = num(simFonAylik) / 100
    // Üç kova: mevduat (düşen faiz), fon (aylık getiri), getirisiz (vadesiz,
    // döviz, hisse). Harcama sırası: getirisiz → fon → mevduat.
    const fonStart = simWithInvest ? Math.min(fonTry, investTry) : 0
    let fon = fonStart
    let idle = Math.max(0, cashTry - depositTry) + (simWithInvest ? investTry - fonStart : 0)
    let deposit = depositTry
    const rows: { m: MonthKey; out: number; income: number; faiz: number; net: number; cumulative: number }[] = []
    let interestTotal = 0
    const marks: { m: MonthKey; balance: number; interestYear: number }[] = []
    const series: number[] = []   // her ay sonu bakiye (Plan grafiği için)
    let interestYear = 0

    for (let i = 0; i < SIM_MAX_MONTHS; i++) {
      const m = monthOffset(currentMonth, i)
      const growth = Math.pow(1 + infl, i / 12)
      let out = (monthlyObligation(m.year, m.month) + ayFarki(m.year, m.month) + oneTimeForMonth(m.year, m.month)) * growth
      if (i === 0) out = Math.max(0, out - currentPaidTotal) + gecikenOdenecekTry
      const income = incomeExDeposit(m.year, m.month) + extra + (i === 0 ? gecikenIsAlacakTry : 0)
      const yillikNet = Math.max(taban, annualNetPct - dusus * i)
      const depFaiz = deposit > 0 ? deposit * yillikNet / 100 / 12 : 0
      const fonGetiri = fon > 0 ? fon * fonAylik : 0
      deposit += depFaiz; fon += fonGetiri
      const interest = depFaiz + fonGetiri
      interestTotal += interest
      interestYear += interest

      const net = income - out
      if (net >= 0) idle += net
      else {
        let need = -net
        const a = Math.min(idle, need); idle -= a; need -= a
        const b = Math.min(fon, need); fon -= b; need -= b
        deposit -= need            // en son mevduat kırılır
      }
      const balance = idle + fon + deposit
      series.push(balance)
      rows.push({ m, out, income, faiz: interest, net: income + interest - out, cumulative: balance })

      if (balance <= 0) {
        marks.push({ m, balance: 0, interestYear })
        return { months: i + 1, endMonth: m, marks, interestTotal, finalBalance: 0, series, rows }
      }
      if ((i + 1) % 12 === 0) {
        marks.push({ m, balance, interestYear })
        interestYear = 0
      }
    }
    return { months: null, endMonth: null, marks, interestTotal, finalBalance: idle + fon + deposit, series, rows }
  }, [cashTry, depositTry, investTry, fonTry, simWithInvest, currentMonth, currentPaidTotal, monthlyObligation, ayFarki, gecikenOdenecekTry, gecikenIsAlacakTry, oneTimeForMonth, incomeExDeposit, simInflation, simExtra, simStopaj, simRateDrop, simFonAylik]) // eslint-disable-line

  // ── 12 AYLIK PROJEKSİYON ────────────────────────────────────────────────
  // Simülasyonla aynı model (aynı başlangıç parası, aynı faiz, aynı ilk ay
  // düzeltmesi): iki ekran ve "ne kadar dayanırım" aynı ayı göstersin.

  const projection = useMemo(() => {
    const r = runSim(netRate, 0).rows.slice(0, 12)
    // Tükenirse kalan ayları negatif bakiye olarak göstermek yerine kes
    return r
  }, [runSim, netRate])

  // Nakit hangi ay tükeniyor (yoksa null)
  const depletionMonth = projection.find(r => r.cumulative <= 0)?.m ?? null

  const sim = useMemo(() => runSim(netRate), [runSim, netRate])
  // Hiç yeni iş gelmezse (Bugün kartı) ve Plan'da seçilen aylık iş kârıyla
  const simZero = useMemo(() => runSim(netRate, 0), [runSim, netRate])
  const simPlan = useMemo(() => runSim(netRate, planGelir), [runSim, netRate, planGelir])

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

  const defaultAccountId = () => pickDefaultAccount(accounts, savedAccountId)
  const makeDefaultAccount = async (id: number) => {
    const onceki = savedAccountId
    setSavedAccountId(id)
    const err = await saveDefaultAccount(id)
    if (err) { setSavedAccountId(onceki); alert('Varsayılan hesap kaydedilemedi: ' + err) }
  }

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

  // Vade geçmişse bugünden, geçmemişse vadesinden ileri sayılır
  const erteleSecenek = (due?: string | null): [string, string][] => {
    const bugun = localDateStr()
    const [y, m, g] = (due && due > bugun ? due : bugun).split('-').map(Number)
    const str = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    // Ayın 31'i kısa aya taşmasın: 31 Ocak + 1 ay = 28 Şubat
    const ay = (n: number) => str(new Date(y, m - 1 + n, Math.min(g, new Date(y, m + n, 0).getDate())))
    return [['1 hafta', str(new Date(y, m - 1, g + 7))], ['1 ay', ay(1)], ['2 ay', ay(2)], ['3 ay', ay(3)]]
  }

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
    if (!error && amountModal.cardId) {
      try { await setStatementTotal(amountModal.cardId, year, month, value, userId) }
      catch (e: any) { alert('Uyarı: Kart ekstresi güncellenemedi: ' + e.message) }
    }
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
        if (payModal.cardId) {
          // Kısmi/asgari ödeme ekstreyi kapatmaz
          const tamam = payModal.paidAmount + payAmt >= payModal.amount - 0.01
          const { error: stmtErr } = await supabase.from('credit_card_statements').update({ is_paid: tamam })
            .eq('card_id', payModal.cardId).eq('period_year', year).eq('period_month', month)
          if (stmtErr) alert('Uyarı: Ekstre durumu güncellenemedi: ' + stmtErr.message)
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
        // Harcama, tarihine göre ait olduğu ekstreye yazılır
        const card = creditCards.find(c => c.id === payCardId)
        if (card) {
          try {
            await addCardSpend(card, { transaction_date: today, description: payModal.name, category: payModal.type, amount: payAmt, currency: payModal.currency }, toTry(payAmt, payModal.currency), userId)
          } catch (e: any) { alert('Uyarı: Harcama karta işlenemedi: ' + e.message) }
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
      try { await removeCardSpendFor(rec, payModal.name, toTry) } catch (e: any) { alert('Uyarı: Karttaki harcama silinemedi: ' + e.message) }
      if (payModal.cardId) await supabase.from('credit_card_statements').update({ is_paid: false })
        .eq('card_id', payModal.cardId).eq('period_year', rec.period_year).eq('period_month', rec.period_month)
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
      else try { await addProjectCollected((d as any).project_id, toTry(Math.min(inc.amount, d.amount), d.currency)) }
      catch (e: any) { alert('Uyarı: Proje tahsilatı güncellenemedi: ' + e.message) }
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
      if (undoConfirm.cardId) {
        const year = undoConfirm.periodYear ?? now.getFullYear()
        const month = undoConfirm.periodMonth ?? (now.getMonth() + 1)
        await supabase.from('credit_card_statements').update({ is_paid: false })
          .eq('card_id', undoConfirm.cardId).eq('period_year', year).eq('period_month', month)
      }

      // Delete the recurring_payments record
      await supabase.from('recurring_payments').delete().eq('id', undoConfirm.paidRecordId)
      try { await removeCardSpendFor(paymentRecord, undoConfirm.name, toTry) } catch (e: any) { alert('Uyarı: Karttaki harcama silinemedi: ' + e.message) }
    }

    setUndoing(false)
    setUndoConfirm(null)
    await reloadAll()
  }

  const hour = now.getHours()
  const greeting = hour < 12 ? 'Gunaydin' : hour < 18 ? 'Iyi Gunler' : 'Iyi Aksamlar'
  const selMonthShort = MONTH_NAMES[selectedMonth.month - 1].substring(0, 3)

  if (loading) return <CoinLoader />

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
              Tutar
            </button>
          )}
          {isCurrent && !p.paid && (
            <button onClick={() => { setPayModal(p); setPayAmount(String(Math.max(0, p.amount - p.paidAmount))); setPayAccountId(defaultAccountId()); setPayMethod('hesap'); setPayCardId(creditCards[0]?.id || null) }}
              className="tx-badge" style={{ background: p.overdue ? 'rgba(229,160,0,0.08)' : 'rgba(43,45,110,0.06)', color: p.overdue ? '#e5a000' : '#2b2d6e', border: 'none', cursor: 'pointer' }}>
              Öde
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
        {/* ===== ÜST BAŞLIK ===== */}
        <div className="flex justify-between items-center px-5 pt-6 pb-2">
          <div>
            <div className="text-[13px]" style={{ color: 'var(--muted)' }}>
              {now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
            </div>
            <h1 className="text-[22px] font-bold m-0" style={{ color: 'var(--text)' }}>
              {view === 'para' ? 'Varlıklar' : view === 'plan' ? 'Plan' : `Merhaba ${authUser?.name ? authUser.name.split(' ')[0] : 'Atakan'}`}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button aria-label="Kurları güncelle" onClick={async () => { if (isDemo) return; setLoading(true); await fetch('/api/update-rates', { headers: await authHeaders() }); await reloadAll(); setLoading(false) }}
              className="w-11 h-11 rounded-full flex items-center justify-center" style={{ background: '#fff', border: '1px solid var(--border)' }}>
              <IconRefresh color="var(--text)" size={18} strokeWidth={1.9} />
            </button>
            <NotificationBell payments={currentPayments} />
          </div>
        </div>

        {/* ================= BUGÜN ================= */}
        {view === 'bugun' && (() => {
          const likit = cashTry + investTry
          const sabit = monthlyObligation(currentMonth.year, currentMonth.month)
          const giren = ayGelir, cikan = totalObligation
          const girenPct = giren + cikan > 0 ? Math.round(giren / (giren + cikan) * 100) : 50
          const short = (n: number) => {
            const a = Math.abs(n), sg = n < 0 ? '−' : ''
            if (a >= 1e6) return `${sg}₺${(a / 1e6).toFixed(2).replace('.', ',')}M`
            if (a >= 1e3) return `${sg}₺${Math.round(a / 1e3)}k`
            return `${sg}₺${Math.round(a)}`
          }
          const yilEki = (y: number) => ['a', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'][y % 10]

          // Tek liste: ödenecekler + gelecekler, tarih sırasıyla
          type Todo = { key: string; sign: '+' | '−'; name: string; sub: string; amount: number; currency: string; day: number; late: boolean; onAct?: () => void; actLabel?: string; onEdit?: () => void; onErtele?: () => void }
          const todos: Todo[] = []
          const openPay = (p: PaymentItem) => { setPayModal(p); setPayAmount(String(Math.max(0, p.amount - p.paidAmount))); setPayAccountId(defaultAccountId()); setPayMethod('hesap'); setPayCardId(creditCards[0]?.id || null) }
          const geldi = (key: string, run: () => void) => {
            setDoneKeys(s => new Set(s).add(key))
            setTimeout(run, 900)   // tik ve kayma animasyonu oynasın, sonra kaydet
          }
          const kisalt = (n: string) => n.replace(/^İnfosec — /, '').replace(/ kalan$/, '')
          if (isCurrent) pastUnpaid.forEach(p => todos.push({
            key: `past_${p.id}_${p.periodYear}_${p.periodMonth}`, sign: '−', name: kisalt(p.name), sub: `Ödenmedi · ${p.monthLabel}`,
            amount: Math.max(0, p.amount - p.paidAmount), currency: p.currency, day: -100, late: true, onAct: () => openPay(p), actLabel: 'Öde',
          }))
          unpaidPayments.forEach(p => {
            const kalan = Math.max(0, p.amount - p.paidAmount)
            todos.push({
              key: `pay_${p.id}`, sign: '−', name: kisalt(p.name),
              sub: `${p.day} ${MONTH_NAMES[selectedMonth.month - 1].slice(0, 3)}${p.paidAmount > 0 ? ` · ${short(p.paidAmount)} ödendi` : ''}${isCurrent && !p.overdue ? ` · ${daysUntilLabel(p.days)}` : ''}`,
              amount: kalan, currency: p.currency, day: p.day, late: isCurrent && p.overdue,
              onAct: isCurrent ? () => openPay(p) : undefined, actLabel: 'Öde',
              onEdit: p.source === 'recurring' && p.type !== 'kredi_karti' ? () => openAmountModal(p) : undefined,
            })
          })
          const ayBeklenenIds = new Set(ayBeklenen.map(i => i.debtId).filter(Boolean))
          // Birikmiş ayı olan düzenli alacak (Mimosso) tek satırda gösterilir;
          // bu ayın beklenen maaşı ayrıca bir daha listelenmez
          const birikmisIds = new Set(isCurrent ? birikmis.filter(b => b.ay > 0).map(b => b.d.id) : [])
          ayBeklenen.filter(i => !(i.kind === 'duzenli' && i.debtId && birikmisIds.has(i.debtId))).forEach(i => todos.push({
            key: `inc_${i.id}`, sign: '+', name: i.name, sub: `${i.day ?? ''} ${MONTH_NAMES[selectedMonth.month - 1].slice(0, 3)} · ${i.kind === 'duzenli' ? 'her ay' : i.kind === 'mevduat' ? 'mevduat faizi' : 'gelecek'}`,
            amount: i.amount, currency: i.currency, day: i.day ?? 28,
            late: isCurrent && (i.day ?? 99) < now.getDate() && i.kind !== 'mevduat',
            onAct: i.debtId ? () => geldi(`inc_${i.id}`, () => handleTahsilEt(i)) : undefined, actLabel: 'Geldi',
          }))
          if (isCurrent) alacakAlerts.filter(a => !ayBeklenenIds.has(a.id)).forEach(a => todos.push({
            key: `al_${a.id}`, sign: '+', name: a.person_name + (a.description ? ` · ${a.description}` : ''),
            sub: a.gecikti ? `${a.gunFarki} gün gecikti` : daysUntilLabel(a.gunFarki),
            amount: a.amount, currency: a.currency, day: a.gecikti ? -50 : now.getDate() + a.gunFarki, late: a.gecikti,
            onAct: () => geldi(`al_${a.id}`, () => handleTahsilEt({ id: `al_${a.id}`, amount: a.amount, currency: a.currency, kind: 'alacak', debtId: a.id })),
            actLabel: 'Geldi', onErtele: () => { setErteleModal(a); setErteleDate(erteleSecenek(a.due_date)[1][1]) },
          }))
          if (isCurrent) birikmis.filter(b => b.ay > 0).forEach(b => todos.push({
            key: `bir_${b.d.id}`, sign: '+', name: b.ay > 1 ? `${b.d.person_name} · ${b.ay} ay birikmiş` : b.d.person_name,
            sub: `${b.baslangic.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}'den beri · aylık ${fmt(b.d.amount, b.d.currency)}`,
            amount: b.ay * b.d.amount, currency: b.d.currency, day: -80, late: true,
            onAct: () => geldi(`bir_${b.d.id}`, () => handleTahsilEt({ id: `bir_${b.d.id}`, amount: b.d.amount, currency: b.d.currency, kind: 'duzenli', debtId: b.d.id })),
            actLabel: 'Geldi (1 ay)',
          }))
          todos.sort((x, y) => x.day - y.day)
          const today = now.getDate()
          const groups: { title: string; color: string; items: Todo[] }[] = isCurrent
            ? [
                { title: 'Gecikmiş', color: '#b42318', items: todos.filter(t => t.late) },
                { title: 'Bu hafta', color: 'var(--muted)', items: todos.filter(t => !t.late && t.day - today <= 7) },
                { title: 'Ay sonuna kadar', color: 'var(--muted)', items: todos.filter(t => !t.late && t.day - today > 7) },
              ]
            : [{ title: monthLabel(selectedMonth), color: 'var(--muted)', items: todos }]

          return (
            <>
              <div className="mx-4 mt-3 v2-chart-card">
                <div className="flex justify-between items-start gap-3">
                  <div>
                    <div className="text-[13px]" style={{ color: 'var(--muted)' }}>Elindeki para</div>
                    <div className="num text-[34px] font-bold leading-none mt-1.5"><AnimatedNumber value={likit} format={short} /></div>
                  </div>
                  <Link href="/plan" className="v2-runway-pill">
                    <span className="num text-[20px] font-bold leading-none">
                      {simZero.months === null ? '∞' : <AnimatedNumber value={simZero.months} format={n => String(Math.round(n))} duration={900} />}
                      <span className="text-[13px] font-semibold"> ay</span>
                    </span>
                    <span className="text-[11px]" style={{ opacity: .8 }}>
                      {simZero.endMonth ? `${MONTH_NAMES[simZero.endMonth.month - 1].slice(0, 3)} ${simZero.endMonth.year}'${yilEki(simZero.endMonth.year)} kadar` : 'tükenmiyor'}
                    </span>
                  </Link>
                </div>
                <div className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>
                  Hiç yeni iş gelmezse bakiyen · <Link href="/plan" style={{ color: '#0f5f58', fontWeight: 600 }}>iş gelirse ne olur?</Link>
                </div>
                <BalanceChart start={likit} series={simZero.series} startYear={currentMonth.year} startMonth={currentMonth.month}
                  format={short}
                  events={simZero.rows.slice(0, 36).map((r, i) => ({ i: i + 1, inc: r.income })).filter(e => e.inc >= 300000).slice(0, 4).map(e => ({ i: e.i, label: `+${short(e.inc)}` }))} />
                <div className="v2-stats">
                  <Link href="/para" style={{ color: 'inherit', textDecoration: 'none' }}>
                    <div className="v2-stat-l">Toplam varlık ›</div>
                    <div className="num v2-stat-v"><AnimatedNumber value={totalAssetsTry} format={short} /></div>
                  </Link>
                  <div>
                    <div className="v2-stat-l">Aylık gider</div>
                    <div className="num v2-stat-v">{short(sabit)}</div>
                  </div>
                  <div>
                    <div className="v2-stat-l">{MONTH_NAMES[currentMonth.month - 1]} neti</div>
                    <div className="num v2-stat-v" style={{ color: ayNet >= 0 ? '#0f5f58' : '#b42318' }}>{ayNet >= 0 ? '+' : ''}{short(ayNet)}</div>
                  </div>
                </div>
                {projeOzet.length > 0 && (
                  <div className="text-[12px] mt-3" style={{ color: 'var(--muted)' }}>
                    Varlığa işler netleşmiş dahil: {projeNetTry >= 0 ? '+' : '−'}{short(Math.abs(projeNetTry))}
                    {digerOdenecekTry > 0 ? ` · ayrıca firmalara ${short(digerOdenecekTry)}` : ''}
                  </div>
                )}
              </div>

              <div className="mx-4 mt-3.5 v2-card p-4" style={{ opacity: monthLoading ? 0.5 : 1, transition: 'opacity .2s' }}>
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-1">
                    <button aria-label="Önceki ay" className="v2-chev" onClick={() => setSelectedMonth(monthOffset(selectedMonth, -1))}>‹</button>
                    <h2 className="text-[15px] font-semibold m-0 min-w-[96px] text-center">{MONTH_NAMES[selectedMonth.month - 1]}{selectedMonth.year !== currentMonth.year ? ` ${selectedMonth.year}` : ''}</h2>
                    <button aria-label="Sonraki ay" className="v2-chev" onClick={() => setSelectedMonth(monthOffset(selectedMonth, 1))}>›</button>
                  </div>
                  <div className="num text-[15px] font-semibold" style={{ color: ayNet >= 0 ? '#0f5f58' : '#b42318' }}>{ayNet >= 0 ? '+' : ''}{short(ayNet)}</div>
                </div>
                <div className="flex h-2.5 rounded-full overflow-hidden mt-3" style={{ background: '#efefea' }}>
                  <div className="v2-bar" style={{ width: `${girenPct}%`, background: '#0f766e' }} />
                  <div className="v2-bar" style={{ width: `${100 - girenPct}%`, background: '#e3a08c' }} />
                </div>
                <div className="flex justify-between mt-2 text-[13px]" style={{ color: 'var(--muted)' }}>
                  <span>Giren <b className="num" style={{ color: '#0f5f58' }}>{short(giren)}</b></span>
                  <span>Çıkan <b className="num" style={{ color: '#9a3412' }}>{short(cikan)}</b></span>
                </div>
              </div>

              <div className="flex justify-between items-baseline px-5 pt-6 pb-2">
                <h2 className="text-[17px] font-bold m-0">Yapılacaklar</h2>
                <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{todos.length} kalem</span>
              </div>
              {todos.length === 0 && (
                <div className="mx-4 v2-card p-6 text-center">
                  <IconCheck color="#0f766e" size={28} strokeWidth={2.4} />
                  <div className="text-sm font-semibold mt-2" style={{ color: '#0f5f58' }}>Bekleyen bir şey yok</div>
                </div>
              )}
              <div className="flex flex-col gap-2 px-4" style={{ opacity: monthLoading ? 0.5 : 1 }}>
                {groups.filter(g => g.items.length).map(g => (
                  <div key={g.title} className="flex flex-col gap-2 v2-tl">
                    <div className="text-xs font-semibold uppercase px-1 pt-2" style={{ color: g.color }}>{g.title}</div>
                    {g.items.map((t, idx) => {
                      const done = doneKeys.has(t.key)
                      const gelir = t.sign === '+'
                      return (
                        <div key={t.key} className={`v2-row${done ? ' v2-row-done' : ''}`} style={{ animationDelay: `${Math.min(idx, 6) * 50}ms`, borderColor: t.late && !done ? '#f1d6d0' : undefined }}>
                          <div className="v2-sign" style={{
                            background: done ? '#0f766e' : t.late ? '#fdecea' : gelir ? '#e6f3f1' : '#fdf0e7',
                            color: done ? '#fff' : t.late ? '#b42318' : gelir ? '#0f5f58' : '#9a3412' }}>
                            {done ? <span className="v2-tick"><IconCheck color="#fff" size={20} strokeWidth={2.6} /></span> : t.sign}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[15px] font-semibold truncate">{t.name}</div>
                            <div className="text-[13px] truncate" style={{ color: t.late ? '#b42318' : 'var(--muted)' }}>{t.sub}</div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <div className="num text-[15px] font-semibold" style={{ color: gelir ? '#0f5f58' : 'var(--text)' }}>{gelir ? '+' : ''}{short(t.amount * (t.currency === 'EUR' ? eurTry : t.currency === 'USD' ? usdTry : 1))}</div>
                            <div className="flex gap-1 justify-end mt-1">
                              {t.onErtele && !done && <button className="v2-btn-text" onClick={t.onErtele}>Ertele</button>}
                              {t.onEdit && !done && <button className="v2-btn-text" onClick={t.onEdit}>Tutar</button>}
                              {t.onAct && (
                                <button disabled={done || tahsilEden !== null} onClick={t.onAct}
                                  className={gelir ? 'v2-btn-ghost' : 'v2-btn-dark'}>
                                  {done ? (gelir ? 'Geldi ✓' : 'Ödendi ✓') : t.actLabel}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>

              {paidPayments.length > 0 && (
                <div className="mt-4">
                  <button onClick={() => setShowPaid(v => !v)} className="flex justify-between items-center mx-5 w-[calc(100%-2.5rem)] py-2"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', minHeight: 44 }}>
                    <span className="text-[13px] font-semibold" style={{ color: '#0f5f58' }}>Bu ay ödenenler · {paidPayments.length}</span>
                    <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{showPaid ? 'Gizle ↑' : 'Göster ↓'}</span>
                  </button>
                  {showPaid && <div className="tx-list mx-4 mb-4 reveal">{paidPayments.map(renderPaymentItem)}</div>}
                </div>
              )}
            </>
          )
        })()}

        {/* ================= PARA ================= */}
        {view === 'para' && (() => {
          const short = (n: number) => { const a = Math.abs(n); return a >= 1e6 ? `₺${(a / 1e6).toFixed(2).replace('.', ',')}M` : `₺${Math.round(a / 1e3)}k` }
          const nakitList = accounts.filter(a => a.balance > 0).map(a => ({ ...a, tl: toTry(a.balance, a.currency) })).sort((x, y) => y.tl - x.tl)
          const nakit = nakitList.reduce((s2, a) => s2 + a.tl, 0)
          const yatirim = investList.reduce((s2, i) => s2 + i.value, 0) || investTry
          const alacakList = allAlacak.filter(d => !d.is_recurring && !(d as any).project_id).map(d => ({ ...d, tl: toTry(d.amount, d.currency) })).sort((x, y) => y.tl - x.tl)
          const alacak = alacakList.reduce((s2, d) => s2 + d.tl, 0)
          const varlik = nakit + yatirim + alacak
          const cardData = { cards: creditCards, plans: recurring.filter(x => x.category === 'kk_odeme'), ovr: aySpecial.ovr, stmts: aySpecial.stmts, pays: aySpecial.pays }
          const kartlar = cardRows(cardData)
          // Gelmiş ekstre gerçek borçtur; varsayılan tutar henüz borç değildir
          const kartBorcu = kartlar.reduce((t, k) => t + (k.info.tahmini ? 0 : k.info.kalan), 0)
          const borc = totalDebtTry + digerOdenecekTry + kartBorcu
          const pct = (v: number) => varlik > 0 ? `${(v / varlik * 100).toFixed(1)}%` : '0%'
          const Section = ({ title, total, color, href, children }: { title: string; total: string; color?: string; href?: string; children: React.ReactNode }) => (
            <>
              <div className="flex justify-between items-baseline px-5 pt-5 pb-2">
                <h2 className="text-base font-bold m-0">{title}</h2>
                <div className="flex items-baseline gap-3">
                  <span className="num text-[15px] font-semibold" style={{ color }}>{total}</span>
                  {href && <Link href={href} className="text-[13px] font-semibold" style={{ color: '#0f5f58', textDecoration: 'none' }}>Tümü ›</Link>}
                </div>
              </div>
              <div className="mx-4 v2-card v2-list">{children}</div>
            </>
          )
          const Line = ({ name, sub, value, subColor }: { name: string; sub?: string; value: string; subColor?: string }) => (
            <div className="v2-line">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold truncate">{name}</div>
                {sub && <div className="text-[13px] truncate" style={{ color: subColor || 'var(--muted)' }}>{sub}</div>}
              </div>
              <div className="num text-[15px] font-semibold flex-shrink-0">{value}</div>
            </div>
          )
          const kalanAlacak = alacakList.slice(3)
          return (
            <>
              <div className="mx-4 mt-3 v2-chart-card">
                {(() => {
                  const net = varlik + projeNetTry - borc
                  const parts = [
                    { label: 'Nakit', value: nakit, color: '#1e3a5f' },
                    { label: 'Yatırım', value: yatirim, color: '#0f766e' },
                    { label: 'Alacak', value: alacak + Math.max(0, projeNetTry), color: '#7aa7a1' },
                  ]
                  const tot = parts.reduce((t, p2) => t + p2.value, 0) || 1
                  return (
                    <div className="flex items-center gap-4">
                      <Donut parts={parts}
                        center={<span className="num text-[22px] font-bold"><AnimatedNumber value={net} format={n => (n < 0 ? '−' : '') + short(n)} /></span>}
                        sub="net varlık" />
                      <div className="dn-legend">
                        {parts.map(p2 => (
                          <div key={p2.label} className="dn-legend-row">
                            <span className="dn-dot" style={{ background: p2.color }} />
                            <span className="flex-1" style={{ color: 'var(--muted)' }}>{p2.label}</span>
                            <span className="num font-semibold">{short(p2.value)}</span>
                          </div>
                        ))}
                        <div className="dn-legend-row" style={{ borderTop: '1px solid #efefea', paddingTop: 8 }}>
                          <span className="dn-dot" style={{ background: '#e3a08c' }} />
                          <span className="flex-1" style={{ color: 'var(--muted)' }}>Borç</span>
                          <span className="num font-semibold" style={{ color: '#9a3412' }}>−{short(borc)}</span>
                        </div>
                        {projeNetTry < 0 && (
                          <div className="dn-legend-row">
                            <span className="dn-dot" style={{ background: '#e8c3b5' }} />
                            <span className="flex-1" style={{ color: 'var(--muted)' }}>İşler (net)</span>
                            <span className="num font-semibold" style={{ color: '#9a3412' }}>−{short(-projeNetTry)}</span>
                          </div>
                        )}
                        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>Nakit varlığın %{Math.round(nakit / tot * 100)}'i</div>
                      </div>
                    </div>
                  )
                })()}
              </div>

              <Section title="Nakit" total={short(nakit)} href="/accounts">
                {nakitList.map(a => (
                  <Line key={a.id} name={a.name} value={short(a.tl)}
                    sub={a.type === 'vadeli' ? `${a.bank} · %${String(a.interest_rate ?? '').replace('.', ',')}${a.maturity_date ? ` · ${new Date(a.maturity_date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} vade` : ''}` : `${a.bank}${a.currency !== 'TRY' ? ` · ${fmt(a.balance, a.currency)}` : ''}`} />
                ))}
              </Section>

              <Section title="Yatırım" total={short(yatirim)} href="/investments">
                {investList.map(i => {
                  const kz = i.cost > 0 ? (i.value - i.cost) / i.cost * 100 : 0
                  return <Line key={i.id} name={i.name} value={short(i.value)} sub={i.type === 'fon' ? 'Fon' : `${kz >= 0 ? '+' : '−'}%${Math.abs(kz).toFixed(1).replace('.', ',')}`} subColor={i.type !== 'fon' && kz < 0 ? '#b42318' : undefined} />
                })}
              </Section>

              <Section title="Alacak" total={short(alacak)} color="#0f5f58" href="/debts">
                {alacakList.slice(0, 3).map(d => (
                  <Line key={d.id} name={d.person_name} value={short(d.tl)}
                    sub={`${d.description ? d.description + ' · ' : ''}${d.due_date ? new Date(d.due_date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) : 'tarih belirsiz'}`} />
                ))}
                {kalanAlacak.length > 0 && (
                  <Line name={`Diğer ${kalanAlacak.length} kişi`} value={short(kalanAlacak.reduce((s2, d) => s2 + d.tl, 0))}
                    sub={`${kalanAlacak.filter(d => d.due_date && new Date(d.due_date) < now).length} tanesi gecikmede`}
                    subColor={kalanAlacak.some(d => d.due_date && new Date(d.due_date) < now) ? '#b42318' : undefined} />
                )}
              </Section>

              {birikmis.length > 0 && (
                <Section title="Düzenli alacak" total={short(birikmis.reduce((s2, b) => s2 + toTry(b.ay * b.d.amount, b.d.currency), 0))} color="#0f5f58" href="/debts">
                  {birikmis.map(b => (
                    <Line key={b.d.id} name={b.d.person_name}
                      value={b.ay > 0 ? `${b.ay} ay · ${fmt(b.ay * b.d.amount, b.d.currency)}` : 'Güncel'}
                      sub={`Aylık ${fmt(b.d.amount, b.d.currency)} · her ayın ${b.d.expected_day || 1}'i · ${b.baslangic.toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' })}'den beri`}
                      subColor={b.gecmisAy > 0 ? '#b42318' : undefined} />
                  ))}
                </Section>
              )}

              {projeOzet.length > 0 && (
                <Section title="İşler" total={`${projeNetTry >= 0 ? '+' : '−'}${short(Math.abs(projeNetTry))}`} color={projeNetTry >= 0 ? '#0f5f58' : '#9a3412'} href="/projects">
                  {projeOzet.map(p2 => (
                    <Line key={p2.id} name={p2.name}
                      value={`${p2.net >= 0 ? '+' : '−'}${short(Math.abs(p2.net))}`}
                      sub={`Gelecek ${short(p2.gelecek)} · ödenecek ${short(p2.odenecek)}`}
                      subColor={p2.net < 0 ? '#9a3412' : undefined} />
                  ))}
                </Section>
              )}

              <div className="flex justify-between items-center px-5 pt-3">
                <h2 className="text-base font-bold m-0">Kredi kartları</h2>
                <div className="flex items-center gap-3">
                  {kartBorcu > 0 && <span className="num text-[15px] font-semibold" style={{ color: '#9a3412' }}>−{short(kartBorcu)}</span>}
                  <button onClick={() => setCardSheet({ card: null })} className="text-[13px] font-semibold" style={{ color: '#0f5f58', background: 'none', border: 'none', minHeight: 44, cursor: 'pointer' }}>+ Kart ekle</button>
                </div>
              </div>
              <div className="mx-4 v2-card v2-list">
                {kartlar.length === 0 && <div className="v2-line text-[14px]" style={{ color: 'var(--muted)' }}>Henüz kart yok</div>}
                {kartlar.map(({ key, card, info }) => (
                  <button key={key} onClick={() => setCardSheet({ card, plan: card ? undefined : info.plan })} className="v2-line w-full text-left"
                    style={{ cursor: 'pointer', color: 'inherit' }}>
                    <span className="min-w-0 block">
                      <span className="text-[15px] font-semibold truncate block">{card ? card.name : info.plan.name}</span>
                      <span className="text-[13px] truncate block" style={{ color: 'var(--muted)' }}>{info.dueDay} {info.ay} · {info.plan ? `her ay ${short(info.estimate)}` : 'varsayılan tutar yok'}</span>
                    </span>
                    <span className="text-right flex-shrink-0 flex items-center gap-2">
                      <span>
                        <span className="num text-[15px] font-semibold block">{short(info.paid ? info.amount : info.kalan)}</span>
                        <span className="text-[12px] block" style={{ color: info.paid ? '#0f5f58' : 'var(--muted)' }}>{info.paid ? '✓ ödendi' : info.tahmini ? 'varsayılan' : info.odenen > 0 ? 'kalan' : 'ekstre'}</span>
                      </span>
                      <span aria-hidden="true" style={{ color: 'var(--muted)' }}>›</span>
                    </span>
                  </button>
                ))}
              </div>
              {cardSheet && <CardSheet card={cardSheet.card} plan={cardSheet.plan} data={cardData} userId={userId} onClose={() => setCardSheet(null)} onSaved={reloadAll} />}

              {/* Kart borcu yukarıda; burada tekrar yazılmaz. Üstteki Borç = kartlar + bu bölüm */}
              <Section title={digerOdenecekTry > 0 ? 'Krediler ve firmalar' : 'Krediler'} total={`−${short(borc - kartBorcu)}`} color="#9a3412" href="/loans">
                {[...loans].sort((x, y) => toTry(y.remaining_amount || 0, y.currency) - toTry(x.remaining_amount || 0, x.currency)).map(l => (
                  <Line key={l.id} name={l.name} value={short(toTry(l.remaining_amount || 0, l.currency))}
                    sub={`Ayda ${short(toTry(l.monthly_payment, l.currency))}${l.end_date ? ` · ${new Date(l.end_date).toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' })} biter` : ''}`} />
                ))}
                {digerOdenecekTry > 0 && <Line name="Firmalara" value={short(digerOdenecekTry)} sub={odenecekler.filter(o => !o.projectId).map(o => o.name.replace(/ kalan$/, '')).join(', ')} />}
              </Section>

              <div className="grid grid-cols-2 gap-2 mx-4 mt-5">
                <Link href="/recurring" className="v2-link-card">Düzenli giderler ›</Link>
                <Link href="/projects" className="v2-link-card">Projeler ›</Link>
              </div>
            </>
          )
        })()}

        {/* ================= PLAN ================= */}
        {view === 'plan' && (() => {
          const short = (n: number) => { const a = Math.abs(n); return a >= 1e6 ? `₺${(a / 1e6).toFixed(2).replace('.', ',')}M` : `₺${Math.round(a / 1e3)}k` }
          const yilEki = (y: number) => ['a', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'][y % 10]
          const N = 24
          const series = Array.from({ length: N }, (_, i) => simPlan.series[i] ?? -1)
          const maxV = Math.max(1, ...series)
          const opts = [[0, 'Hiç'], [50000, '₺50k'], [100000, '₺100k'], [150000, '₺150k']] as const
          const idxOf = (d: string) => { const dt = new Date(d); return (dt.getFullYear() - currentMonth.year) * 12 + (dt.getMonth() + 1 - currentMonth.month) }
          return (
            <>
              <div className="mx-4 mt-3 v2-card p-[18px]">
                <div className="text-[13px]" style={{ color: 'var(--muted)' }}>Ayda ortalama ne kadar iş kârı?</div>
                <div className="grid grid-cols-4 gap-1.5 mt-2.5">
                  {opts.map(([v, l]) => (
                    <button key={v} onClick={() => setPlanGelir(v)} aria-pressed={planGelir === v}
                      className={`v2-chip${planGelir === v ? ' v2-chip-on' : ''}`}>{l}</button>
                  ))}
                </div>
                <div className="mt-[18px] text-[13px]" style={{ color: 'var(--muted)' }}>Paran yeter</div>
                <div className="num text-[34px] font-bold" style={{ color: simPlan.months !== null && simPlan.months <= 12 ? '#b42318' : 'var(--text)' }}>
                  {simPlan.months === null ? 'Tükenmiyor' : durationLabel(simPlan.months)}
                </div>
                <div className="text-sm" style={{ color: 'var(--muted)' }}>
                  {simPlan.endMonth ? `${monthLabel(simPlan.endMonth)}'${yilEki(simPlan.endMonth.year)} kadar` : `2 yıl sonra hâlâ ${short(series[N - 1])}`}
                </div>
                <BalanceChart key={planGelir} start={cashTry + investTry} series={simPlan.series} months={N}
                  compare={planGelir > 0 ? simZero.series : undefined}
                  startYear={currentMonth.year} startMonth={currentMonth.month} format={short}
                  targets={checkpoints.map(c => ({ i: idxOf(c.check_date) + 1, v: c.target_amount, ok: (c.actual_amount ?? simPlan.series[idxOf(c.check_date)] ?? 0) >= c.target_amount })).filter(t => t.i > 0)} />
                <div className="flex gap-4 text-[11px] mt-1" style={{ color: 'var(--muted)' }}>
                  <span><b style={{ color: '#0f766e' }}>━</b> bu senaryo</span>
                  {planGelir > 0 && <span><b style={{ color: '#9aa0aa' }}>┅</b> hiç iş gelmezse</span>}
                  {checkpoints.length > 0 && <span><b style={{ color: '#0f766e' }}>◇</b> kontrol noktası</span>}
                </div>
              </div>

              {(() => {
                const ayBasi = `${currentMonth.year}-${String(currentMonth.month).padStart(2, '0')}-01`
                const son = monthOffset(currentMonth, N - 1)
                const sonGun = `${son.year}-${String(son.month).padStart(2, '0')}-31`
                const tl = (d: DebtRecord) => toTry(d.amount, d.currency)
                const sum = (a: DebtRecord[]) => a.reduce((t, d) => t + tl(d), 0)
                const duzenli = allAlacak.filter(d => d.is_recurring && (d as any).in_forecast !== false)
                const disari = allAlacak.filter(d => d.is_recurring && (d as any).in_forecast === false)
                const tekDahil = allAlacak.filter(d => isGecikenAlacak(d) || (!d.is_recurring && d.due_date && d.due_date >= ayBasi && d.due_date <= sonGun))
                const tarihsiz = allAlacak.filter(d => !d.is_recurring && !d.due_date)
                const gecmis = allAlacak.filter(d => !d.is_recurring && d.due_date && d.due_date < ayBasi && !isGecikenAlacak(d))
                const gecmisGider = pastUnpaid.filter(p => !p.id.startsWith('past_one_')).reduce((t, p) => t + toTry(Math.max(0, p.amount - p.paidAmount), p.currency), 0)
                const sonra = allAlacak.filter(d => !d.is_recurring && d.due_date && d.due_date > sonGun)
                let tekGider = gecikenOdenecekTry
                const buAyFark = ayFarki(currentMonth.year, currentMonth.month)
                for (let i = 0; i < N; i++) { const m = monthOffset(currentMonth, i); tekGider += oneTimeForMonth(m.year, m.month) }
                const bitis = (d: DebtRecord) => { const e = (d as any).end_date as string | undefined; return e ? ` · ${new Date(e).toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' })}'e kadar` : '' }
                const isimler = (a: DebtRecord[]) => Array.from(new Set(a.map(d => d.person_name))).slice(0, 3).join(', ') + (new Set(a.map(d => d.person_name)).size > 3 ? '…' : '')
                const brut = netRate / (1 - num(simStopaj) / 100)
                const dahil: [string, string, string][] = [
                  ['Başlangıç parası', 'vadesiz, mevduat, fon, hisse, döviz', short(cashTry + investTry)],
                  ['Kredi ve düzenli giderler', 'bitenler bittiği ay düşer', `${short(monthlyObligation(currentMonth.year, currentMonth.month))}/ay`],
                  ...(tekGider > 0 ? [['Tek seferlik ödemeler', gecikenOdenecekTry > 0 ? `${short(gecikenOdenecekTry)} gecikmiş, bu ay sayılıyor` : '2 yıl içinde tarihi olanlar', short(tekGider)] as [string, string, string]] : []),
                  ...(Math.abs(buAyFark) >= 500 ? [['Bu ayın farkı', 'kart ekstresi gibi bu ay farklı girilenler', `${buAyFark > 0 ? '+' : '−'}${short(buAyFark)}`] as [string, string, string]] : []),
                  ...duzenli.map(d => [d.person_name, `her ay${bitis(d)}`, `+${short(tl(d))}/ay`] as [string, string, string]),
                  ...(tekDahil.length ? [['Tarihi belli alacaklar', isimler(tekDahil), `+${short(sum(tekDahil))}`] as [string, string, string]] : []),
                  ['Mevduat faizi', `her ay ${simRateDrop} puan düşer, en az %15`, `%${brut.toFixed(0)}`],
                  ...(fonTry > 0 ? [['Fon getirisi', `aylık %${simFonAylik}`, ''] as [string, string, string]] : []),
                  ...(planGelir > 0 ? [['Yeni iş kârı', 'yukarıda seçtiğin', `+${short(planGelir)}/ay`] as [string, string, string]] : []),
                ]
                const haric: [string, string, string][] = [
                  ...disari.map(d => [d.person_name, 'belirsiz, hesaba katılmıyor', `${short(tl(d))}/ay`] as [string, string, string]),
                  ...(tarihsiz.length ? [['Tarihi olmayan alacaklar', isimler(tarihsiz), short(sum(tarihsiz))] as [string, string, string]] : []),
                  ...(gecmis.length ? [['Vadesi geçmiş alacaklar', isimler(gecmis), short(sum(gecmis))] as [string, string, string]] : []),
                  ...(sonra.length ? [['2 yıldan sonraki alacaklar', isimler(sonra), short(sum(sonra))] as [string, string, string]] : []),
                  ...(gecmisGider > 0 ? [['Geçen aylardan ödenmemişler', 'Bugün\'de gecikmiş görünen düzenli giderler', short(gecmisGider)] as [string, string, string]] : []),
                  ...(planGelir === 0 ? [['Yeni iş', 'yukarıdan seçersen eklenir', ''] as [string, string, string]] : []),
                  ...(num(simInflation) === 0 ? [['Zam / enflasyon', 'giderler bugünkü gibi kalır', ''] as [string, string, string]] : []),
                ]
                const Row = ({ r, ok }: { r: [string, string, string]; ok: boolean }) => (
                  <div className="flex items-start gap-2.5 py-2">
                    <span className="v2-chk" style={{ background: ok ? '#e6f2f0' : '#f3f3f1', color: ok ? '#0f766e' : '#9aa0aa' }}>{ok ? '✓' : '–'}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold" style={{ color: ok ? 'var(--text)' : 'var(--muted)' }}>{r[0]}</div>
                      {r[1] && <div className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>{r[1]}</div>}
                    </div>
                    {r[2] && <div className="num text-[13px] font-semibold whitespace-nowrap" style={{ color: ok ? 'var(--text)' : '#9aa0aa', textDecoration: ok ? undefined : 'line-through' }}>{r[2]}</div>}
                  </div>
                )
                return (
                  <>
                    <div className="px-5 pt-6 pb-2">
                      <h2 className="text-base font-bold m-0">Hesapta ne var?</h2>
                      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>Grafik sadece yeşil tikli kalemlerle çiziliyor</div>
                    </div>
                    <div className="mx-4 v2-card px-4 py-2">
                      <div className="text-[11px] font-bold uppercase tracking-wide pt-2" style={{ color: '#0f766e' }}>Dahil</div>
                      {dahil.map(r => <Row key={'d' + r[0]} r={r} ok />)}
                      {haric.length > 0 && <>
                        <div className="text-[11px] font-bold uppercase tracking-wide pt-3 mt-1" style={{ color: '#9aa0aa', borderTop: '1px solid var(--border)' }}>Dahil değil</div>
                        {haric.map(r => <Row key={'h' + r[0]} r={r} ok={false} />)}
                      </>}
                    </div>
                  </>
                )
              })()}

              {checkpoints.length > 0 && (
                <>
                  <div className="px-5 pt-6 pb-2">
                    <h2 className="text-base font-bold m-0">Kontrol noktaları</h2>
                    <div className="text-[13px]" style={{ color: 'var(--muted)' }}>Bu tarihte en az bu kadar olmalı</div>
                  </div>
                  <div className="mx-4 v2-card v2-list">
                    {checkpoints.map(c => {
                      const i = idxOf(c.check_date)
                      const tahmin = i >= 0 && i < (simPlan.series?.length ?? 0) ? simPlan.series[i] : null
                      const gercek = c.actual_amount
                      const ok = (gercek ?? tahmin ?? 0) >= c.target_amount
                      return (
                        <div key={c.id} className="v2-line">
                          <div className="min-w-0">
                            <div className="text-[15px] font-semibold">{new Date(c.check_date).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</div>
                            <div className="text-[13px]" style={{ color: ok ? 'var(--muted)' : '#b42318' }}>
                              {gercek != null ? `Gerçek ${short(gercek)}` : tahmin != null ? (tahmin > 0 ? `Tahmin ${short(tahmin)}` : 'Bu senaryoda para bitmiş') : (c.note || '')}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>hedef</div>
                            <div className="num text-[15px] font-semibold">{short(c.target_amount)}</div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 mx-5 mt-7 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>Ayrıntılar</span>
                <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              </div>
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
            <div className="px-4 pb-4 reveal">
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
                  const negative = r.cumulative <= 0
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
            <div className="px-4 pb-4 reveal">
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
                  { label: 'Faiz düşüşü (puan/ay)', value: simRateDrop, set: setSimRateDrop, hint: 'brüt faiz, %15 taban' },
                  { label: 'Fon aylık getiri %', value: simFonAylik, set: setSimFonAylik, hint: `fon ${projAmt(fonTry)}` },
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

        {/* ===== CHART ===== */}
        <div className="mx-4 mt-4 glass p-4">
          <div className="text-xs font-bold mb-2" style={{ color: 'var(--text)' }}>Aylık Gider Trendi</div>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={chartData} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#8790a5' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 9, fill: '#8790a5' }} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : String(v)} />
              <Tooltip formatter={(v: number) => [fmt(v), 'Tutar']} contentStyle={{ borderRadius: 12, border: '1px solid var(--border)', fontSize: 12 }} />
              <Bar dataKey="tutar" fill="#1e3a5f" radius={[4, 4, 0, 0]} />
              <defs><linearGradient id="navyGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2b2d6e" /><stop offset="100%" stopColor="#4a4db0" /></linearGradient></defs>
            </BarChart>
          </ResponsiveContainer>
        </div>

            </>
          )
        })()}


        {/* ===== ALACAK ERTELEME MODALI ===== */}
        {erteleModal && (() => {
          const kapat = () => { setErteleModal(null); setErteleDate('') }
          const gun = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
          return (
            <Modal onClose={kapat} label="Alacağı ertele">
              <div className="modal-title">Alacağı ertele</div>
              <div className="flex justify-between items-baseline gap-3 mt-3">
                <span className="text-[16px] font-semibold truncate">{erteleModal.person_name}</span>
                <span className="num text-[16px] font-semibold flex-shrink-0">{fmt(erteleModal.amount, erteleModal.currency)}</span>
              </div>
              {erteleModal.due_date && <div className="text-[14px] mt-0.5" style={{ color: 'var(--muted)' }}>Şu anki vade: {gun(erteleModal.due_date)}</div>}

              <div className="text-[13px] font-medium mt-5 mb-2" style={{ color: 'var(--muted)' }}>Ne zamana?</div>
              <div className="grid grid-cols-2 gap-2">
                {erteleSecenek(erteleModal.due_date).map(([ad, tarih]) => {
                  const on = erteleDate === tarih
                  return (
                    <button key={ad} onClick={() => setErteleDate(tarih)} aria-pressed={on} className="rounded-xl text-left px-3 py-2"
                      style={{ minHeight: 54, cursor: 'pointer', background: on ? '#e3f1ef' : 'var(--bg2)', border: `1.5px solid ${on ? '#0f766e' : '#d9dbe0'}`, color: on ? '#0f5f58' : 'var(--text)' }}>
                      <span className="block text-[15px] font-semibold">{ad}</span>
                      <span className="block text-[13px]" style={{ color: on ? '#0f5f58' : 'var(--muted)' }}>{new Date(tarih + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    </button>
                  )
                })}
              </div>
              <label className="block mt-4">
                <span className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--muted)' }}>Ya da tarih seç</span>
                <input type="date" value={erteleDate} onChange={e => setErteleDate(e.target.value)} className="input" />
              </label>
              <div className="text-[13px] mt-2" style={{ color: 'var(--muted)' }}>Eski vade nota yazılır.</div>
              <div className="flex gap-3 mt-5">
                <button onClick={kapat} className="btn-outline flex-1">Vazgeç</button>
                <button onClick={handleErtele} disabled={erteleSaving || !erteleDate || erteleDate === erteleModal.due_date} className="btn-primary flex-1">
                  {erteleSaving ? 'Kaydediliyor...' : 'Ertele'}
                </button>
              </div>
            </Modal>
          )
        })()}

        {/* ===== PAY MODAL ===== */}
        {payModal && (
          <Modal onClose={() => { setPayModal(null); setPayAmount(''); setPayAccountId(null); setPayMethod('hesap'); setPayCardId(null) }}>
              <div className="modal-title mb-2">{payModal.overdue ? 'Geçmiş Ödemeyi Onayla' : 'Ödeme Yap'}</div>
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
                {([['hesap', 'Hesaptan', IconBank], ['kredi_karti', 'Kredi Kartı', IconCreditCard], ['nakit', 'Nakit', IconCash]] as const).filter(([v]) => v !== 'kredi_karti' || (!payModal.cardId && payModal.type !== 'kk_odeme')).map(([val, label, Icon]) => (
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
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} — {fmt(a.balance, a.currency)}{a.id === defaultAccountId() ? ' ★' : ''}</option>)}
                  </select>
                  {payAccountId === defaultAccountId()
                    ? <div className="text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>★ Varsayılan hesap</div>
                    : payAccountId && <button onClick={() => makeDefaultAccount(payAccountId)} className="text-[13px] font-semibold" style={{ color: '#0f5f58', background: 'none', border: 'none', padding: 0, minHeight: 40, cursor: 'pointer' }}>☆ Bunu varsayılan yap</button>}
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
            </Modal>
        )}

        {/* ===== UNDO CONFIRMATION MODAL ===== */}
        {undoConfirm && (
          <Modal onClose={() => setUndoConfirm(null)}>
              <div className="modal-title mb-2">Ödemeyi Geri Al</div>
              <div className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>{undoConfirm.name}</span>
                <span className="mono ml-2 font-bold">{fmt(undoConfirm.amount, undoConfirm.currency)}</span>
                <div className="mt-2 text-[12px]">Bu ödeme kaydını silmek istediğinize emin misiniz? Ödeme tekrar &quot;bekleyen&quot; durumuna dönecek.</div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setUndoConfirm(null)} className="btn-outline flex-1 py-3 text-sm">İptal</button>
                <button onClick={handleUndo} disabled={undoing}
                  className="flex-1 py-3 text-sm rounded-xl font-semibold"
                  style={{ background: 'rgba(229,72,77,0.1)', color: '#e5484d', border: '1px solid rgba(229,72,77,0.3)' }}>
                  {undoing ? 'Geri alınıyor...' : 'Geri Al'}
                </button>
              </div>
            </Modal>
        )}

        {/* ===== BU AYIN TUTARINI DÜZENLE ===== */}
        {amountModal && (
          <Modal onClose={() => setAmountModal(null)}>
              <div className="modal-title mb-2">{amountModal.name}</div>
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
            </Modal>
        )}
      </div>
    </div>
  )
}
