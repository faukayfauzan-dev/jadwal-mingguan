import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCloudState, saveCloudState, SUPABASE_KEY, SUPABASE_URL } from './supabase.js';

test('fetchCloudState sends apikey header and parses row', async () => {
  let capturedUrl = '';
  let capturedHeaders = {};
  const mockFetch = async (url, opts) => {
    capturedUrl = url;
    capturedHeaders = opts.headers;
    return {
      ok: true,
      json: async () => [
        {
          events: [{ id: '1', title: 'Rapat', day: 'Senin', start: '09:00', end: '10:00', priority: 'high' }],
          chat_history: [{ role: 'ai', text: 'Halo' }],
          updated_at: '2026-12-02T00:00:00Z',
        },
      ],
    };
  };

  const res = await fetchCloudState('tim-a', mockFetch);
  assert.ok(capturedUrl.startsWith(`${SUPABASE_URL}/rest/v1/jadwalku_state?id=eq.tim-a`));
  assert.equal(capturedHeaders.apikey, SUPABASE_KEY);
  assert.equal(res.events.length, 1);
  assert.equal(res.chatHistory.length, 1);
});

test('saveCloudState upserts state with merge-duplicates header', async () => {
  let capturedOpts = null;
  const mockFetch = async (_url, opts) => {
    capturedOpts = opts;
    return { ok: true };
  };

  const ok = await saveCloudState('default', {
    events: [{ id: '1', title: 'Test' }],
    chatHistory: Array.from({ length: 50 }, (_, i) => ({ role: 'user', text: String(i) })),
  }, mockFetch);

  assert.equal(ok, true);
  assert.equal(capturedOpts.method, 'POST');
  assert.equal(capturedOpts.headers.Prefer, 'resolution=merge-duplicates,return=minimal');
  const body = JSON.parse(capturedOpts.body);
  assert.equal(body.id, 'default');
  assert.equal(body.chat_history.length, 40);
});

test('fetchCloudState surfaces helpful message when table is missing', async () => {
  const mockFetch = async () => ({
    ok: false,
    status: 404,
    json: async () => ({ code: 'PGRST205', message: 'Could not find the table' }),
  });

  await assert.rejects(
    () => fetchCloudState('default', mockFetch),
    /supabase\.sql/
  );
});
