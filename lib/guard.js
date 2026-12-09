// 接口防护：来源校验 + 简单限流
//
// 环境变量（Vercel 项目 Settings → Environment Variables）：
//   ANTHROPIC_API_KEY   必填
//   ALLOWED_ORIGINS     选填，逗号分隔的额外允许来源，如 https://example.com
//                       不填时只允许当前部署域名本身和 localhost
//   RATE_LIMIT          选填，每 IP 每分钟允许次数，默认 8
//
// 注意：Vercel 函数实例之间不共享内存，所以限流只是「尽力而为」，
// 能挡住大多数脚本刷接口；要严格限流需另接 Redis 一类的存储。

const RATE_WINDOW_MS = 60 * 1000;
const buckets = new Map();

function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.length) return xf.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimited(req) {
  const limit = parseInt(process.env.RATE_LIMIT || '8', 10);
  const ip = clientIp(req);
  const now = Date.now();
  const arr = (buckets.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (arr.length >= limit) { buckets.set(ip, arr); return true; }
  arr.push(now);
  buckets.set(ip, arr);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > RATE_WINDOW_MS) buckets.delete(k);
  }
  return false;
}

function allowedOrigin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const allowed = new Set([`https://${host}`, `http://${host}`, 'http://localhost:3000', 'http://127.0.0.1:3000']);
  (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
    .forEach(o => allowed.add(o.replace(/\/$/, '')));
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (origin) return allowed.has(origin.replace(/\/$/, ''));
  if (referer) {
    try { const u = new URL(referer); return allowed.has(`${u.protocol}//${u.host}`); } catch { return false; }
  }
  return false;   // 既无 Origin 也无 Referer，基本是脚本
}

function fail(res, status, message) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error: { message } });
}

// 通过返回 true；不通过时已写好响应并返回 false
function guard(req, res, method) {
  if (req.method !== method) { fail(res, 405, 'Method not allowed'); return false; }
  if (!allowedOrigin(req)) { fail(res, 403, 'Forbidden origin'); return false; }
  if (rateLimited(req)) { fail(res, 429, '起卦过于频繁，请稍候片刻再试'); return false; }
  if (!process.env.ANTHROPIC_API_KEY) { fail(res, 500, 'API key not configured'); return false; }
  return true;
}

module.exports = { guard, fail };
