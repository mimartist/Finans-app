import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendPushToAll } from '@/lib/push'
import { isActiveInMonth, isLoanPayment } from '@/lib/supabase'
import { linkCards, cardMonthAmount, isCardSpend } from '@/lib/cards'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

type Payment = {
  name: string
  amount: number
  currency: string
  day: number
  daysFromToday: number
}

const fmt = (n: number, cur = 'TRY') => {
  const symbols: Record<string, string> = { TRY: '₺', EUR: '€', USD: '$' }
  const sym = symbols[cur] || cur + ' '
  return `${sym}${Math.round(n).toLocaleString('tr-TR')}`
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function GET(request: Request) {
  // CRON_SECRET ayarliysa dogru Bearer token zorunlu (Vercel Cron bunu otomatik gonderir).
  // Ayarli degilse yalnizca Vercel Cron user-agent'ina izin ver (gecici geri uyumluluk).
  const authHeader = request.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  } else if (!request.headers.get('user-agent')?.includes('vercel-cron')) {
    return NextResponse.json({ error: 'Unauthorized (CRON_SECRET ayarlayin)' }, { status: 401 })
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_CHAT_ID
  const telegramConfigured = Boolean(botToken && chatId)
  const pushConfigured = Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
  if (!telegramConfigured && !pushConfigured) {
    return NextResponse.json({ error: 'Ne Telegram ne de Web Push (VAPID) yapılandırılmış' }, { status: 500 })
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  const supabase = createClient(supabaseUrl, supabaseKey)

  // Turkey is UTC+3 (no DST observed since 2016)
  const nowUtc = new Date()
  const tr = new Date(nowUtc.getTime() + 3 * 60 * 60 * 1000)
  const year = tr.getUTCFullYear()
  const month = tr.getUTCMonth() + 1 // 1-12
  const todayDay = tr.getUTCDate()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()

  // İkinci cron (öğlen 13:00 TR) "gün içi hatırlatma" modunda çalışır:
  // yalnızca hâlâ ödenmemiş (gecikmiş / günü bugün olan) kalemleri bildirir,
  // sabah zaten duyurulan "yaklaşan" ödemeleri tekrarlamaz.
  const isEveningRun = tr.getUTCHours() >= 12

  // Önceki ay (tek seferlik gider ödemelerini ay geçişinde de görebilmek için)
  const prevMonth = month === 1 ? 12 : month - 1
  const prevYear = month === 1 ? year - 1 : year

  // Fetch active recurring expenses, loans, credit cards, paid records for this month
  const [
    { data: recurring },
    { data: loans },
    { data: cards },
    { data: paidRecords },
    { data: statements },
    overridesRes,
    depositsRes,
  ] = await Promise.all([
    supabase.from('recurring_expenses').select('*').eq('is_active', true),
    supabase.from('loans').select('*').eq('is_active', true),
    supabase.from('credit_cards').select('*').eq('is_active', true),
    // Tek seferlik giderler önceki ayda ödenmiş olabilir (ödeme kaydı o aya
    // yazılır) — son 2 ayın kayıtlarını al ki ay geçişinde tekrar bildirilmesin
    supabase.from('recurring_payments').select('expense_id,loan_id,notes,period_year,period_month').eq('is_paid', true)
      .or(`and(period_year.eq.${year},period_month.eq.${month}),and(period_year.eq.${prevYear},period_month.eq.${prevMonth})`),
    supabase.from('credit_card_statements').select('card_id,total_amount,is_paid').eq('period_year', year).eq('period_month', month),
    // Aya özel tutarlar (ör. Garanti KK bu ay 200.000) — tablo yoksa sessizce boş geç
    supabase.from('recurring_expense_overrides').select('expense_id,amount').eq('period_year', year).eq('period_month', month),
    // Vadeli mevduatlar — vade dolduğunda yenileyip tutarı güncellemek için hatırlat
    supabase.from('accounts').select('name,balance,currency,maturity_date,maturity_value,interest_rate')
      .eq('is_active', true).eq('type', 'vadeli'),
  ])

  // Vadesi 3 gün içinde dolan veya vadesi geçmiş mevduatlar
  const todayTr = new Date(Date.UTC(year, month - 1, todayDay))
  const maturing = (depositsRes?.data || [])
    .filter((a: any) => a.maturity_date)
    .map((a: any) => {
      const d = new Date(a.maturity_date)
      const days = Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - todayTr.getTime()) / 86400000)
      return { ...a, days }
    })
    .filter((a: any) => a.days <= 3)
    .sort((a: any, b: any) => a.days - b.days)

  const overrides = overridesRes?.data || []
  const amountFor = (expenseId: number, baseAmount: number) => {
    const o = overrides.find((x: any) => x.expense_id === expenseId)
    return o ? Number(o.amount) : baseAmount
  }

  const paidRecent = paidRecords || []
  // Aylık yükümlülükler (kredi, düzenli gider, KK) YALNIZCA bu ayın kaydına bakar;
  // geçen ayın ödemesi bu ayki taksiti kapatmaz.
  const paid = paidRecent.filter((p: any) => p.period_year === year && p.period_month === month)
  const paidExpenseIds = new Set(paid.map((p: any) => p.expense_id).filter(Boolean))
  // Tek seferlik giderler için son 2 ayın kayıtları geçerli (ödeme kaydı gider ayına yazılır)
  const paidOnceExpenseIds = new Set(paidRecent.map((p: any) => p.expense_id).filter(Boolean))
  const isLoanPaid = (id: number) => paid.some((p: any) => isLoanPayment(p, id))
  const isCardPaid = (id: number) => paid.some((p: any) => p.notes === `cc_${id}`)

  const overdue: Payment[] = []
  const today: Payment[] = []
  const upcoming: Payment[] = []

  const add = (p: Payment) => {
    if (p.daysFromToday < 0) overdue.push(p)
    else if (p.daysFromToday === 0) today.push(p)
    else if (p.daysFromToday <= 3) upcoming.push(p)
  }

  // Odeme gunu ay sonundan buyukse ayin son gunune cek (31 -> 30/28)
  const clampDay = (day: number) => Math.min(day, daysInMonth)

  // Bu ay odenmisse ay sonunda yaklasan gelecek-ay taksitini de hatirlat
  const addMonthly = (name: string, amount: number, currency: string, day: number, paidThisMonth: boolean) => {
    const diff = clampDay(day) - todayDay
    if (!paidThisMonth) {
      add({ name, amount, currency, day, daysFromToday: diff })
    } else {
      const nextDiff = day + daysInMonth - todayDay
      if (nextDiff <= 3) add({ name, amount, currency, day, daysFromToday: nextDiff })
    }
  }

  // Kart ve onun 'kk_odeme' gideri aynı borç — tek kez bildirilir
  const cardOf = linkCards((cards || []) as any[], (recurring || []) as any[])
  const linkedCardIds = new Set(Array.from(cardOf.values()).map((c: any) => c.id))

  // Recurring expenses (exclude non-recurring / one_time for daily reminders)
  for (const r of (recurring || [])) {
    if (!r.payment_day && r.expense_type !== 'one_time') continue
    if (isCardSpend(r)) continue
    if (r.expense_type === 'one_time') {
      if (paidOnceExpenseIds.has(r.id)) continue
      if (r.expense_date) {
        const d = new Date(r.expense_date)
        const diffDays = Math.round((d.getTime() - new Date(`${year}-${String(month).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}`).getTime()) / 86400000)
        if (diffDays >= -30 && diffDays <= 7) {
          add({ name: r.name, amount: amountFor(r.id, r.amount), currency: r.currency, day: d.getDate(), daysFromToday: diffDays })
        }
      }
      continue
    }
    const card: any = cardOf.get(r.id)
    const stmt = card && (statements || []).find((s: any) => s.card_id === card.id)
    addMonthly(r.name, cardMonthAmount(amountFor(r.id, r.amount), null, stmt?.total_amount), r.currency, r.payment_day,
      paidExpenseIds.has(r.id) || (!!card && (!!stmt?.is_paid || isCardPaid(card.id))))
  }

  // Loans
  for (const l of (loans || [])) {
    if (!l.payment_day) continue
    // Henüz başlamamış veya bitmiş taksit planları hatırlatılmaz
    if (!isActiveInMonth(l.start_date, l.end_date, year, month)) continue
    addMonthly(l.name, l.monthly_payment, l.currency, l.payment_day, isLoanPaid(l.id))
  }

  // Credit cards (only with statements that aren't paid)
  for (const c of (cards || [])) {
    if (linkedCardIds.has(c.id)) continue
    const stmt = (statements || []).find((s: any) => s.card_id === c.id)
    if (!stmt || stmt.is_paid || !stmt.total_amount || isCardPaid(c.id)) continue
    const dueDay = c.due_day || 10
    add({ name: `${c.name} (KK)`, amount: stmt.total_amount, currency: c.currency || 'TRY', day: dueDay, daysFromToday: clampDay(dueDay) - todayDay })
  }

  if (isEveningRun) upcoming.length = 0

  const totalCount = overdue.length + today.length + upcoming.length
  if (totalCount === 0 && maturing.length === 0) {
    // Don't spam if nothing due
    return NextResponse.json({ sent: false, reason: isEveningRun ? 'Bekleyen ödeme yok — akşam hatırlatması atlandı' : 'No payments due' })
  }

  overdue.sort((a, b) => a.daysFromToday - b.daysFromToday)
  upcoming.sort((a, b) => a.daysFromToday - b.daysFromToday)

  // ── Telegram mesaji (HTML) ────────────────────────────────────────────────
  const line = (p: Payment) => `• ${escapeHtml(p.name)} — <b>${fmt(p.amount, p.currency)}</b>`
  const parts: string[] = []
  const dateStr = tr.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' })
  if (isEveningRun) {
    parts.push(`⏰ <b>Hatırlatma</b> — gün bitmeden bekleyen ödemeler  <i>${dateStr}</i>`)
  } else {
    parts.push(`🌅 <b>Günaydın!</b>  <i>${dateStr}</i>`)
  }

  if (overdue.length) {
    parts.push('')
    parts.push(`⚠️ <b>Gecikmiş (${overdue.length})</b>`)
    overdue.forEach(p => parts.push(line(p) + `  <i>${Math.abs(p.daysFromToday)} gün geçti</i>`))
  }
  if (today.length) {
    parts.push('')
    parts.push(`📅 <b>Bugün (${today.length})</b>`)
    today.forEach(p => parts.push(line(p)))
  }
  if (upcoming.length) {
    parts.push('')
    parts.push(`🔜 <b>Yaklaşan (3 gün)</b>`)
    upcoming.forEach(p => parts.push(line(p) + `  <i>${p.daysFromToday} gün sonra</i>`))
  }

  if (maturing.length) {
    parts.push('')
    parts.push(`🏦 <b>Mevduat Vadesi</b>`)
    maturing.forEach((a: any) => {
      const ne = a.days < 0 ? `${Math.abs(a.days)} gün önce doldu` : a.days === 0 ? 'bugün doluyor' : `${a.days} gün sonra doluyor`
      const getiri = a.maturity_value ? ` · getiri <b>${fmt(a.maturity_value - a.balance, a.currency)}</b>` : ''
      parts.push(`• ${escapeHtml(a.name)} — ${fmt(a.balance, a.currency)}${getiri}  <i>${ne}</i>`)
    })
    parts.push('<i>Yenileyince yeni vade ve tutarı uygulamadan güncelle.</i>')
  }

  // Totals (TRY only for simplicity)
  const totalTry = [...overdue, ...today].filter(p => p.currency === 'TRY').reduce((s, p) => s + p.amount, 0)
  if (totalTry > 0) {
    parts.push('')
    parts.push(`<b>Bugüne kadar toplam:</b> ${fmt(totalTry)}`)
  }

  const text = parts.join('\n')

  // ── Web Push mesaji (duz metin, kisa) ─────────────────────────────────────
  const pushTitleBits: string[] = []
  if (overdue.length) pushTitleBits.push(`${overdue.length} gecikmiş`)
  if (today.length) pushTitleBits.push(`${today.length} bugün`)
  if (upcoming.length) pushTitleBits.push(`${upcoming.length} yaklaşan`)
  if (maturing.length) pushTitleBits.push(`${maturing.length} mevduat vadesi`)
  const pushLines = [...overdue, ...today, ...upcoming]
    .slice(0, 5)
    .map(p => {
      const when = p.daysFromToday < 0 ? `${Math.abs(p.daysFromToday)} gün gecikti` : p.daysFromToday === 0 ? 'bugün' : `${p.daysFromToday} gün sonra`
      return `${p.name}: ${fmt(p.amount, p.currency)} (${when})`
    })
  if (totalCount > 5) pushLines.push(`… ve ${totalCount - 5} ödeme daha`)
  maturing.forEach((a: any) => {
    const ne = a.days < 0 ? `${Math.abs(a.days)} gün önce doldu` : a.days === 0 ? 'bugün doluyor' : `${a.days} gün sonra doluyor`
    pushLines.push(`🏦 ${a.name} vadesi ${ne} — yenileyip güncelle`)
  })

  const results: Record<string, any> = {
    counts: { overdue: overdue.length, today: today.length, upcoming: upcoming.length },
  }

  // ── Kanallara gonder ──────────────────────────────────────────────────────
  if (telegramConfigured) {
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      })
      const tgJson = await tgRes.json()
      results.telegram = tgJson.ok ? 'sent' : tgJson
      if (!tgJson.ok) console.error('Telegram send failed:', tgJson)
    } catch (err: any) {
      results.telegram = { error: err?.message }
      console.error('Telegram send failed:', err)
    }
  }

  if (pushConfigured) {
    results.push = await sendPushToAll({
      title: totalCount === 0
        ? `🏦 Mevduat vadesi: ${maturing.length} hesap`
        : isEveningRun
          ? `⏰ Hâlâ ödenmemiş: ${pushTitleBits.join(', ')}`
          : `💰 Ödeme hatırlatması: ${pushTitleBits.join(', ')}`,
      body: pushLines.join('\n'),
      url: '/',
      tag: isEveningRun ? 'finans-evening' : 'finans-daily',
    })
  }

  const anySent = results.telegram === 'sent' || (results.push?.sent ?? 0) > 0
  return NextResponse.json({ sent: anySent, ...results })
}
