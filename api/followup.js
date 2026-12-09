// POST /api/followup  就同一卦追问（流式），每卦最多 3 次
// 请求体：{ question, lines, reading: {guaCi, xiangYi, answer, advice}, followups: [{q, a}], ask }
const Core = require('../public/iching-core.js');
const { buildFollowupPrompt } = require('../lib/prompts.js');
const { guard, fail } = require('../lib/guard.js');
const { streamTo } = require('../lib/anthropic.js');

const MAX_FOLLOWUPS = 3;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

module.exports = async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const body = req.body || {};
  const question = str(body.question, 500);
  const ask = str(body.ask, 200);
  if (!question || !ask) return fail(res, 400, '问题为空');
  if (!Core.isValidLines(body.lines)) return fail(res, 400, '卦象数据不正确');
  const r = body.reading || {};
  const reading = { guaCi: str(r.guaCi, 1200), xiangYi: str(r.xiangYi, 1500), answer: str(r.answer, 1200), advice: str(r.advice, 1200) };
  const prev = Array.isArray(body.followups) ? body.followups : [];
  if (prev.length >= MAX_FOLLOWUPS) return fail(res, 400, '这一卦已追问三次，可以重新起卦');
  const followups = prev.map(f => ({ q: str(f && f.q, 200), a: str(f && f.a, 1200) })).filter(f => f.q);

  const cast = Core.buildCast(body.lines);
  try {
    await streamTo(req, res, buildFollowupPrompt(cast, question, reading, followups, ask), { maxTokens: 1200, webSearch: true });
  } catch (err) {
    console.error('追问失败', err);
    if (res.headersSent) { try { res.end(); } catch {} return; }
    fail(res, 500, '解读服务暂时不可用');
  }
};
module.exports.config = { maxDuration: 60 };
