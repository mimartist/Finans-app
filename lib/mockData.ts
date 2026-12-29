// Tasarım/test modu verisi (NEXT_PUBLIC_MOCK_DB=true). Gerçek kullanımın
// yapısına ve büyüklüklerine benzer, Aralık 2026 sonu durumunu yansıtır.
// Gerçek veritabanıyla bağı yoktur; değiştirmek ekranları etkiler, canlıyı değil.

const ext = { is_active: true, user_id: null, updated_at: '2026-12-28T10:00:00Z' }

const accounts = [
  { id: 1, name: 'Ana Hesap', bank: 'Garanti', type: 'vadesiz', currency: 'TRY', balance: 222000 },
  { id: 2, name: 'Vadeli Mevduat', bank: 'Garanti', type: 'vadeli', currency: 'TRY', balance: 2500000, maturity_date: '2027-02-03', maturity_value: 2581016, interest_rate: 38.75, notes: '37 gün · brüt %38,75' },
  { id: 3, name: 'Vadesiz EUR', bank: 'Garanti', type: 'vadesiz', currency: 'EUR', balance: 511 },
  { id: 4, name: 'Revolut', bank: 'Revolut', type: 'vadesiz', currency: 'EUR', balance: 3920 },
  { id: 5, name: 'Sparkasse', bank: 'Sparkasse', type: 'vadesiz', currency: 'EUR', balance: 236 },
  { id: 6, name: 'N26', bank: 'N26', type: 'vadesiz', currency: 'EUR', balance: 0 },
  { id: 7, name: 'Denizbank Vadesiz', bank: 'Denizbank', type: 'vadesiz', currency: 'TRY', balance: 0 },
  { id: 8, name: 'Nakit (Evde)', bank: 'Nakit', type: 'vadesiz', currency: 'TRY', balance: 25000 },
].map(a => ({ notes: null, maturity_date: null, maturity_value: null, interest_rate: null, ...a, ...ext }))

const loans = [
  { id: 1, name: 'Volvo EX40 Taşıt Kredisi', bank: 'Denizbank', type: 'tasit', original_amount: 1550000, remaining_amount: 1506643.59, monthly_payment: 95924.66, payment_day: 23, total_installments: 24, paid_installments: 1, interest_rate: 3.23, start_date: '2026-12-23', end_date: '2028-11-23' },
  { id: 2, name: 'Yalova Yapı', bank: 'EgeYapı', type: 'konut', original_amount: 4165715, remaining_amount: 231456, monthly_payment: 115728, payment_day: 29, total_installments: 18, paid_installments: 16, interest_rate: 0, start_date: '2026-08-01', end_date: '2027-02-28' },
  { id: 3, name: 'Yalova Arsa', bank: 'EgeYapı', type: 'konut', original_amount: 270364, remaining_amount: 67591, monthly_payment: 67591, payment_day: 30, total_installments: 4, paid_installments: 3, interest_rate: 0, start_date: '2026-10-01', end_date: '2027-01-31' },
  { id: 4, name: 'Yalova Balon Ödeme', bank: 'EgeYapı', type: 'konut', original_amount: 504900, remaining_amount: 504900, monthly_payment: 168300, payment_day: 30, total_installments: 3, paid_installments: 0, interest_rate: 0, start_date: '2027-02-01', end_date: '2027-04-30' },
  { id: 5, name: 'Nuhoğlu Konut Kredisi', bank: 'Ziraat', type: 'konut', original_amount: 455000, remaining_amount: 258170.43, monthly_payment: 4845.68, payment_day: 10, total_installments: 144, paid_installments: 77, interest_rate: 0.64, start_date: '2020-07-10', end_date: '2032-06-10' },
].map(l => ({ currency: 'TRY', notes: null, collateral: null, ...l, ...ext }))

