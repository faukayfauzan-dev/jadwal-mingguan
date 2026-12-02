import { DAYS, formatScheduleForPrompt } from './scheduler.js';

function buildSystemPrompt(events) {
  const now = new Date();
  const hariIndo = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][now.getDay()];
  const jamSekarang = now.toTimeString().slice(0, 5);

  return `Anda adalah Asisten Penjadwalan Mingguan AI yang cerdas, ramah, dan praktis.
Waktu saat ini: Hari ${hariIndo}, pukul ${jamSekarang}.

Jadwal mingguan pengguna saat ini:
${formatScheduleForPrompt(events)}

TUGAS ANDA:
1. Membantu menyusun jadwal mingguan, mencari jam kosong, dan memberi saran kegiatan produktif (misal: deep work, olahraga, belajar, istirahat, review mingguan) sesuai kebutuhan pengguna.
2. Jika pengguna meminta menambah, mengubah, menghapus, atau menyusun jadwal, keluarkan aksi terstruktur di field "actions".
3. Jika ada jadwal baru yang penting dan bentrok dengan jadwal berprioritas lebih rendah ("low" atau "medium"), beri prioritas "high" pada jadwal baru tersebut agar sistem otomatis menggeser jadwal yang kurang penting ke jam kosong.

FORMAT BALASAN WAJIB JSON VALID SAJA (tanpa teks di luar JSON):
{
  "reply": "Jawaban bahasa Indonesia yang jelas, ramah, dan ringkas untuk pengguna.",
  "actions": [
    // Opsional, kosongkan [] jika hanya bertanya/meminta saran.
    // Tipe yang didukung:
    // { "type": "add", "event": { "title": "...", "day": "Senin..Minggu", "start": "HH:MM", "end": "HH:MM", "priority": "high|medium|low", "note": "..." } }
    // { "type": "delete", "id": "ev_..." } atau { "type": "delete", "day": "Senin", "title": "nama" }
    // { "type": "update", "id": "ev_...", "patch": { "day": "...", "start": "HH:MM", "end": "HH:MM", "priority": "..." } }
    // { "type": "clear_day", "day": "Senin" }
    // { "type": "replace_all", "events": [ { "title": "...", "day": "...", "start": "HH:MM", "end": "HH:MM", "priority": "high|medium|low", "note": "" } ] }
  ]
}
Pastikan "day" selalu salah satu dari: ${DAYS.join(', ')}.`;
}

function parseAiJson(rawText) {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    return {
      reply: String(parsed.reply || 'Jadwal diperbarui.'),
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    return { reply: rawText.trim(), actions: [] };
  }
}

export async function askScheduleAi({ config, events, history, userMessage }) {
  if (!config.apiKey) {
    throw new Error('API Key belum diisi. Silakan buka "Pengaturan AI" terlebih dahulu.');
  }

  const systemPrompt = buildSystemPrompt(events);

  if (config.provider === 'gemini') {
    const model = config.model || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const contents = [
      ...history.slice(-8).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }],
      })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || `Gemini API error (${res.status})`);
    }
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return parseAiJson(text);
  }

  // OpenAI-compatible provider
  const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = config.model || 'gpt-4o-mini';
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text,
    })),
    { role: 'user', content: userMessage },
  ];

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.4 }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || `API error (${res.status})`);
  }
  const text = data.choices?.[0]?.message?.content || '';
  return parseAiJson(text);
}
