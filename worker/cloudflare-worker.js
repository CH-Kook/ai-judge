/**
 * Gemini 프록시 (Cloudflare Worker)
 * - Gemini API 키는 Worker의 '비밀값(Secret)'으로만 존재합니다. 브라우저·GitHub에는 없습니다.
 * - 아래 항목을 Worker 설정에서 지정합니다 (README 참고):
 *     GEMINI_API_KEY   (Secret, 필수)  Google AI Studio에서 발급한 키
 *     ALLOWED_ORIGINS  (변수, 필수)    예: https://내아이디.github.io   (쉼표로 여러 개)
 *     CLASS_CODE       (Secret, 선택)  설정하면 이 코드를 아는 사람만 사용 가능
 */

const ALLOWED_MODELS = new Set(['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.1-flash-lite']);
const MAX_BODY_BYTES = 2 * 1024 * 1024;   // 요청 본문 2MB 제한 (포스터 이미지 1장 + 프롬프트면 충분)
const MAX_OUTPUT_TOKENS = 2048;           // 한 번 호출당 출력 상한 (비용 보호)
const MAX_PARTS = 4;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RATE_LIMIT = 20;                    // IP당 1분에 20회 (Worker 인스턴스 단위의 '보조' 제한)
const RATE_WINDOW_MS = 60_000;

const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const rec = hits.get(ip) || { n: 0, reset: now + RATE_WINDOW_MS };
  if (now > rec.reset) { rec.n = 0; rec.reset = now + RATE_WINDOW_MS; }
  rec.n += 1;
  hits.set(ip, rec);
  if (hits.size > 5000) hits.clear();
  return rec.n > RATE_LIMIT;
}

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-class-code',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function json(status, obj, origin) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...(origin ? cors(origin) : {}) }
  });
}

// 상수 시간 비교 (코드 추측 공격 완화)
function safeEqual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export default {
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const originOk = allowed.includes(origin);

    if (request.method === 'OPTIONS') {
      return originOk ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    }
    if (request.method !== 'POST') return json(405, { error: 'POST only' }, originOk ? origin : null);
    if (!originOk) return json(403, { error: '허용되지 않은 출처입니다' });
    if (!env.GEMINI_API_KEY) return json(500, { error: '서버에 API 키가 설정되지 않았습니다' }, origin);

    if (env.CLASS_CODE) {
      const code = request.headers.get('x-class-code') || '';
      if (!safeEqual(code, env.CLASS_CODE)) return json(401, { error: '수업 코드가 올바르지 않습니다' }, origin);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (rateLimited(ip)) return json(429, { error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요' }, origin);

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: '요청이 너무 큽니다' }, origin);

    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { error: 'JSON 형식 오류' }, origin); }

    const model = String(body.model || '');
    if (!ALLOWED_MODELS.has(model)) return json(400, { error: '허용되지 않은 모델입니다' }, origin);

    // 필요한 필드만 골라 재구성 (tools, systemInstruction 등 임의 기능은 전달하지 않음)
    const parts = body?.contents?.[0]?.parts;
    if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS) {
      return json(400, { error: 'contents 형식 오류' }, origin);
    }
    const cleanParts = [];
    for (const p of parts) {
      if (typeof p?.text === 'string') {
        if (p.text.length > 8000) return json(400, { error: '프롬프트가 너무 깁니다' }, origin);
        cleanParts.push({ text: p.text });
      } else if (p?.inline_data && ALLOWED_MIME.has(p.inline_data.mime_type) && typeof p.inline_data.data === 'string') {
        cleanParts.push({ inline_data: { mime_type: p.inline_data.mime_type, data: p.inline_data.data } });
      } else {
        return json(400, { error: '지원하지 않는 입력입니다' }, origin);
      }
    }

    const payload = {
      contents: [{ parts: cleanParts }],
      generationConfig: {
        response_mime_type: 'application/json',
        temperature: 0.4,
        maxOutputTokens: MAX_OUTPUT_TOKENS
      }
    };

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(payload)
      }
    );

    if (!upstream.ok) {
      // 상세 원인은 Worker 로그에만 남기고 브라우저에는 요약만 전달
      console.log('upstream error', upstream.status, (await upstream.text()).slice(0, 300));
      return json(502, { error: `AI 서버 오류 (${upstream.status})` }, origin);
    }
    return new Response(upstream.body, {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...cors(origin) }
    });
  }
};