const projects = [
  { id: 1, name: 'İnfosec M-01 Mimari hizmet', contract_amount: 650000, collected: 390000 },
  { id: 2, name: 'İnfosec M-02 Faz 1 tadilat', contract_amount: 1107456.07, collected: 1328947.28 },
  { id: 3, name: 'İnfosec M-03 Faz 2 cam/zemin/armatür/perde', contract_amount: 2021655.84, collected: 2425987.01 },
  { id: 4, name: 'İnfosec M-04 Özel imalat mobilya', contract_amount: 2218501.4, collected: 2662201.68 },
  { id: 5, name: 'İnfosec M-05 Akustik', contract_amount: 77150, collected: 92580 },
  { id: 6, name: 'İnfosec M-06 Bitki ve peyzaj', contract_amount: 220000, collected: 264000 },
  { id: 7, name: 'İnfosec M-07 FM200', contract_amount: 85302.6, collected: 102363.12 },
].map(p => ({ client: 'İnfosec', vat_rate: 20, status: 'devam', start_date: '2026-10-07', end_date: '2026-12-31', notes: null, user_id: null, created_at: '2026-11-20T00:00:00Z', ...p }))

// [ad, kategori, tutar, gün, tür, tarih, ödenen, proje, kdv]
const E: [string, string, number, number, string, string | null, number, number | null, number | null][] = [
  ['Garanti Kredi Kartı', 'kk_odeme', 150000, 14, 'recurring', null, 0, null, null],
  ['Denizbank Kredi Kartı', 'kk_odeme', 15000, 25, 'recurring', null, 0, null, null],
  ['Aidat (Nuhoğlu)', 'aidat', 11000, 10, 'recurring', null, 0, null, null],
  ['SGK', 'sgk', 9000, 30, 'recurring', null, 0, null, null],
  ['Avcılar Daire Kredisi', 'kredi_odeme', 6750, 20, 'recurring', null, 0, null, null],
  ['Diğer Faturalar (cep, internet, elektrik)', 'diger', 6000, 15, 'recurring', null, 0, null, null],
  ['Muhasebe', 'muhasebe', 3250, 1, 'recurring', null, 3250, null, null],
  ['Muhtasar Vergi', 'vergi', 1000, 26, 'recurring', null, 1000, null, null],
  ['İnfosec — BYD/Yasemin (1. ödeme)', 'tamir_tadilat', 240000, 21, 'one_time', '2026-10-21', 240000, 2, 20],
  ['İnfosec — Sude/Uğur Hançer (avans)', 'tamir_tadilat', 240000, 21, 'one_time', '2026-10-21', 240000, 2, 20],
  ['İnfosec — Taner Özüş perde (avans)', 'ev_esya', 560000, 9, 'one_time', '2026-11-09', 560000, 3, 10],
  ['İnfosec — Hamdi/Yıldız mobilya (avans)', 'ev_esya', 1020000, 12, 'one_time', '2026-11-12', 1020000, 4, 15],
  ['İnfosec — Fenix FM200', 'tamir_tadilat', 102918, 16, 'one_time', '2026-11-16', 102918, 7, 20],
  ['İnfosec — Taner Özüş perde kalan', 'ev_esya', 375000, 1, 'one_time', '2026-12-01', 375000, 3, 10],
  ['İnfosec — Modül Panel zemin kalan', 'tamir_tadilat', 229344, 10, 'one_time', '2026-12-10', 229344, 3, 20],
  ['İnfosec — Yüksel Artuk (Aralık maaş)', 'personel', 100000, 15, 'one_time', '2026-12-15', 100000, 1, 0],
  ['İnfosec — Peyzaj tedarikçi', 'ev_esya', 180000, 31, 'one_time', '2026-12-31', 180000, 6, 20],
  ['İnfosec — Hamdi/Yıldız mobilya kalan', 'ev_esya', 979000, 31, 'one_time', '2026-12-31', 300000, 4, 15],
  ['İnfosec — Sude/Uğur Hançer kalan', 'tamir_tadilat', 405000, 31, 'one_time', '2026-12-31', 0, 2, 20],
]
const recurring_expenses = E.map(([name, category, amount, payment_day, expense_type, expense_date, , project_id, vat_rate], i) => ({
  id: i + 1, name, category, amount, payment_day, expense_type, expense_date, project_id, vat_rate,
  currency: 'TRY', is_variable: category === 'kk_odeme', remind_days_before: 3, end_date: null, subcategory: null, ...ext,
}))

