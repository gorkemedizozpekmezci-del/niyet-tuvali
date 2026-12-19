# ◻️ Niyet Tuvali — AI-native web sayfası

> YZM301 · Bonus Ödev · Kısım 2 — Boş bir tuvalle başlarsın; ne görmek istediğini yazarsın (ya da söylersin), yapay zekâ bir **kutu** önerir, **"Saklayayım mı?"** diye sorar. Sakladıkların sana özel bir sayfaya dönüşür.

- **Canlı:** https://niyet-tuvali-two.vercel.app
- **Demo videosu (YouTube):** https://youtu.be/CT4N4e9POoA (liste dışı, 1:28, Türkçe seslendirmeli; yedek: [docs/demo.mp4](docs/demo.mp4))
- **Ölçüm:** [eval_report.md](eval_report.md) — 10 niyetlik golden set: şema geçerliliği **%100**, eylem + tür (+ hedef) doğruluğu **%100**

| Boş tuval | Öneri: "Saklayayım mı?" | Dolu tuval (5 kutu) |
|---|---|---|
| ![Boş tuval](docs/1-bos-tuval.png) | ![Önizleme](docs/3-onizleme.png) | ![Dolu tuval](docs/2-dolu-tuval.png) |

## Nasıl çalışır?

```
niyet ("Final sınavıma geri sayım koy")
   │  tarayıcı: POST /api/intent  { intent, widgets }
   ▼
Vercel serverless ── Gemini (gemini-3.1-flash-lite, temperature 0, JSON şeması)
   │                     └─ anyOf: 7 kutu türünün her biri ayrı şema varyantı
   ▼
src/schema.js doğrulaması (tür, alanlar, https link, geçerli tarih, eşit etiket/değer…)
   │  geçmezse: tuval değişmez, anlaşılır hata (Z9)
   ▼
önizleme → "Saklayayım mı?" → Evet: ızgarada boş yere sabitlenir · Hayır: atılır
```

**LLM HTML/JS üretmez.** Yalnızca bir eylem (`create · update · delete · none`) ve hazır bileşenlerimizden birinin parametrelerini seçer: `note`, `todo`, `countdown`, `clock`, `link`, `weather` (Open-Meteo, anahtarsız), `chart`. Bileşenler DOM'u `textContent` ile çizer; `innerHTML` kullanılmaz, yani XSS yüzeyi yoktur. Bu, Ödev 9'daki "decision, not generate" ilkesinin akrabası.

### Zorunlu özellikler

