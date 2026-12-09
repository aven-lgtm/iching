// GET /api/daily?d=YYYY-MM-DD  今日一卦解读
// 同一天的结果由 Vercel 的 CDN 缓存：当天第一个点开的人触发一次 AI，
// 之后的人直接读缓存；没人点就不调用。
// 只接受香港时间的昨天、今天、明天，防止有人刷任意日期消耗额度。
const Core = require('../public/iching-core.js');
const { buildDailyPrompt } = require('../lib/prompts.js');
const { guard, fail } = require('../lib/guard.js');
const { complete } = require('../lib/anthropic.js');

const TAGS = ['GUACI', 'XIANGYI', 'ANSWER', 'ADVICE'];

function nearbyDates() {
  const now = Date.now();
  return [-1, 0, 1].map(k => Core.hkDate(new Date(now + k * 86400000)));
}

module.exports = async function handler(req, res) {
  if (!guard(req, res, 'GET')) return;
  const d = String((req.query && req.query.d) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !nearbyDates().includes(d)) return fail(res, 400, '日期不正确');

  const num = Core.dailyHexNum(d);
  const hex = Core.hexByNum(num);
  try {
    const text = await complete(buildDailyPrompt(hex, d), { maxTokens: 1800, webSearch: false });
    const parsed = Core.parseSections(text, TAGS, true);
    const sections = {};
    TAGS.forEach(t => { sections[t] = parsed[t] ? parsed[t].text : ''; });
    if (!sections.ANSWER) throw new Error('解析失败');
    // 浏览器不缓存（前端自己存 localStorage），CDN 缓存两天
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=172800');
    return res.status(200).json({ date: d, num, sections });
  } catch (err) {
    console.error('今日一卦生成失败', err);
    return fail(res, 502, '今日解读暂时没生成出来，稍后再试');
  }
};
module.exports.config = { maxDuration: 60 };