let pid = 1
const recurring_payments: any[] = []
E.forEach(([, , , , type, date, paid], i) => {
  if (!paid) return
  const d = date ? new Date(date) : new Date('2026-12-01')
  recurring_payments.push({ id: pid++, expense_id: i + 1, loan_id: null, period_year: d.getFullYear(), period_month: d.getMonth() + 1, amount: paid, is_paid: true, paid_date: (date || '2026-12-01'), notes: 'nakit', account_id: null, user_id: null })
})
// Geçmiş aylar (Haz–Kas) düzenli giderler ve krediler ödenmiş; Aralık'ta krediler ödendi,
// bazı düzenli giderler bekliyor (gerçek durumdaki gibi)
for (let m = 6; m <= 12; m++) {
  E.forEach(([, , amount, , type], i) => {
    if (type !== 'recurring' || m === 12) return
    recurring_payments.push({ id: pid++, expense_id: i + 1, loan_id: null, period_year: 2026, period_month: m, amount, is_paid: true, paid_date: `2026-${String(m).padStart(2, '0')}-10`, notes: 'nakit', account_id: null, user_id: null })
  })
  for (const l of loans.filter(l => l.start_date.slice(0, 7) <= `2026-${String(m).padStart(2, '0')}` && l.end_date.slice(0, 7) >= `2026-${String(m).padStart(2, '0')}`)) {
    recurring_payments.push({ id: pid++, expense_id: null, loan_id: l.id, period_year: 2026, period_month: m, amount: l.monthly_payment, is_paid: true, paid_date: `2026-${String(m).padStart(2, '0')}-${l.payment_day}`, notes: `loan_${l.id}`, account_id: null, user_id: null })
  }
}

const recurring_expense_overrides = [
  { id: 1, expense_id: 1, period_year: 2027, period_month: 1, amount: 262000, note: 'Ekstre 262.000 · son ödeme 13.01', user_id: null },
]

const D: [string, string | null, number, string, string | null, boolean, boolean][] = [
  ['İnfosec', 'Kapanış hakedişi', 343616.14, 'TRY', '2026-12-31', false, false],
  ['İnfosec', 'Mimari hizmet — kalan', 390000, 'TRY', '2026-12-31', false, false],
  ['Mimar Ümit abi', '3 iş için', 400000, 'TRY', null, false, false],
  ['Asil Sitesi Proje', '100k + 100k ilave iş', 200000, 'TRY', '2027-01-31', false, false],
  ['Davut Kangal', 'Verilen borç', 15000, 'TRY', null, false, false],
  ['Zülal', 'Ay sonunda dönecek', 7500, 'TRY', '2026-11-30', false, false],
  ['Zanzibar Projesi', 'Kalan bakiye', 1000, 'EUR', '2026-06-30', false, false],
  ['Mimosso UG', 'Verilen borç', 400, 'EUR', null, false, false],
  ['Kira yardımı', 'Aylık', 20000, 'TRY', null, true, false],
  ['Mimosso', 'Aylık maaş', 1000, 'EUR', null, true, false],
  ['İnfosec', 'Faz 2 halı/aydınlatma/perde', 970394.81, 'TRY', '2026-11-27', false, true],
]
const debt_records = D.map(([person_name, description, amount, currency, due_date, is_recurring, is_settled], i) => ({
  id: i + 1, person_name, description, amount, currency, due_date, is_recurring, is_settled, type: 'alacak',
  transaction_date: person_name === 'Mimosso' ? '2026-09-01' : '2026-11-20', notes: null, frequency: is_recurring ? 'monthly' : null, expected_day: is_recurring ? 20 : null,
  total_amount: null, paid_amount: null, vat_rate: person_name === 'İnfosec' ? 20 : null, project_id: person_name === 'İnfosec' ? 1 : null, user_id: null,
}))

