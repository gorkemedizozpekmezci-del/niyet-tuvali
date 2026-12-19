// Deterministik testler: şema doğrulaması, güvenli hata yönetimi (Z9), ızgara yerleşimi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSpot, sizeFor, validateDecision, validateStored, validateWidget } from '../src/schema.js';
import { decideIntent, istanbulIso, WIDGET_SCHEMA } from '../src/intent.js';
import { TYPES } from '../src/schema.js';

test('geçerli kutu tanımları kabul edilir ve boyutlar sınırlanır', () => {
  const ok = [
    { type: 'note', title: 'Not', text: 'Süt al' },
    { type: 'todo', title: 'Bugün', items: ['ödev', 'spor'] },
    { type: 'countdown', title: 'Final', target: '2027-01-15T09:00:00+03:00', show_progress: true },
    { type: 'clock', title: 'Tokyo', timezone: 'Asia/Tokyo' },
    { type: 'link', title: 'GitHub', url: 'https://github.com' },
    { type: 'weather', title: 'Hava', city: 'Samsun' },
    { type: 'chart', title: 'Harcama', labels: ['Oca', 'Şub'], values: [120, 90] },
  ];
  for (const w of ok) assert.equal(validateWidget(w).ok, true, JSON.stringify(w));
  const big = validateWidget({ type: 'note', title: 'x', text: 'y', w: 99, h: -3 });
  assert.deepEqual([big.widget.w, big.widget.h], [12, 1]);
  const large = validateWidget({ type: 'chart', title: 'x', labels: ['a', 'b'], values: ['120 TL', '80,5'], size: 'large' });
  assert.deepEqual(large.widget.values, [120, 80.5], 'metin olarak gelen değerler sayıya çevrilir');
  assert.ok(large.widget.w > validateWidget({ type: 'chart', title: 'x', labels: ['a'], values: [1], size: 'small' }).widget.w);
  assert.equal(validateWidget({ type: 'note', title: 'x', text: 'y' }).widget.w, undefined, 'boyut belirtilmediyse w yok (update mevcut boyutu korur)');
});

test('şemaya uymayan kutu reddedilir (serbest HTML, kötü link, eksik alan)', () => {
  const bad = [
    { type: 'html', title: 'x', html: '<script>alert(1)</script>' },
    { type: 'link', title: 'x', url: 'javascript:alert(1)' },
    { type: 'link', title: 'x', url: 'http://düz-http.com' },
    { type: 'countdown', title: 'x', target: 'yarın bir ara' },
    { type: 'chart', title: 'x', labels: ['a', 'b'], values: [1] },
    { type: 'todo', title: 'x', items: [] },
    { type: 'note', title: '', text: 'y' },
  ];
  for (const w of bad) assert.equal(validateWidget(w).ok, false, JSON.stringify(w));
});

test('update/delete yalnızca tuvalde var olan kutuyu hedefleyebilir', () => {
  assert.equal(validateDecision({ action: 'delete', target_id: 'yok', message: 'sil' }, ['a1']).ok, false);
  assert.equal(validateDecision({ action: 'delete', target_id: 'a1', message: 'sil' }, ['a1']).ok, true);
  assert.equal(validateDecision({ action: 'hackle', message: 'x' }, []).ok, false);
});

test('Z9: API hatası, zaman aşımı ve bozuk çıktı çökme değil anlaşılır mesaj üretir', async () => {
  const cases = [
    async () => { throw new Error('yapay zekâ zamanında yanıt vermedi'); },
    async () => ({ raw: { action: 'create', message: 'x', widget: { type: 'iframe', title: 'x' } } }),
    async () => ({ raw: 'düz metin' }),
  ];
  for (const ask of cases) {
    const r = await decideIntent('saat koy', [], { ask });
    assert.equal(r.ok, false);
    assert.match(r.error, /\S/);
  }
  assert.equal((await decideIntent('   ', [], { ask: async () => ({}) })).ok, false);
});

test('yeni kutu boş ve çakışmayan bir yere konur', () => {
  const boxes = [{ x: 0, y: 0, w: 6, h: 2 }, { x: 6, y: 0, w: 6, h: 1 }];
  assert.deepEqual(findSpot(boxes, 4, 2), { x: 6, y: 1 });
  assert.deepEqual(findSpot([], 3, 2), { x: 0, y: 0 });
});

test('kayıtlı kutular yenilemede korunur: todo işaretleri ve ilerleme başlangıcı kaybolmaz', () => {
  const todo = { id: 'a', type: 'todo', title: 'Bugün', w: 3, h: 3, x: 0, y: 0, items: [{ text: 'ödev', done: true }, { text: 'spor', done: false }] };
  const v = validateStored(todo);
  assert.equal(v.ok, true);
  assert.deepEqual(v.widget.items, [{ text: 'ödev', done: true }, { text: 'spor', done: false }]);
  const cd = { id: 'b', type: 'countdown', title: 'Final', target: '2027-01-15T06:00:00.000Z', show_progress: true, start: '2026-12-01T00:00:00.000Z' };
  assert.equal(validateStored(cd).widget.start, '2026-12-01T00:00:00.000Z');
});

test('modele giden tarih saniyesiz ve yerel saatle (milisaniyeli ISO, sıfır döngüsüne yol açmıştı)', () => {
  assert.equal(istanbulIso('2027-01-15T06:00:00.000Z'), '2027-01-15T09:00+03:00');
});

test('LLM şeması her kutu türü için ayrı varyant içerir (tür listesiyle birebir)', () => {
  const types = WIDGET_SCHEMA.anyOf.map((v) => v.properties.type.enum[0]);
  assert.deepEqual([...types].sort(), [...TYPES].sort());
  const cd = WIDGET_SCHEMA.anyOf.find((v) => v.properties.type.enum[0] === 'countdown');
  assert.ok(cd.required.includes('show_progress'));
  assert.ok(!('values' in cd.properties), 'geri sayım varyantında grafik alanı olmamalı');
});

test('küçük boyut içeriği kesecek kadar kısalmaz (canlıda görülen hata)', () => {
  for (const type of ['note', 'countdown', 'clock', 'weather']) assert.ok(sizeFor(type, 'small').h >= 2, type);
  assert.equal(sizeFor('link', 'small').h, 1);
});
