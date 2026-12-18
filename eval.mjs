// Golden set eval: gerçek LLM (temperature 0) ile 10 niyet → şema geçerliliği + eylem/tür doğruluğu.
//   node eval.mjs   → eval_report.md
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
if (existsSync(`${ROOT}.env`)) {
  for (const line of readFileSync(`${ROOT}.env`, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { decideIntent, geminiClient } = await import('./src/intent.js');
const golden = JSON.parse(readFileSync(`${ROOT}tests/golden.json`, 'utf8'));
const PRICE_IN = 0.25, PRICE_OUT = 1.50; // gemini-3.1-flash-lite ücretli liste fiyatı (USD / 1M token), aistudio.google.com/docs/pricing — README notuna bakın
const ask = geminiClient();
const NOW = '2026-12-18T14:00 (perşembe)'; // determinizm: göreli tarihler için sabit "şimdi"

const rows = [];
for (const g of golden) {
  const t0 = performance.now();
  const r = await decideIntent(g.intent, g.widgets, { ask, now: NOW });
  const ms = performance.now() - t0;
  const d = r.ok ? r.decision : null;
  const schemaOk = r.ok;
  const actionOk = d?.action === g.expect.action;
  const typeOk = g.expect.type ? d?.widget?.type === g.expect.type : true;
  const targetOk = g.expect.target_id ? d?.target_id === g.expect.target_id : true;
  const propsOk = Object.entries(g.expect.props ?? {}).every(([k, v]) => d?.widget?.[k] === v); // ör. ilerleme çubuğu gerçekten açıldı mı
  const cost = ((r.tokens_in ?? 0) * PRICE_IN + (r.tokens_out ?? 0) * PRICE_OUT) / 1e6;
  rows.push({ ...g, schemaOk, ok: actionOk && typeOk && targetOk && propsOk, got: d ? `${d.action}${d.widget ? ':' + d.widget.type : ''}${d.target_id ? '@' + d.target_id : ''}` : `HATA: ${r.error}`, ms, tokens: (r.tokens_in ?? 0) + (r.tokens_out ?? 0), cost });
  await new Promise((res) => setTimeout(res, 4200)); // ücretsiz katman dakika sınırı
}
const n = rows.length;
const pct = (k) => ((100 * rows.filter((r) => r[k]).length) / n).toFixed(0);
const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
const L = [
  '# Eval raporu — Niyet Tuvali', '',
  `- Tarih: ${new Date().toISOString().slice(0, 10)} · Model: ${process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite'} · temperature 0 · sabit "şimdi": ${NOW}`,
  `- Şema geçerliliği: **%${pct('schemaOk')}** (${rows.filter((r) => r.schemaOk).length}/${n})`,
  `- Eylem + tür (+ hedef) doğruluğu: **%${pct('ok')}** (${rows.filter((r) => r.ok).length}/${n})`,
  `- Gecikme: ortanca ${lat[Math.floor(n / 2)].toFixed(0)} ms · en yüksek ${lat[n - 1].toFixed(0)} ms`,
  `- Sorgu başına ortalama ${(rows.reduce((a, r) => a + r.tokens, 0) / n).toFixed(0)} token · liste fiyatıyla ortalama $${(rows.reduce((a, r) => a + r.cost, 0) / n).toFixed(6)} (ücretsiz katmanda gerçek fatura 0 $)`,
  '', '| ID | Niyet | Beklenen | Gelen | ✓ | ms |', '|---|---|---|---|---|---:|',
  ...rows.map((r) => `| ${r.id} | ${r.intent.replace(/\|/g, '\\|').slice(0, 60)} | ${r.expect.action}${r.expect.type ? ':' + r.expect.type : ''}${r.expect.target_id ? '@' + r.expect.target_id : ''} | ${r.got.replace(/\|/g, '\\|')} | ${r.ok ? '✅' : '❌'} | ${r.ms.toFixed(0)} |`),
];
writeFileSync(`${ROOT}eval_report.md`, L.join('\n') + '\n');
console.log(L.slice(2, 7).join('\n'));
for (const r of rows.filter((x) => !x.ok)) console.log('YANLIŞ', r.id, r.intent, '→', r.got);
