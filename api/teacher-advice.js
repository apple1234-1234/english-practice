/* Vercel Node.js Function. Sends ONLY sanitized anonymous aggregates to Gemini.
   Requires GEMINI_API_KEY and TEACHER_ACCESS_CODE in Vercel Environment Variables.
   No student names, original utterances, audio, or identifying records are accepted. */
const { timingSafeEqual } = require('node:crypto');
const TYPES = ['stationery', 'colors', 'combo'];

function json(res, code, body) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(code).json(body);
}
function count(v) { return Number.isSafeInteger(v) && v >= 0 && v <= 1000000 ? v : null; }
function codeMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
function toSafeSummary(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const total = count(body.total), first = count(body.first);
  const sessions = count(body.sessions), reviewTotal = count(body.reviewTotal), reviewIndependent = count(body.reviewIndependent);
  if ([total, first, sessions, reviewTotal, reviewIndependent].includes(null) || total === 0 || first > total || reviewIndependent > reviewTotal) return null;
  const categories = {};
  for (const type of TYPES) {
    const row = body.byCategory?.[type];
    if (!row || count(row.total) === null || count(row.first) === null || row.first > row.total) return null;
    categories[type] = { first: row.first, total: row.total };
  }
  const weak = Array.isArray(body.weak) ? body.weak.slice(0, 6).map(row => {
    const word = String(row?.word || '').trim();
    if (!/^[a-zA-Z -]{1,40}$/.test(word)) return null;
    const n = count(row.total), first = count(row.first);
    if (n === null || first === null || first > n) return null;
    return { word, first, total: n };
  }).filter(Boolean) : [];
  return { total, first, sessions, reviewTotal, reviewIndependent, categories, weak };
}
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: '只允許 POST 請求。' });
  if (!process.env.GEMINI_API_KEY || !process.env.TEACHER_ACCESS_CODE || process.env.TEACHER_ACCESS_CODE.length < 12) {
    return json(res, 503, { error: '教師 AI 尚未設定：請在 Vercel 設定 GEMINI_API_KEY 和至少 12 字元的 TEACHER_ACCESS_CODE。' });
  }
  const origin = req.headers.origin, host = req.headers.host;
  if (origin) {
    try { if (new URL(origin).host !== host) return json(res, 403, { error: '不允許跨網站使用此服務。' }); }
    catch (_) { return json(res, 403, { error: '無效的來源。' }); }
  }
  if (!codeMatches(req.headers['x-teacher-code'], process.env.TEACHER_ACCESS_CODE)) {
    return json(res, 401, { error: '教師存取碼不正確。' });
  }
  let raw = req.body;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (_) { return json(res, 400, { error: 'JSON 格式不正確。' }); } }
  if (JSON.stringify(raw || {}).length > 8500) return json(res, 413, { error: '統計資料超出容量限制。' });
  const s = toSafeSummary(raw);
  if (!s) return json(res, 400, { error: '匿名統計資料格式或數值不正確。' });

  const rate = (a, b) => b ? `${Math.round(a / b * 100)}% (${a}/${b})` : '尚無資料';
  const prompt = `你是台灣國小三年級英語教學助理。請依照以下「完全匿名的群體作答統計」提供教學建議，使用繁體中文，語氣具體、務實、簡潔。不能推測任何學生身分、學習障礙或心理狀態。不能捏造資料，也不要把一次作答的數據解讀成因果成效。\n\n匿名資料（正式題不含複習題）：\n- 正式題數：${s.total}；首次獨立答對：${s.first}；首次答對率：${rate(s.first, s.total)}\n- 完成的任務次數：${s.sessions}（不是學生人數）\n- 文具：${rate(s.categories.stationery.first,s.categories.stationery.total)}\n- 顏色：${rate(s.categories.colors.first,s.categories.colors.total)}\n- 顏色＋文具組合：${rate(s.categories.combo.first,s.categories.combo.total)}\n- 複習題不靠提示答對：${rate(s.reviewIndependent,s.reviewTotal)}\n- 建議加強的詞彙：${s.weak.length ? s.weak.map(w=>`${w.word} ${rate(w.first,w.total)}`).join('；') : '目前無明確弱點'}\n\n請輸出 4 個有標題的短段落：\n① 數據觀察（必須指出樣本題數限制）；\n② 明天可以做的兩個 5 分鐘教學活動（要有具體教師台詞，例如 Find the blue pen）；\n③ 適合差異化指導的提示安排（對應重聽→排除→示範→再次獨立練習）；\n④ 下一次評估應看什麼（首次答對率、提示次數、複習題獨立答對率）。\n請只回傳教學建議，不要提姓名、身份、診斷、外部連結。`;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  if (!/^gemini-[a-z0-9.\-]{3,40}$/.test(model)) return json(res, 500, { error: 'AI 模型設定不正確。' });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      signal: controller.signal,
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.25, maxOutputTokens: 1024 } })
    });
    if (!response.ok) return json(res, 502, { error: `Gemini 回應異常（HTTP ${response.status}），請檢查模型與 API 金鑰設定。` });
    const responseJson = await response.json();
    const advice = String(responseJson?.candidates?.[0]?.content?.parts?.map(x => x.text || '').join('') || '').trim();
    if (!advice) return json(res, 502, { error: 'Gemini 未產生可用內容，請重新嘗試。' });
    return json(res, 200, { mode: 'ai', model, advice: advice.slice(0, 2500) });
  } catch (e) {
    return json(res, 504, { error: e.name === 'AbortError' ? 'Gemini 請求逾時。' : '無法連線 Gemini 服務。' });
  } finally {
    clearTimeout(timeout);
  }
};
