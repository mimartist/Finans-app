// Yerel tasarım/test modu için bellek içi sahte Supabase istemcisi.
// NEXT_PUBLIC_MOCK_DB=true iken lib/supabase.ts bunu kullanır: veri
// lib/mockData.ts'ten gelir, yazma işlemleri sayfa açık kaldığı sürece
// bellekte tutulur. Gerçek veritabanına hiçbir istek gitmez.
import { mockTables } from './mockData'

type Row = Record<string, any>
type Result = { data: any; error: any; count?: number | null }

const store: Record<string, Row[]> = JSON.parse(JSON.stringify(mockTables))
const nextId: Record<string, number> = {}
for (const [t, rows] of Object.entries(store)) {
  nextId[t] = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1
}

// "debt_records(person_name, ...)" → debt_id ile bağlanan tablo
const FK: Record<string, string> = {
  debt_records: 'debt_id',
  investments: 'investment_id',
  recurring_expenses: 'expense_id',
  loans: 'loan_id',
  credit_cards: 'card_id',
  accounts: 'account_id',
  projects: 'project_id',
}

function get(row: Row, path: string) {
  return path.split('.').reduce((v: any, k) => (v == null ? undefined : v[k]), row)
}

function parseSelect(sel: string) {
  const joins: { table: string; inner: boolean }[] = []
  const re = /([a-z_]+)(!inner)?\s*\(/g
  let m
  while ((m = re.exec(sel))) joins.push({ table: m[1], inner: !!m[2] })
  return joins
}

class Query implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = []
  private sorts: { col: string; asc: boolean }[] = []
  private lim: number | null = null
  private mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
  private payload: any = null
  private sel = '*'
  private one: 'single' | 'maybe' | null = null
  private returning = false
  private conflict: string[] = []

  constructor(private table: string) {
    if (!store[table]) store[table] = []
    if (!nextId[table]) nextId[table] = 1
  }

  select(cols = '*') { if (this.mode === 'select') this.sel = cols; else this.returning = true; return this }
  insert(p: any) { this.mode = 'insert'; this.payload = p; return this }
  upsert(p: any, o?: { onConflict?: string }) { this.conflict = o?.onConflict?.split(',') || ['id']; this.mode = 'upsert'; this.payload = p; return this }
  update(p: any) { this.mode = 'update'; this.payload = p; return this }
  delete() { this.mode = 'delete'; return this }

  eq(c: string, v: any) { this.filters.push(r => get(r, c) == v || (v === null && get(r, c) == null)); return this }
  neq(c: string, v: any) { this.filters.push(r => get(r, c) != v); return this }
  gt(c: string, v: any) { this.filters.push(r => get(r, c) > v); return this }
  gte(c: string, v: any) { this.filters.push(r => get(r, c) >= v); return this }
  lt(c: string, v: any) { this.filters.push(r => get(r, c) < v); return this }
  lte(c: string, v: any) { this.filters.push(r => get(r, c) <= v); return this }
  is(c: string, v: any) { this.filters.push(r => (get(r, c) ?? null) === v); return this }
  in(c: string, vs: any[]) { this.filters.push(r => vs.includes(get(r, c))); return this }
  like(c: string, p: string) { const re = new RegExp('^' + p.replace(/%/g, '.*') + '$'); this.filters.push(r => re.test(String(get(r, c) ?? ''))); return this }
  ilike(c: string, p: string) { const re = new RegExp('^' + p.replace(/%/g, '.*') + '$', 'i'); this.filters.push(r => re.test(String(get(r, c) ?? ''))); return this }
  match(o: Row) { for (const [k, v] of Object.entries(o)) this.eq(k, v); return this }
  not(c: string, op: string, v: any) { this.filters.push(r => !(op === 'is' ? (get(r, c) ?? null) === v : get(r, c) == v)); return this }
  or(_expr: string) { return this } // yalnızca sunucu tarafı cron'da kullanılıyor
  order(c: string, o?: { ascending?: boolean }) { this.sorts.push({ col: c, asc: o?.ascending !== false }); return this }
  limit(n: number) { this.lim = n; return this }
  range(a: number, b: number) { this.lim = b - a + 1; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }

  private withJoins(rows: Row[]) {
    const joins = parseSelect(this.sel)
    if (!joins.length) return rows
    return rows
      .map(r => {
        const o = { ...r }
        for (const j of joins) {
          const fk = FK[j.table]
          o[j.table] = (store[j.table] || []).find(x => x.id === r[fk]) || null
        }
        return o
      })
      .filter(o => joins.every(j => !j.inner || o[j.table]))
  }

  private run(): Result {
    const rows = store[this.table]
    if (this.mode === 'insert' || this.mode === 'upsert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p: Row) => {
        const old = this.mode === 'upsert' && rows.find(r => this.conflict.every(c => r[c] != null && r[c] == p[c]))
        if (old) return Object.assign(old, p)
        const row = { id: nextId[this.table]++, created_at: new Date().toISOString(), ...p }
        rows.push(row)
        return row
      })
      return this.shape(list)
    }
    let matched = this.mode === 'select' ? this.withJoins(rows) : rows
    matched = matched.filter(r => this.filters.every(f => f(r)))
    if (this.mode === 'update') {
      matched.forEach(r => Object.assign(r, this.payload))
      return this.shape(matched)
    }
    if (this.mode === 'delete') {
      store[this.table] = rows.filter(r => !matched.includes(r))
      return this.shape(matched)
    }
    for (const s of [...this.sorts].reverse()) {
      matched = [...matched].sort((a, b) => {
        const x = get(a, s.col), y = get(b, s.col)
        if (x == y) return 0
        if (x == null) return 1
        if (y == null) return -1
        return (x < y ? -1 : 1) * (s.asc ? 1 : -1)
      })
    }
    if (this.lim != null) matched = matched.slice(0, this.lim)
    return this.shape(matched)
  }

  private shape(list: Row[]): Result {
    const copy = JSON.parse(JSON.stringify(list))
    if (this.one) {
      if (!copy.length) return { data: null, error: this.one === 'single' ? { message: 'not found', code: 'PGRST116' } : null }
      return { data: copy[0], error: null }
    }
    if (this.mode !== 'select' && !this.returning) return { data: null, error: null }
    return { data: copy, error: null, count: copy.length }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: any) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.run()).then(ok, bad)
  }
}

const user = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'demo@example.com',
  user_metadata: { full_name: 'Atakan', avatar_url: '' },
}
const session = { user, access_token: 'mock', refresh_token: 'mock', expires_at: 9999999999 }

export function createMockClient(): any {
  return {
    from: (t: string) => new Query(t),
    rpc: async () => ({ data: null, error: null }),
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user }, error: null }),
      onAuthStateChange: (cb: (e: string, s: any) => void) => {
        setTimeout(() => cb('SIGNED_IN', session), 0)
        return { data: { subscription: { unsubscribe() {} } } }
      },
      signInWithPassword: async () => ({ data: { session, user }, error: null }),
      signInWithOAuth: async () => ({ data: {}, error: null }),
      signUp: async () => ({ data: { session, user }, error: null }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async (p: any) => { Object.assign(user, { user_metadata: { ...(user as any).user_metadata, ...p?.data } }); return { data: { user }, error: null } },
    },
  }
}
