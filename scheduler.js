export const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export const PRIORITY_WEIGHT = {
  high: 3,
  medium: 2,
  low: 1,
};

export const PRIORITY_LABEL = {
  high: 'Penting',
  medium: 'Sedang',
  low: 'Santai',
};

export function toMinutes(timeStr) {
  const [h, m] = String(timeStr).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

export function toTimeStr(minutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function overlaps(a, b) {
  if (a.day !== b.day) return false;
  const aStart = toMinutes(a.start);
  const aEnd = toMinutes(a.end);
  const bStart = toMinutes(b.start);
  const bEnd = toMinutes(b.end);
  return aStart < bEnd && bStart < aEnd;
}

export function sortEvents(events) {
  return [...events].sort((a, b) => {
    const dayDiff = DAYS.indexOf(a.day) - DAYS.indexOf(b.day);
    if (dayDiff !== 0) return dayDiff;
    return toMinutes(a.start) - toMinutes(b.start);
  });
}

export function findEmptySlots(events, day, minDuration = 30, dayStart = '06:00', dayEnd = '22:00') {
  const startMin = toMinutes(dayStart);
  const endMin = toMinutes(dayEnd);
  const dayEvents = sortEvents(events.filter((e) => e.day === day));

  const slots = [];
  let cursor = startMin;

  for (const ev of dayEvents) {
    const evStart = toMinutes(ev.start);
    const evEnd = toMinutes(ev.end);
    if (evStart > cursor && evStart - cursor >= minDuration) {
      slots.push({ start: toTimeStr(cursor), end: toTimeStr(evStart), minutes: evStart - cursor });
    }
    if (evEnd > cursor) cursor = evEnd;
  }

  if (endMin > cursor && endMin - cursor >= minDuration) {
    slots.push({ start: toTimeStr(cursor), end: toTimeStr(endMin), minutes: endMin - cursor });
  }

  return slots;
}

function makeId() {
  return `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeEvent(raw) {
  const day = DAYS.includes(raw.day) ? raw.day : DAYS[0];
  const priority = PRIORITY_WEIGHT[raw.priority] ? raw.priority : 'medium';
  const startMin = toMinutes(raw.start);
  const endMin = toMinutes(raw.end);
  if (startMin < 0 || endMin <= startMin) {
    throw new Error(`Jam tidak valid untuk "${raw.title}": ${raw.start}-${raw.end}`);
  }
  return {
    id: raw.id || makeId(),
    title: String(raw.title || 'Kegiatan').trim(),
    day,
    start: toTimeStr(startMin),
    end: toTimeStr(endMin),
    priority,
    note: raw.note ? String(raw.note).trim() : '',
  };
}

/**
 * Adds an event. If it conflicts only with lower-priority events,
 * displaces them to the nearest free slot (same day first, then later days).
 */
export function addOrRescheduleEvent(events, rawEvent) {
  const candidate = normalizeEvent(rawEvent);
  const conflicts = events.filter((e) => overlaps(e, candidate));

  if (conflicts.length === 0) {
    return { ok: true, events: sortEvents([...events, candidate]), moved: [], removed: [] };
  }

  const candWeight = PRIORITY_WEIGHT[candidate.priority];
  const blockers = conflicts.filter((e) => PRIORITY_WEIGHT[e.priority] >= candWeight);
  if (blockers.length > 0) {
    return { ok: false, reason: 'conflict', conflicts: blockers, events };
  }

  // Displace lower-priority events
  const conflictIds = new Set(conflicts.map((c) => c.id));
  let nextEvents = [...events.filter((e) => !conflictIds.has(e.id)), candidate];
  const moved = [];
  const removed = [];

  for (const oldEv of conflicts) {
    const duration = toMinutes(oldEv.end) - toMinutes(oldEv.start);
    const startIdx = DAYS.indexOf(oldEv.day);
    let placed = false;

    for (let offset = 0; offset < DAYS.length; offset++) {
      const targetDay = DAYS[(startIdx + offset) % DAYS.length];
      const free = findEmptySlots(nextEvents, targetDay, duration);
      if (free.length > 0) {
        const slot = free[0];
        const relocated = {
          ...oldEv,
          day: targetDay,
          start: slot.start,
          end: toTimeStr(toMinutes(slot.start) + duration),
        };
        nextEvents.push(relocated);
        moved.push({ from: oldEv, to: relocated });
        placed = true;
        break;
      }
    }

    if (!placed) {
      removed.push(oldEv);
    }
  }

  return { ok: true, events: sortEvents(nextEvents), moved, removed };
}

export function applyAiActions(events, actions = []) {
  let current = [...events];
  const logs = [];

  for (const act of actions) {
    if (!act || !act.type) continue;

    if (act.type === 'replace_all' && Array.isArray(act.events)) {
      current = sortEvents(act.events.map(normalizeEvent));
      logs.push(`Menyusun ulang ${current.length} jadwal mingguan.`);
    } else if (act.type === 'clear_day' && DAYS.includes(act.day)) {
      current = current.filter((e) => e.day !== act.day);
      logs.push(`Mengosongkan jadwal hari ${act.day}.`);
    } else if (act.type === 'delete') {
      const before = current.length;
      if (act.id) {
        current = current.filter((e) => e.id !== act.id);
      } else if (act.title && act.day) {
        const needle = act.title.toLowerCase();
        current = current.filter((e) => !(e.day === act.day && e.title.toLowerCase().includes(needle)));
      }
      if (current.length < before) {
        logs.push(`Menghapus jadwal "${act.title || act.id}".`);
      }
    } else if (act.type === 'add' && act.event) {
      const res = addOrRescheduleEvent(current, act.event);
      if (res.ok) {
        current = res.events;
        let msg = `Menambahkan "${act.event.title}" (${act.event.day} ${act.event.start}-${act.event.end}).`;
        if (res.moved.length > 0) {
          msg += ` Menggeser ${res.moved.length} jadwal kurang penting ke jam kosong.`;
        }
        if (res.removed.length > 0) {
          msg += ` Menghapus ${res.removed.length} jadwal karena penuh.`;
        }
        logs.push(msg);
      } else {
        logs.push(`Gagal menambah "${act.event.title}": bentrok dengan jadwal prioritas sama/lebih tinggi.`);
      }
    } else if (act.type === 'update' && act.id && act.patch) {
      const target = current.find((e) => e.id === act.id);
      if (target) {
        const without = current.filter((e) => e.id !== act.id);
        const res = addOrRescheduleEvent(without, { ...target, ...act.patch, id: target.id });
        if (res.ok) {
          current = res.events;
          logs.push(`Memperbarui "${target.title}".`);
        }
      }
    }
  }

  return { events: sortEvents(current), logs };
}

export function formatScheduleForPrompt(events) {
  const sorted = sortEvents(events);
  const lines = [];
  for (const day of DAYS) {
    const dayEvs = sorted.filter((e) => e.day === day);
    const free = findEmptySlots(sorted, day, 30);
    const evText = dayEvs.length
      ? dayEvs.map((e) => `  - [${e.id}] ${e.start}-${e.end} | ${e.title} (prioritas: ${e.priority}${e.note ? `, catatan: ${e.note}` : ''})`).join('\n')
      : '  (belum ada jadwal)';
    const freeText = free.map((s) => `${s.start}-${s.end}`).join(', ') || 'penuh';
    lines.push(`${day}:\n${evText}\n  Jam kosong (>=30m): ${freeText}`);
  }
  return lines.join('\n');
}
