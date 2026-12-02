export const SUPABASE_URL = 'https://jotackknidaprvdpjyla.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_Xs5_8OYOt9IGup3UTIv0TQ_SSmgowHy';
const TABLE = 'jadwalku_state';

function buildHeaders(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function parseError(res) {
  try {
    const data = await res.json();
    if (data?.code === 'PGRST205') {
      return 'Tabel jadwalku_state belum dibuat di Supabase (jalankan supabase.sql).';
    }
    return data?.message || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function fetchCloudState(syncId = 'default', fetchImpl = fetch) {
  const id = encodeURIComponent(syncId || 'default');
  const url = `${SUPABASE_URL}/rest/v1/${TABLE}?id=eq.${id}&select=events,chat_history,updated_at`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(),
  });
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return {
    events: Array.isArray(rows[0].events) ? rows[0].events : [],
    chatHistory: Array.isArray(rows[0].chat_history) ? rows[0].chat_history : [],
    updatedAt: rows[0].updated_at || null,
  };
}

export async function saveCloudState(syncId = 'default', { events, chatHistory }, fetchImpl = fetch) {
  const url = `${SUPABASE_URL}/rest/v1/${TABLE}?on_conflict=id`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: buildHeaders({
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify({
      id: syncId || 'default',
      events: Array.isArray(events) ? events : [],
      chat_history: Array.isArray(chatHistory) ? chatHistory.slice(-40) : [],
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return true;
}
