// Niyet Tuvali: giriş → boş tuval → niyet → önizleme ("Saklayayım mı?") → pin / taşı / boyutlandır / iyileştir / sil.
import { GRID_COLS, findSpot, sizeFor, validateStored } from './src/schema.js';
import { el, renderBody } from './widgets.js';

const ROW_H = 84;
const $ = (s) => document.querySelector(s);
let user = null;
let boxes = [];
let pending = null; // { decision }

// ---------- Z1: giriş (kullanıcı adı + PIN, yerel oturum) ----------
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const usersDb = () => JSON.parse(localStorage.getItem('tuval:users') || '{}');

async function login(name, pin) {
  const u = name.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,24}$/.test(u)) throw new Error('Kullanıcı adı 3–24 karakter: harf, rakam, _ . -');
  if (pin.length < 4) throw new Error('PIN en az 4 karakter olmalı');
  const db = usersDb();
  const hash = await sha256(`${u}:${pin}`);
  if (db[u] && db[u] !== hash) throw new Error('PIN yanlış');
  if (!db[u]) { db[u] = hash; localStorage.setItem('tuval:users', JSON.stringify(db)); }
  localStorage.setItem('tuval:session', u);
  return u;
}

// ---------- Z7: kalıcılık (kullanıcıya özel anahtar) ----------
const key = () => `tuval:canvas:${user}`;
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(key()) || '[]');
    boxes = raw.filter((b) => validateStored(b).ok && Number.isInteger(b.x) && Number.isInteger(b.y));
  } catch { boxes = []; }
}
const save = () => localStorage.setItem(key(), JSON.stringify(boxes));

// ---------- tuval çizimi ----------
function cellW() { return $('#board').clientWidth / GRID_COLS; }

function draw() {
  const board = $('#board');
  board.replaceChildren();
  $('#empty').hidden = boxes.length > 0;
  const rows = Math.max(6, ...boxes.map((b) => b.y + b.h + 1));
  board.style.height = `${rows * ROW_H}px`;
  for (const b of boxes) board.append(boxNode(b));
}

function place(node, b) {
  const cw = cellW();
  Object.assign(node.style, { left: `${b.x * cw}px`, top: `${b.y * ROW_H}px`, width: `${b.w * cw - 10}px`, height: `${b.h * ROW_H - 10}px` });
}

function boxNode(b) {
  const node = el('section', { class: 'box', 'data-cy': 'box', 'data-id': b.id, 'data-type': b.type },
    el('header', { class: 'bh', title: 'Sürükleyerek taşı' },
      el('span', { class: 'tt' }, b.title),
      el('button', { class: 'x', title: 'Sil', 'data-cy': 'delete', onclick: () => askDelete(b.id) }, '✕')),
    renderBody(b, (nb) => { Object.assign(b, nb); save(); }),
    el('div', { class: 'rs', title: 'Boyutlandır', 'data-cy': 'resize' }));
  place(node, b);
  enableDrag(node, b);
  return node;
}

