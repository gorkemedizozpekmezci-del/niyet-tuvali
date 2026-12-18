// Vercel serverless: POST /api/intent { intent, widgets } → { ok, decision | error }
// GEMINI_API_KEY yalnızca sunucuda okunur; tarayıcıya hiçbir zaman gitmez.
import { decideIntent, geminiClient } from '../src/intent.js';
import { validateStored } from '../src/schema.js';

let ask;
try { ask = geminiClient(); } catch { ask = undefined; }

function readBody(body) {
  if (typeof body === 'string') { try { return JSON.parse(body); } catch { return {}; } }
  return body && typeof body === 'object' ? body : {};
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Yalnızca POST' });
    return;
  }
  const { intent, widgets } = readBody(req.body);
  // Tarayıcıdan gelen kutular yeniden doğrulanır; yalnızca şemadaki alanlar modele gider.
  const safeWidgets = (Array.isArray(widgets) ? widgets.slice(0, 40) : []).flatMap((w) => {
    const v = validateStored(w);
    return v.ok ? [{ id: String(w.id ?? '').slice(0, 20), ...v.widget }] : [];
  });
  const result = await decideIntent(typeof intent === 'string' ? intent.slice(0, 2000) : '', safeWidgets, { ask });
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(result);
}
