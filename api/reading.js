// POST /api/reading  起卦解读（流式）
// 请求体：{ question: string, lines: [6 个 6/7/8/9，初爻在前] }
const Core = require('../public/iching-core.js');
const { buildReadingPrompt } = require('../lib/prompts.js');
const { guard, fail } = require('../lib/guard.js');
const { streamTo } = require('../lib/anthropic.js');

module.exports = async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const body = req.body || {};
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 500) return fail(res, 400, '问题为空或过长');
  if (!Core.isValidLines(body.lines)) return fail(res, 400, '卦象数据不正确');

  const cast = Core.buildCast(body.lines);
  try {
    await streamTo(req, res, buildReadingPrompt(cast, question), { maxTokens: 2600, webSearch: true });
  } catch (err) {
    console.error('解读失败', err);
    if (res.headersSent) { try { res.end(); } catch {} return; }
    fail(res, 500, '解读服务暂时不可用');
  }
};
module.exports.config = { maxDuration: 60 };
