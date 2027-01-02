// Kredi kartı ↔ gider planı ilişkisi.
//
// Bir kart iki yerde duruyor: credit_cards (kart, ekstre, harcamalar) ve
// recurring_expenses içindeki 'kk_odeme' kalemi (her ayın tahmini tutarı).
// İkisi AYNI borçtur. Burada eşleştirilir ve her ay tek satır sayılır:
//   ayın tutarı = o ay için girilen tutar, yoksa aylık tahmin;
//   karta işlenen harcama bunu aşarsa harcama toplamı.
// Ekstre dönemi (period_year/month) son ödeme gününün düştüğü aydır.
import { supabase } from './supabase'

type CardLike = { id: number; name: string; bank: string; due_day?: number; statement_day?: number }
type ExpenseLike = { id: number; name: string; category: string; subcategory?: string | null; expense_type?: string }

const norm = (s: string) => (s || '').toLocaleLowerCase('tr').trim()

// gider id → kart. Önce kart adıyla, sonra bankayla eşleşir; bire bir.
export function linkCards<C extends CardLike>(cards: C[], expenses: ExpenseLike[]): Map<number, C> {
  const plans = expenses.filter(e => e.category === 'kk_odeme' && e.expense_type !== 'one_time')
  const sorted = [...cards].sort((a, b) => a.id - b.id)
  const map = new Map<number, C>()
  const used = new Set<number>()
  const pass = (key: (c: C) => string) => sorted.forEach(c => {
    const k = key(c)
    if (used.has(c.id) || k.length < 3) return
    const e = plans.find(p => !map.has(p.id) && norm(p.name).includes(k))
    if (e) { map.set(e.id, c); used.add(c.id) }
  })
  pass(c => norm(c.name))
  pass(c => norm(c.bank).split(/\s+/)[0] || '')
  return map
}

// Kartla yapılmış tekil harcama: nakit gider değil, kart borcunun parçası
export const isCardSpend = (e: { expense_type?: string; subcategory?: string | null }) =>
  e.expense_type === 'one_time' && e.subcategory === 'Kredi Kartı'

export const cardMonthAmount = (estimate: number, override?: number | null, stmtTotal?: number | null) =>
  Math.max(override ?? estimate, stmtTotal || 0)

// Harcama tarihine göre hangi ayın ödemesine girer
export function statementPeriod(card: { due_day?: number; statement_day?: number }, date: string) {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number)
  const cut = card.statement_day || 1, due = card.due_day || 10
  const shift = (d > cut ? 1 : 0) + (due <= cut ? 1 : 0)
  const t = new Date(y, m - 1 + shift, 1)
  return { year: t.getFullYear(), month: t.getMonth() + 1 }
}

const owner = (userId?: string | null) => (userId ? { user_id: userId } : {})

async function getOrCreateStatement(cardId: number, year: number, month: number, userId?: string | null) {
  const { data, error } = await supabase.from('credit_card_statements').select('*')
    .eq('card_id', cardId).eq('period_year', year).eq('period_month', month).limit(1)
  if (error) throw new Error(error.message)
  if (data?.[0]) return data[0]
  const res = await supabase.from('credit_card_statements').insert({
    card_id: cardId, period_year: year, period_month: month,
    total_amount: 0, minimum_payment: 0, is_paid: false, ...owner(userId),
  }).select().single()
  if (res.error || !res.data) throw new Error(res.error?.message || 'Ekstre oluşturulamadı')
  return res.data
}

export async function setStatementTotal(cardId: number, year: number, month: number, total: number, userId?: string | null) {
  const st = await getOrCreateStatement(cardId, year, month, userId)
  const { error } = await supabase.from('credit_card_statements').update({ total_amount: total }).eq('id', st.id)
  if (error) throw new Error(error.message)
}

type Spend = { transaction_date: string; description: string; category: string; amount: number; currency: string }

// Harcamayı karta işler ve ait olduğu dönemin toplamını artırır (TL karşılığı)
export async function addCardSpend(card: CardLike, tx: Spend, amountTry: number, userId?: string | null) {
  const p = statementPeriod(card, tx.transaction_date)
  const st = await getOrCreateStatement(card.id, p.year, p.month, userId)
  const ins = await supabase.from('credit_card_transactions').insert({ card_id: card.id, statement_id: st.id, ...tx, ...owner(userId) })
  if (ins.error) throw new Error(ins.error.message)
  const upd = await supabase.from('credit_card_statements').update({ total_amount: (Number(st.total_amount) || 0) + amountTry }).eq('id', st.id)
  if (upd.error) throw new Error(upd.error.message)
  return p
}