const debt_transactions = [
  [2, 390000, '2026-10-07', 'Mimari %50'],
  [2, 797068, '2026-10-16', 'Faz 1 avansı'],
  [2, 1455592.2, '2026-11-03', 'Faz 2 avansı'],
  [2, 2181309.63, '2026-11-10', 'Mobilya/akustik/peyzaj/FM200'],
  [11, 1068796, '2026-11-27', 'Faz 2 kalan + tabela + FM200'],
  [2, 223257, '2026-12-15', 'Faz 1 kalan'],
  [2, 1245817, '2026-12-21', 'Mobilya + akustik + peyzaj'],
  [10, 1000, '2026-09-22', 'Eylül maaşı'],
].map(([debt_id, amount, transaction_date, notes], i) => ({ id: i + 1, debt_id, amount, transaction_date, notes, type: 'tahsilat', currency: debt_id === 10 ? 'EUR' : 'TRY', user_id: null, created_at: transaction_date }))

const investments = [
  { id: 1, name: 'Tapdı Oksijen (TNZTP)', type: 'hisse', symbol: 'TNZTP', quantity: 7000.162, avg_cost: 29.49, currency: 'TRY', platform: 'Borsa İstanbul' },
  { id: 2, name: 'GPY 1. Para Piyasası Fonu (GTL)', type: 'fon', symbol: 'GTL', quantity: 1, avg_cost: 1500000, currency: 'TRY', platform: 'Garanti' },
].map(x => ({ ...x, ...ext }))
const investment_snapshots = [
  { id: 1, investment_id: 1, snapshot_date: '2026-12-28', price: 19.29, total_value: 135033.12, total_value_try: 135033.12, user_id: null },
  { id: 2, investment_id: 2, snapshot_date: '2026-12-28', price: 1500000, total_value: 1500000, total_value_try: 1500000, user_id: null },
]

const credit_cards = [
  { id: 1, name: 'Miles&Smiles Platinum', bank: 'Garanti', card_type: 'kredi', limit_amount: 316000, statement_day: 4, due_day: 14 },
  { id: 2, name: 'Denizbank Bonus', bank: 'Denizbank', card_type: 'kredi', limit_amount: 60000, statement_day: 15, due_day: 25 },
].map(c => ({ ...c, ...ext }))
const credit_card_statements = [
  { id: 1, card_id: 1, period_year: 2027, period_month: 1, total_amount: 262000, minimum_payment: 104800, due_date: '2027-01-13', is_paid: false, paid_amount: 0, user_id: null },
  { id: 2, card_id: 1, period_year: 2026, period_month: 12, total_amount: 141250, minimum_payment: 56500, due_date: '2026-12-14', is_paid: true, paid_amount: 141250, user_id: null },
]
const credit_card_transactions = [
  ['2026-12-05', 'YEMEKPAY *Y. RESTORAN', 'yemek', 629], ['2026-12-06', 'CAFFE NERO', 'kahve', 410], ['2026-12-08', 'APPLE.COM/BILL', 'abonelik', 1499.99],
  ['2026-12-10', 'VOLTRUN', 'sarj', 455.65], ['2026-12-12', 'MASSIMO DUTTI', 'giyim', 5005], ['2026-12-15', 'EX40 PPF', 'arac', 120000],
].map(([transaction_date, description, category, amount], i) => ({ id: i + 1, card_id: 1, statement_id: 1, transaction_date, description, category, amount, currency: 'TRY', user_id: null, created_at: transaction_date }))

const exchange_rates = [{ id: 1, date: '2026-12-28', usd_try: 47.6, eur_try: 55.9, btc_usd: 98000, eth_usd: 3400, gold_try: 5900 }]

const checkpoints = [
  ['2027-03-31', 2050000, 'Araç alındı, Şubat Yalova balonu geçti'],
  ['2027-06-30', 1150000, 'Yalova planları bitti'],
  ['2027-09-30', 370000, null],
  ['2027-12-31', 0, 'KRİTİK: ek iş yoksa para Kasım 2027\'de biter'],
].map(([check_date, target_amount, note], i) => ({ id: i + 1, check_date, target_amount, note, actual_amount: null, actual_date: null, user_id: null }))

export const mockTables: Record<string, any[]> = {
  accounts, loans, projects, recurring_expenses, recurring_payments, recurring_expense_overrides,
  debt_records, debt_transactions, investments, investment_snapshots, credit_cards,
  credit_card_statements, credit_card_transactions, exchange_rates, checkpoints, push_subscriptions: [],
}