| # | Nasıl karşılandı |
|---|---|
| Z1 Giriş | Kullanıcı adı + PIN (SHA-256 özeti) ile yerel oturum. Her kullanıcının tuvali ayrı anahtarda tutulur (`tuval:canvas:<kullanıcı>`); yanlış PIN reddedilir. |
| Z2 Boş tuval | İlk girişte hiç kutu yok. |
| Z3 Niyetten kutu | Yazılı istek (Chrome/Edge'de 🎙️ ile sesli, Web Speech API). |
| Z4 Onay | Her öneri önce önizleme: **Evet** kaydeder, **Hayır** atar. Güncelleme ve silme için de onay sorulur. |
| Z5 Pin / taşı / boyut | 12 sütunlu ızgara; başlıktan sürükle, sağ alt köşeden boyutlandır; çakışmayan ilk boş yere yerleşir. |
| Z6 Düzenle / sil | "Geri sayıma ilerleme çubuğu ekle", "grafiği büyüt" gibi isteklerle güncellenir; ✕ ya da "… kutusunu sil" ile silinir. |
| Z7 Kalıcılık | `localStorage`. Yenileme ve yeniden girişte kutular aynı yer ve boyutta; yüklenirken yeniden doğrulanır. |
| Z8 Canlı yayın | Vercel (ücretsiz Hobby); statik sayfa + `/api/intent` serverless fonksiyonu. |
| Z9 Güvenli hata | Zaman aşımı (8 sn), HTTP 429/503 (bir kez yeniden dener), JSON olmayan ya da şemaya uymayan çıktı sayfayı çökertmez; Türkçe mesaj gösterilir. |

**API anahtarı:** Yalnızca Vercel ortam değişkeninde (`GEMINI_API_KEY`) ve yerel `.env` dosyasında durur. `.env` `.gitignore`'dadır; tarayıcıya hiçbir zaman gitmez.

**Bilinen sınır:** Giriş, ödevin izin verdiği "kullanıcı adı ile yerel oturum" seviyesindedir. Veriler tarayıcıda tutulur, cihazlar arası senkron yoktur; gerçek bir üründe Supabase/Firebase Auth kullanılmalı.

## Kurulum (3 komut)

```bash
cp .env.example .env        # GEMINI_API_KEY'i yazın (aistudio.google.com/apikey, ücretsiz)
npm test                    # 9 deterministik test (harici paket yok, Node 20+)
npm run dev                 # http://localhost:3100
```

`node eval.mjs` gerçek modelle golden seti koşar ve `eval_report.md`'yi üretir.

## Test (18 Aralık dersi: AI çıktısını deterministik yapmak)

- **Determinizm:** `temperature: 0`, sabit model (`gemini-3.1-flash-lite`), sabit sistem istemi ve JSON şeması, eval'de sabit "şimdi" (`2026-12-18T14:00`).
- **Golden set:** [`tests/golden.json`](tests/golden.json), 10 niyet ve beklenen eylem/tür (güncelleme ve silme için hedef kutu, ilerleme çubuğu için `show_progress: true`). Sonuç: **10/10** şema geçerli, **10/10** doğru; ortanca gecikme ~1,2 sn.
- **Birim testleri:** [`tests/schema.test.js`](tests/schema.test.js), 9 test:
  - geçerli/geçersiz kutular (serbest HTML, `javascript:` link, bozuk tarih, eşit olmayan grafik dizileri reddedilir)
  - update/delete yalnızca var olan kutuyu hedefleyebilir
  - Z9 hata yolları, ızgara yerleşimi, yenilemede todo işaretlerinin korunması
  - şemanın her tür için ayrı varyant içermesi
  - küçük boyutun içeriği kesmemesi (canlı testte yakalandı)
- **Uçtan uca (elle, tarayıcıda) doğrulandı:** giriş/yanlış PIN, boş tuval, 5 kutu, bir "Hayır", ilerleme çubuğu güncellemesi, sürükle (x 0→5) ve boyutlandır (4×2→6×3), onaylı silme, yenileme sonrası kalıcılık, ikinci kullanıcının boş tuvali.
- **Snapshot testi yapılmadı** (Playwright `toHaveScreenshot`); README'deki ekran görüntüleri headless Edge ile otomatik alındı ama piksel karşılaştırması yok.

**Maliyet:** LLM'e giden bir istek ortalama ~580 token. `gemini-3.1-flash-lite` ücretli katman liste fiyatıyla (0,25 $ / 1M girdi, 1,50 $ / 1M çıktı) yaklaşık **0,00025 $ / istek**; ücretsiz katmanda gerçek fatura **0 $**. Fiyatlar aistudio.google.com/docs/pricing sayfasının, kesilen kısmının otomatik özetinden okundu; kesinlik için sayfadan doğrulayın.

## Geliştirirken bulduğum ve düzelttiğim sorunlar

1. **Tam sayı döngüsü:** Gemini şemadaki `w: INTEGER` alanını yazarken `"w": 40000000…` diye 600 token boyunca sıfır üretti (`finishReason: MAX_TOKENS`). Sayısal boyut yerine `size: small | medium | large` seçimine geçildi.
2. **Düz şema:** Tüm türlerin alanları tek nesnedeyken model geri sayıma `url` ve `values` gibi ilgisiz alanlar yazdı, asıl istenen `show_progress` alanını ise atladı. Şema `anyOf` ile tür başına varyanta bölündü; çıktı temizlendi.
3. **Yenilemede kaybolan kutu:** todo maddeleri `{text, done}` olarak saklanıyor, yükleme doğrulaması düz metin bekliyordu; kutu sessizce siliniyordu. `validateStored` eklendi ve testle sabitlendi.
4. **Görünen gizli pencere:** CSS'teki `display: grid` kuralı `hidden` özelliğini ezdi, onay penceresi baştan açık görünüyordu. `[hidden] { display: none !important }` ile düzeltildi.
5. **Model seçimi:** `gemini-3.5-flash-lite` o gün yoğunluktan 503 veriyordu ve ortanca gecikmesi ~6 sn'ydi. Ölçüm sonrası `gemini-3.1-flash-lite`'a geçildi (~1 sn) ve `thinkingLevel: minimal` ayarlandı.

## AI Ajan Beyanı

Bu proje **Claude Code** ile geliştirildi. Hedefi, ücretsiz kalma şartını ve teslim kararlarını ben belirledim; mimariyi, kodu, testleri ve eval'i ajan yazdı ve ajan tarayıcıda uçtan uca test etti. Yukarıdaki 5 sorun bu testlerde ortaya çıktı ve her biri ölçülerek düzeltildi. Gemini anahtarını `.env` dosyasına ve Vercel'e ben girdim; anahtar hiçbir commit'te yok.
