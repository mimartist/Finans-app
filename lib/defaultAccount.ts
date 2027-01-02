import { supabase } from './supabase'
import type { Account } from './supabase'

// Ödemelerde önce gelecek hesap. Kullanıcı profilinde saklanır: telefon ve
// bilgisayarda aynı kalır, veritabanında ek kolon gerektirmez.
const KEY = 'default_account_id'

export const readDefaultAccount = (user: any): number | null => Number(user?.user_metadata?.[KEY]) || null

export async function saveDefaultAccount(id: number): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ data: { [KEY]: id } })
  return error ? error.message : null
}

// Seçim yoksa (ya da hesap silindiyse): Garanti "Ana Hesap", sonra Garanti'nin
// vadesiz TL hesabı, sonra herhangi bir vadesiz TL hesabı
export function pickDefaultAccount(accounts: Account[], saved: number | null): number | null {
  const tl = accounts.filter(a => a.type !== 'vadeli' && a.currency === 'TRY')
  const garanti = tl.filter(a => /garanti/i.test(a.bank || ''))
  return (accounts.find(a => a.id === saved)
    ?? garanti.find(a => /ana hesap/i.test(a.name))
    ?? garanti[0] ?? tl.find(a => /ana hesap/i.test(a.name)) ?? tl[0] ?? accounts[0])?.id ?? null
}
