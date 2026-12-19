// Kutu (widget) sözleşmesi: LLM yalnızca bu katalogdaki türlerden birini seçip parametrelerini doldurur.
// Hem sunucu (api/intent.js) hem tarayıcı (app.js) aynı doğrulamayı kullanır.

export const TYPES = ['note', 'todo', 'countdown', 'clock', 'link', 'weather', 'chart'];
export const ACTIONS = ['create', 'update', 'delete', 'none'];
export const GRID_COLS = 12;
export const SIZES = ['small', 'medium', 'large'];

const LIMITS = { w: [2, 12], h: [1, 6] };
const DEFAULT_SIZE = {
  note: [3, 2], todo: [3, 3], countdown: [4, 2], clock: [3, 2], link: [3, 1], weather: [3, 2], chart: [4, 3],
};

/** Türün varsayılan (medium) boyutu ve küçük/büyük karşılıkları. */
export function sizeFor(type, size = 'medium') {
  const [dw, dh] = DEFAULT_SIZE[type] ?? [3, 2];
  // Küçük boyut yalnızca link'te 1 satıra iner; diğer türlerde başlık + içerik için en az 2 satır gerekir.
  if (size === 'small') return { w: Math.max(2, dw - 1), h: Math.max(type === 'link' ? 1 : 2, dh - 1) };
  if (size === 'large') return { w: Math.min(12, dw + 3), h: Math.min(6, dh + 1) };
  return { w: dw, h: dh };
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  const s = v.replace(/\s/g, '').replace(/[^0-9,.-]/g, '').replace(',', '.');
  return s ? Number(s) : NaN;
}

const isStr = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Bir kutu tanımını doğrular. Dönüş: { ok: true, widget } | { ok: false, error } */
export function validateWidget(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'kutu tanımı nesne değil' };
  const { type } = raw;
  if (!TYPES.includes(type)) return { ok: false, error: `bilinmeyen kutu türü: ${String(type).slice(0, 30)}` };
  if (!isStr(raw.title, 60)) return { ok: false, error: 'başlık eksik ya da çok uzun' };

  const w = { type, title: raw.title.trim() };
  // Boyut: LLM'den sayı değil boy etiketi (small/medium/large) alınır — Gemini tam sayı alanlarında
  // "4000000…" döngüsüne girdi. Kayıtlı kutularda sayısal w/h korunur. Hiçbiri yoksa boyut belirtilmemiştir.
  if (SIZES.includes(raw.size)) Object.assign(w, sizeFor(type, raw.size));
  else if (Number.isFinite(raw.w) && Number.isFinite(raw.h)) Object.assign(w, { w: clamp(raw.w, LIMITS.w), h: clamp(raw.h, LIMITS.h) });

  switch (type) {
    case 'note':
      if (!isStr(raw.text, 1000)) return { ok: false, error: 'not metni eksik' };
      w.text = raw.text.trim();
      break;
    case 'todo': {
      const items = Array.isArray(raw.items) ? raw.items.filter((i) => isStr(i, 120)).slice(0, 20) : [];
      if (!items.length) return { ok: false, error: 'yapılacaklar listesi boş' };
      w.items = items.map((text) => ({ text: text.trim(), done: false }));
      break;
    }
    case 'countdown': {
      const t = Date.parse(raw.target);
      if (!isStr(raw.target, 40) || Number.isNaN(t)) return { ok: false, error: 'geri sayım için geçerli bir tarih yok' };
      w.target = new Date(t).toISOString();
      w.show_progress = raw.show_progress === true;
      if (w.show_progress) {
        const s = Date.parse(raw.start ?? '');
        w.start = Number.isNaN(s) ? new Date().toISOString() : new Date(s).toISOString();
      }
      break;
    }
    case 'clock':
      w.timezone = isStr(raw.timezone, 60) && validTimezone(raw.timezone) ? raw.timezone : 'Europe/Istanbul';
      break;
    case 'link':
      if (!isStr(raw.url, 500) || !/^https:\/\/[^\s"'<>]+$/.test(raw.url)) return { ok: false, error: 'geçerli bir https linki yok' };
      w.url = raw.url;
      break;
    case 'weather':
      if (!isStr(raw.city, 60)) return { ok: false, error: 'hava durumu için şehir yok' };
      w.city = raw.city.trim();
      break;
    case 'chart': {
      const labels = Array.isArray(raw.labels) ? raw.labels.filter((l) => isStr(l, 30)) : [];
      const values = Array.isArray(raw.values) ? raw.values.map(toNumber).filter(Number.isFinite) : [];
      if (!labels.length || labels.length !== values.length || labels.length > 12) {
        return { ok: false, error: 'grafik için eşit sayıda etiket ve değer gerekli (en fazla 12)' };
      }
      w.labels = labels;
      w.values = values;
      break;
    }
    default:
      return { ok: false, error: 'desteklenmeyen tür' };
  }
  return { ok: true, widget: w };
}

/** LLM kararını doğrular: { action, target_id?, widget?, message } */
export function validateDecision(raw, existingIds = []) {
  if (!raw || typeof raw !== 'object' || !ACTIONS.includes(raw.action)) {
    return { ok: false, error: 'yapay zekâ yanıtı beklenen biçimde değil' };
  }
  const message = isStr(raw.message, 200) ? raw.message.trim() : '';
  if (raw.action === 'none') return { ok: true, decision: { action: 'none', message: message || 'Bunu bir kutuya çeviremedim.' } };
  if (raw.action === 'delete' || raw.action === 'update') {
    if (!existingIds.includes(raw.target_id)) return { ok: false, error: 'değiştirilecek kutu bulunamadı' };
  }
  if (raw.action === 'delete') return { ok: true, decision: { action: 'delete', target_id: raw.target_id, message } };
  const v = validateWidget(raw.widget);
  if (!v.ok) return v;
  return { ok: true, decision: { action: raw.action, target_id: raw.target_id ?? null, widget: v.widget, message } };
}

/** Tuvalde saklanan bir kutuyu doğrular (todo maddeleri {text, done} nesnesi olarak saklanır). */
export function validateStored(b) {
  if (!b || typeof b !== 'object') return { ok: false, error: 'kayıt nesne değil' };
  const items = Array.isArray(b.items) ? b.items.map((i) => (typeof i === 'string' ? i : i?.text)) : b.items;
  const v = validateWidget({ ...b, items });
  if (!v.ok) return v;
  if (b.type === 'todo') v.widget.items = v.widget.items.map((it, i) => ({ ...it, done: b.items[i]?.done === true }));
  if (b.type === 'countdown' && b.start) v.widget.start = b.start;
  return v;
}

function validTimezone(tz) {
  try { new Intl.DateTimeFormat('tr-TR', { timeZone: tz }); return true; } catch { return false; }
}

/** Izgarada çakışmayan ilk boş konumu bulur (yukarıdan aşağı, soldan sağa). */
export function findSpot(boxes, w, h, cols = GRID_COLS) {
  for (let y = 0; y < 200; y += 1) {
    for (let x = 0; x + w <= cols; x += 1) {
      const hit = boxes.some((b) => x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h);
      if (!hit) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}
