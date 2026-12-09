// Vercel Serverless Function (CommonJS)
// 作用：代理转发请求到 Anthropic API，支持流式（SSE）透传
//
// 相比旧版新增的三层防护：
//   1. 来源校验：只接受来自本站域名（或环境变量 ALLOWED_ORIGINS 里列出的域名）的请求，
//      别人拿到 /api/chat 地址直接 POST 会被 403 拒绝。
//   2. 频率限制：同一 IP 每分钟最多 RATE_LIMIT 次（默认 8），超过返回 429。
//      注意：Vercel 无状态函数的内存不跨实例共享，所以这只是"尽力而为"的限流，
//      能挡住绝大多数脚本刷接口，但不是绝对可靠。要做严格限流需接 Upstash/KV。
//   3. 请求体校验：只允许我们前端会用到的字段，且限制 prompt 长度，防止有人拿它当通用 API 用。
//
// 环境变量（Vercel 项目 Settings → Environment Variables）：
//   ANTHROPIC_API_KEY   必填
//   ALLOWED_ORIGINS     选填，逗号分隔的额外允许来源，如 https://example.com,https://www.example.com
//                       不填时默认只允许"当前请求的 host"（即部署域名本身）以及 localhost
//   RATE_LIMIT          选填，每 IP 每分钟允许次数，默认 8

const RATE_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map(); // ip -> [timestamps]

function getClientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.length) return xf.split(',')[0].trim();
  return req.socket && req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip, limit) {
  const now = Date.now();
  const arr = (rateBuckets.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (arr.length >= limit) { rateBuckets.set(ip, arr); return true; }
  arr.push(now);
  rateBuckets.set(ip, arr);
  // 防止 Map 无限增长
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) { if (!v.length || now - v[v.length - 1] > RATE_WINDOW_MS) rateBuckets.delete(k); }
  }
  return false;
}

function isAllowedOrigin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const allowed = new Set([
    `https://${host}`,
    `http://${host}`,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  (process.env.ALLOWED_ORIGINS || '')
    .split(',').map(s => s.trim()).filter(Boolean)
    .forEach(o => allowed.add(o.replace(/\/$/, '')));

  const origin  = req.headers.origin;
  const referer = req.headers.referer;

  if (origin) return allowed.has(origin.replace(/\/$/, ''));
  if (referer) {
    try { const u = new URL(referer); return allowed.has(`${u.protocol}//${u.host}`); } catch { return false; }
  }
  // 浏览器发 POST 一定会带 Origin；没有 Origin 也没有 Referer 基本就是脚本/curl，直接拒
  return false;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: { message: 'Method not allowed' } });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: { message: 'Forbidden origin' } });
  }

  const limit = parseInt(process.env.RATE_LIMIT || '8', 10);
  if (isRateLimited(getClientIp(req), limit)) {
    return res.status(429).json({ error: { message: '起卦过于频繁，请稍候片刻再试' } });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: 'API key not configured' } });
  }

  // 请求体白名单：只透传前端会用到的字段
  const body = req.body || {};
  const messages = Array.isArray(body.messages) ? body.messages : null;
  if (!messages || messages.length !== 1 || messages[0].role !== 'user' || typeof messages[0].content !== 'string') {
    return res.status(400).json({ error: { message: 'Bad request' } });
  }
  if (messages[0].content.length > 8000) {
    return res.status(413).json({ error: { message: 'Prompt too long' } });
  }
  const payload = {
    model:      typeof body.model === 'string' ? body.model : 'claude-sonnet-5-5',
    max_tokens: Math.min(parseInt(body.max_tokens, 10) || 2200, 4000),
    messages,
    stream:     body.stream === true,
  };
  if (body.thinking) payload.thinking = body.thinking;
  if (Array.isArray(body.tools)) payload.tools = body.tools;

  try {
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
    });

    // 上游报错（余额不足、模型名错误、限流等）：原样透传 JSON 和状态码
    if (!upstream.ok) {
      const errText = await upstream.text();
      res.status(upstream.status);
      res.setHeader('Content-Type', 'application/json');
      return res.end(errText);
    }

    // 非流式：整包 JSON 返回
    if (!payload.stream) {
      const data = await upstream.json();
      return res.status(200).json(data);
    }

    // 流式：把 Anthropic 的 SSE 逐块写回给浏览器
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const reader = upstream.body.getReader();
    // 客户端断开时停止读上游，省 token
    let closed = false;
    req.on && req.on('close', () => { closed = true; try { reader.cancel(); } catch {} });

    while (true) {
      const { value, done } = await reader.read();
      if (done || closed) break;
      res.write(Buffer.from(value));
    }
    return res.end();

  } catch (err) {
    console.error('API转发失败:', err);
    if (res.headersSent) { try { res.end(); } catch {} return; }
    return res.status(500).json({ error: { message: err.message } });
  }
};

// 允许函数最长运行 60 秒（Hobby 计划上限），流式解读一般 20-40 秒
module.exports.config = { maxDuration: 60 };
