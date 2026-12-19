// Hazır kutu bileşenleri: LLM'in JSON tanımını güvenli DOM'a çevirir (innerHTML yok → XSS yok).
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
};

const timers = new WeakMap();
function every(node, ms, fn) {
  fn();
  const id = setInterval(() => { if (!node.isConnected) { clearInterval(id); return; } fn(); }, ms);
  timers.set(node, id);
}

function fmtLeft(ms) {
  if (ms <= 0) return 'Süre doldu 🎉';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${d} gün ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

const WMO = { 0: 'Açık ☀️', 1: 'Az bulutlu 🌤️', 2: 'Parçalı bulutlu ⛅', 3: 'Kapalı ☁️', 45: 'Sisli 🌫️', 48: 'Sisli 🌫️',
  51: 'Çisenti 🌦️', 53: 'Çisenti 🌦️', 55: 'Çisenti 🌦️', 61: 'Yağmurlu 🌧️', 63: 'Yağmurlu 🌧️', 65: 'Sağanak 🌧️',
  71: 'Karlı 🌨️', 73: 'Karlı 🌨️', 75: 'Yoğun kar ❄️', 80: 'Sağanak 🌦️', 81: 'Sağanak 🌧️', 82: 'Şiddetli sağanak ⛈️', 95: 'Fırtına ⛈️' };

async function loadWeather(city, body) {
  try {
    const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(city)}`)).json();
    const p = g.results?.[0];
    if (!p) throw new Error('şehir bulunamadı');
    const f = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto`)).json();
    const c = f.current;
    body.replaceChildren(
      el('div', { class: 'big' }, `${Math.round(c.temperature_2m)}°C`),
      el('div', {}, WMO[c.weather_code] ?? `Kod ${c.weather_code}`),
      el('div', { class: 'muted' }, `${p.name} · rüzgâr ${Math.round(c.wind_speed_10m)} km/s`),
    );
  } catch (err) {
    body.replaceChildren(el('div', { class: 'muted' }, `Hava durumu alınamadı: ${err.message}`));
  }
}

/** @param {object} w kutu tanımı  @param {(w: object) => void} onChange kutunun kendi içi değişince (todo işaretleme) */
export function renderBody(w, onChange) {
  const body = el('div', { class: `wbody t-${w.type}` });
  switch (w.type) {
    case 'note':
      body.append(el('p', {}, w.text));
      break;
    case 'todo':
      body.append(el('ul', {}, w.items.map((it, i) => el('li', { class: it.done ? 'done' : '' },
        el('label', {}, el('input', { type: 'checkbox', ...(it.done ? { checked: '' } : {}), onchange: (e) => {
          const items = w.items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x));
          onChange?.({ ...w, items });
        } }), ` ${it.text}`)))));
      break;
    case 'countdown': {
      const left = el('div', { class: 'big' });
      const bar = w.show_progress ? el('div', { class: 'bar' }, el('span')) : null;
      const pctLabel = bar ? el('div', { class: 'muted small', 'data-cy': 'progress' }) : null;
      body.append(left, el('div', { class: 'muted' }, new Date(w.target).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' })));
      if (bar) body.append(bar, pctLabel);
      every(body, 1000, () => {
        const now = Date.now(), end = Date.parse(w.target);
        left.textContent = fmtLeft(end - now);
        if (bar) {
          const start = Date.parse(w.start);
          const pct = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
          bar.firstChild.style.width = `${pct.toFixed(1)}%`;
          bar.title = pctLabel.textContent = `İlerleme: %${pct.toFixed(pct < 10 ? 2 : 0)} geçti`;
        }
      });
      break;
    }
    case 'clock': {
      const t = el('div', { class: 'big' });
      body.append(t, el('div', { class: 'muted' }, w.timezone));
      every(body, 1000, () => { t.textContent = new Date().toLocaleTimeString('tr-TR', { timeZone: w.timezone }); });
      break;
    }
    case 'link':
      body.append(el('a', { href: w.url, target: '_blank', rel: 'noopener noreferrer' }, `${new URL(w.url).hostname} ↗`));
      break;
    case 'weather':
      body.append(el('div', { class: 'muted' }, 'Yükleniyor…'));
      loadWeather(w.city, body);
      break;
    case 'chart': {
      const max = Math.max(...w.values.map(Math.abs), 1);
      body.append(el('div', { class: 'chart' }, w.labels.map((l, i) => el('div', { class: 'col', title: `${l}: ${w.values[i]}` },
        el('span', { class: 'v' }, String(w.values[i])),
        el('div', { class: 'b', style: `height:${Math.max(4, (Math.abs(w.values[i]) / max) * 100)}%` }),
        el('span', { class: 'l' }, l)))));
      break;
    }
    default:
      body.append(el('div', { class: 'muted' }, 'Desteklenmeyen kutu'));
  }
  return body;
}

export { el };