// ---------- Z5: pin, taşı, boyutlandır (ızgaraya oturur) ----------
function enableDrag(node, b) {
  const start = (mode) => (e) => {
    if (e.target.closest('button') && mode === 'move') return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, orig = { ...b }, cw = cellW();
    node.classList.add('dragging');
    const move = (ev) => {
      const dx = Math.round((ev.clientX - sx) / cw), dy = Math.round((ev.clientY - sy) / ROW_H);
      if (mode === 'move') {
        b.x = Math.min(GRID_COLS - b.w, Math.max(0, orig.x + dx));
        b.y = Math.max(0, orig.y + dy);
      } else {
        b.w = Math.min(GRID_COLS - b.x, Math.max(2, orig.w + dx));
        b.h = Math.min(6, Math.max(1, orig.h + dy));
      }
      place(node, b);
    };
    const up = () => {
      node.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      save();
      draw();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  node.querySelector('.bh').addEventListener('pointerdown', start('move'));
  node.querySelector('.rs').addEventListener('pointerdown', start('resize'));
}

// ---------- Z3/Z4/Z6: niyet → önizleme → onay ----------
function toast(msg, kind = 'err') {
  const t = el('div', { class: `toast ${kind}`, 'data-cy': 'toast' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

async function submitIntent(text) {
  if (!text.trim()) return;
  const btn = $('#send');
  btn.disabled = true;
  $('#thinking').hidden = false;
  let res;
  try {
    const r = await fetch('/api/intent', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ intent: text, widgets: boxes.map(({ x, y, ...rest }) => rest) }),
    });
    res = r.ok ? await r.json() : { ok: false, error: `Sunucu hatası (HTTP ${r.status}).` };
  } catch {
    res = { ok: false, error: 'Sunucuya ulaşılamadı; internet bağlantını kontrol et.' };
  } finally {
    btn.disabled = false;
    $('#thinking').hidden = true;
  }
  if (!res?.ok) { toast(res?.error || 'Beklenmeyen hata.'); return; }
  const d = res.decision;
  if (d.action === 'none') { toast(d.message, 'info'); return; }
  if (d.action === 'delete') { askDelete(d.target_id, d.message); return; }
  $('#intent').value = '';
  showPreview(d);
}

function showPreview(d) {
  pending = d;
  const old = d.action === 'update' ? boxes.find((b) => b.id === d.target_id) : null;
  $('#pv-title').textContent = d.action === 'update' ? `"${old?.title}" kutusu şöyle güncellensin:` : 'Yeni kutu önerisi:';
  $('#pv-msg').textContent = d.message || '';
  const card = el('section', { class: 'box preview', 'data-cy': 'preview-box', 'data-type': d.widget.type },
    el('header', { class: 'bh' }, el('span', { class: 'tt' }, d.widget.title)), renderBody(d.widget));
  const size = d.widget.w ? d.widget : (old ?? sizeFor(d.widget.type));
  card.style.height = `${size.h * ROW_H - 10}px`;
  card.style.width = `min(100%, ${size.w * 90}px)`;
  $('#pv-box').replaceChildren(card);
  $('#pv-q').textContent = d.action === 'update' ? 'Değişikliği saklayayım mı?' : 'Saklayayım mı?';
  $('#preview').hidden = false;
}

function decide(yes) {
  const d = pending;
  pending = null;
  $('#preview').hidden = true;
  if (!d || !yes) { toast('Tamam, kutu atıldı.', 'info'); return; }
  if (d.action === 'update') {
    const b = boxes.find((x) => x.id === d.target_id);
    if (b) {
      const { w = b.w, h = b.h } = d.widget;
      Object.assign(b, d.widget, { w: Math.min(w, GRID_COLS - b.x), h });
      if (b.type === 'countdown' && b.show_progress && !b.start) b.start = new Date().toISOString();
    }
  } else {
    const size = d.widget.w ? { w: d.widget.w, h: d.widget.h } : sizeFor(d.widget.type);
    const { x, y } = findSpot(boxes, size.w, size.h);
    boxes.push({ ...d.widget, ...size, id: crypto.randomUUID().slice(0, 8), x, y });
  }
  save();
  draw();
}

function askDelete(id, message = '') {
  const b = boxes.find((x) => x.id === id);
  if (!b) return;
  pending = null;
  $('#pv-title').textContent = message || `"${b.title}" kutusu silinecek.`;
  $('#pv-msg').textContent = '';
  $('#pv-box').replaceChildren();
  $('#pv-q').textContent = 'Silinsin mi?';
  $('#preview').hidden = false;
  $('#preview').dataset.delete = id;
}

// ---------- başlatma ----------
function enter(u) {
  user = u;
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#who').textContent = `@${u}`;
  load();
  draw();
  $('#intent').focus();
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { enter(await login($('#name').value, $('#pin').value)); } catch (err) { $('#login-err').textContent = err.message; }
});
$('#logout').addEventListener('click', () => { localStorage.removeItem('tuval:session'); location.reload(); });
$('#intent-form').addEventListener('submit', (e) => { e.preventDefault(); submitIntent($('#intent').value); });
$('#yes').addEventListener('click', () => {
  const del = $('#preview').dataset.delete;
  if (del) { delete $('#preview').dataset.delete; $('#preview').hidden = true; boxes = boxes.filter((b) => b.id !== del); save(); draw(); return; }
  decide(true);
});
$('#no').addEventListener('click', () => { delete $('#preview').dataset.delete; decide(false); });
window.addEventListener('resize', () => user && draw());

// Sesli giriş (isteğe bağlı, Web Speech API)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SR) {
  $('#mic').hidden = false;
  $('#mic').addEventListener('click', () => {
    const rec = new SR();
    rec.lang = 'tr-TR';
    rec.onresult = (ev) => { $('#intent').value = ev.results[0][0].transcript; };
    rec.onerror = () => toast('Ses tanınamadı.', 'info');
    rec.start();
  });
}

const s = localStorage.getItem('tuval:session');
if (s) enter(s);
