// 调用 Claude：模型与工具只在这里决定，前端改不了
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const API_URL = process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com/v1/messages';
const WEB_SEARCH = { type: 'web_search_20250305', name: 'web_search', max_uses: 3 };

function payload(prompt, { maxTokens, stream, webSearch }) {
  const p = {
    model: MODEL,
    max_tokens: maxTokens,
    stream: !!stream,
    thinking: { type: 'between_tools' },   // 本模型关闭思考的写法：工具调用之间的简短说明以 thinking 块返回，前端只取正文
    messages: [{ role: 'user', content: prompt }],
  };
  if (webSearch) p.tools = [WEB_SEARCH];
  return p;
}

function upstream(body) {
  return fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });
}

// 流式：把 Anthropic 的 SSE 原样转给浏览器
async function streamTo(req, res, prompt, opts) {
  const up = await upstream(payload(prompt, { ...opts, stream: true }));
  if (!up.ok) {
    const errText = await up.text();
    console.error('Claude 接口报错', up.status, errText);
    res.status(up.status >= 500 ? 502 : up.status);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ error: { message: '解读服务暂时不可用' } }));
  }
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const reader = up.body.getReader();
  let closed = false;
  req.on && req.on('close', () => { closed = true; try { reader.cancel(); } catch {} });   // 用户关页面就停，省 token
  while (true) {
    const { value, done } = await reader.read();
    if (done || closed) break;
    res.write(Buffer.from(value));
  }
  return res.end();
}

// 非流式：拿到完整文本
async function complete(prompt, opts) {
  const up = await upstream(payload(prompt, { ...opts, stream: false }));
  if (!up.ok) {
    const errText = await up.text();
    console.error('Claude 接口报错', up.status, errText);
    throw new Error('upstream ' + up.status);
  }
  const data = await up.json();
  return (data.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('\n');
}

module.exports = { streamTo, complete };
