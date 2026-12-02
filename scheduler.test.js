import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findEmptySlots,
  addOrRescheduleEvent,
  applyAiActions,
} from './scheduler.js';

test('findEmptySlots returns gaps around existing events', () => {
  const events = [
    { id: '1', title: 'Kerja', day: 'Senin', start: '09:00', end: '12:00', priority: 'high' },
    { id: '2', title: 'Rapat', day: 'Senin', start: '14:00', end: '15:00', priority: 'medium' },
  ];
  const slots = findEmptySlots(events, 'Senin', 60, '08:00', '17:00');
  assert.deepEqual(slots, [
    { start: '08:00', end: '09:00', minutes: 60 },
    { start: '12:00', end: '14:00', minutes: 120 },
    { start: '15:00', end: '17:00', minutes: 120 },
  ]);
});

test('high priority event displaces low priority event to next empty slot', () => {
  const events = [
    { id: 'low1', title: 'Main Game', day: 'Selasa', start: '10:00', end: '11:00', priority: 'low' },
  ];
  const res = addOrRescheduleEvent(events, {
    title: 'Rapat Klien',
    day: 'Selasa',
    start: '10:00',
    end: '11:30',
    priority: 'high',
  });
  assert.equal(res.ok, true);
  assert.equal(res.moved.length, 1);
  assert.equal(res.events.length, 2);
  const movedLow = res.events.find((e) => e.id === 'low1');
  assert.equal(movedLow.day, 'Selasa');
  assert.equal(movedLow.start, '06:00');
  assert.equal(movedLow.end, '07:00');
});

test('equal priority conflict is rejected without overwriting', () => {
  const events = [
    { id: 'h1', title: 'Ujian', day: 'Rabu', start: '09:00', end: '11:00', priority: 'high' },
  ];
  const res = addOrRescheduleEvent(events, {
    title: 'Dokter',
    day: 'Rabu',
    start: '10:00',
    end: '11:00',
    priority: 'high',
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'conflict');
  assert.equal(res.events.length, 1);
});

test('applyAiActions handles add and delete', () => {
  const { events, logs } = applyAiActions([], [
    { type: 'add', event: { title: 'Olahraga', day: 'Jumat', start: '07:00', end: '08:00', priority: 'medium' } },
    { type: 'add', event: { title: 'Nonton', day: 'Jumat', start: '07:00', end: '08:00', priority: 'low' } },
  ]);
  assert.equal(events.length, 1);
  assert.equal(logs.length, 2);

  const afterDel = applyAiActions(events, [{ type: 'delete', day: 'Jumat', title: 'Olahraga' }]);
  assert.equal(afterDel.events.length, 0);
});
