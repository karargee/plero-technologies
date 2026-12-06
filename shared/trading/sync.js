// Keeps a signed-in person's trade journal in their Plero account, one row per trade, so it is on every device.
import { merge } from './journal.js';

const LOCAL = 'plero-trading:journal';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function readLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL)) ?? []; } catch { return []; }
}

/** Brings the account and this browser together. Returns the merged journal, which this browser then keeps. */
export async function pullJournal(sb, userId, local = readLocal()) {
  const { data, error } = await sb.from('journal_trades').select('id,data').eq('user_id', userId);
  if (error) throw new Error(error.message);
  const cloud = new Map(data.map((r) => [r.id, r.data]));
  const all = merge(local, [...cloud.values()]);
  const missing = all.filter((t) => !cloud.has(t.id) || !same(cloud.get(t.id), t));
  await pushChanges(sb, userId, missing, []);
  try { localStorage.setItem(LOCAL, JSON.stringify(all)); } catch { /* the account still has them */ }
  return all;
}

/** Saves what changed between two versions of the journal. */
export function changesBetween(before, after) {
  const old = new Map(before.map((t) => [t.id, t]));
  const now = new Set(after.map((t) => t.id));
  return { put: after.filter((t) => !old.has(t.id) || !same(old.get(t.id), t)), gone: before.filter((t) => !now.has(t.id)).map((t) => t.id) };
}

export async function pushChanges(sb, userId, put, gone) {
  if (put.length) {
    const { error } = await sb.from('journal_trades').upsert(put.map((t) => ({ user_id: userId, id: t.id, data: t, updated_at: new Date().toISOString() })), { onConflict: 'user_id,id' });
    if (error) throw new Error(error.message);
  }
  if (gone.length) {
    const { error } = await sb.from('journal_trades').delete().eq('user_id', userId).in('id', gone);
    if (error) throw new Error(error.message);
  }
}