export async function adjustStatement(statementId: number | null | undefined, diff: number) {
  if (!statementId || !diff) return
  const { data } = await supabase.from('credit_card_statements').select('id,total_amount').eq('id', statementId).limit(1)
  if (!data?.[0]) return
  const { error } = await supabase.from('credit_card_statements')
    .update({ total_amount: Math.max(0, (Number(data[0].total_amount) || 0) + diff) }).eq('id', statementId)
  if (error) throw new Error(error.message)
}

// Alacak bir projeye bağlıysa tahsilatı projenin toplamına da yaz
export async function addProjectCollected(projectId: number | null | undefined, amountTry: number) {
  if (!projectId) return
  const { data } = await supabase.from('projects').select('id,collected').eq('id', projectId).limit(1)
  if (!data?.[0]) return
  const { error } = await supabase.from('projects').update({ collected: (Number(data[0].collected) || 0) + amountTry }).eq('id', projectId)
  if (error) throw new Error(error.message)
}

// Kartla yapılan bir ödeme geri alınırsa karttaki harcama da silinir
export async function removeCardSpendFor(rec: { notes?: string | null; amount?: number; paid_date?: string }, description: string, toTry: (a: number, c: string) => number) {
  const m = (rec.notes || '').match(/(?:^|\|)kk_(\d+)$/)
  if (!m) return
  const { data } = await supabase.from('credit_card_transactions').select('*')
    .eq('card_id', Number(m[1])).eq('description', description).eq('amount', rec.amount).eq('transaction_date', rec.paid_date).limit(1)
  const tx = data?.[0]
  if (!tx) return
  const { error } = await supabase.from('credit_card_transactions').delete().eq('id', tx.id)
  if (error) throw new Error(error.message)
  await adjustStatement(tx.statement_id, -toTry(Number(tx.amount) || 0, tx.currency))
}

// ── Kartın sıradaki ödemesi ────────────────────────────────────────────────
export type CardData = { cards: any[]; plans: any[]; ovr: any[]; stmts: any[]; pays: any[] }

// Son ödeme günü geçtiyse sıradaki ödeme gelecek aydadır
export function cardPeriod(dueDay: number, today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth() + (today.getDate() > dueDay ? 1 : 0), 1)
  return { y: d.getFullYear(), m: d.getMonth() + 1, ad: d.toLocaleDateString('tr-TR', { month: 'long' }) }
}

// card yoksa yalnızca düzenli gider olarak girilmiş kart (plan) hesaplanır
export function cardInfo(card: any | null, d: CardData, onlyPlan?: any) {
  const link = linkCards(d.cards, d.plans)
  const plan = onlyPlan || d.plans.find(p => card && link.get(p.id)?.id === card.id)
  const dueDay = card?.due_day || plan?.payment_day || 31
  const { y, m, ad } = cardPeriod(dueDay)
  const stmtAt = (yy: number, mm: number) => card && d.stmts.find(s => s.card_id === card.id && s.period_year === yy && s.period_month === mm)
  const next = new Date(y, m, 1)
  const stmt = stmtAt(y, m), nextStmt = stmtAt(next.getFullYear(), next.getMonth() + 1)
  const ovr = plan ? d.ovr.find(o => o.expense_id === plan.id && o.period_year === y && o.period_month === m) : null
  const estimate = Number(plan?.amount) || 0
  const amount = cardMonthAmount(estimate, ovr ? Number(ovr.amount) : null, stmt?.total_amount)
  const recs = d.pays.filter(p => p.period_year === y && p.period_month === m && ((plan && p.expense_id === plan.id) || (card && p.notes === `cc_${card.id}`)))
  const odenen = recs.reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const paid = recs.length > 0 ? odenen >= amount - 0.01 : stmt?.is_paid === true
  // Girilmiş bir rakam yoksa tutar varsayılandır
  const tahmini = !ovr && (Number(stmt?.total_amount) || 0) < estimate
  return { ay: ad, y, m, dueDay, plan, stmt, nextStmt, ovr, estimate, amount, odenen, paid, tahmini, kalan: paid ? 0 : Math.max(0, amount - odenen) }
}

// Kartlar + karta bağlanmamış kart giderleri, tek liste
export function cardRows(d: CardData) {
  const link = linkCards(d.cards, d.plans)
  return [
    ...d.cards.map(c => ({ key: `c${c.id}`, card: c, info: cardInfo(c, d) })),
    ...d.plans.filter(p => p.category === 'kk_odeme' && p.expense_type !== 'one_time' && !link.has(p.id))
      .map(p => ({ key: `p${p.id}`, card: null, info: cardInfo(null, d, p) })),
  ]
}
