/* 起卦与断卦规则（前后端共用）
 * 浏览器里挂在 window.IchingCore；Node 里 module.exports
 * 依赖 hexagrams.js（浏览器先加载它；Node 里自动 require）
 */
(function (root) {
const HEXAGRAMS = (typeof module !== 'undefined' && module.exports)
  ? require('./hexagrams.js')
  : root.HEXAGRAMS;

const HEX_INDEX = {};
HEXAGRAMS.forEach(h => { HEX_INDEX[h.lines.join('')] = h; });

// ============================================================
// 铜钱起卦法
// 每爻投三枚铜钱：字=3，花=2，三枚之和：
//   6 老阴（变）1/8   7 少阳 3/8   8 少阴 3/8   9 老阳（变）1/8
// ============================================================
const LINE_LABEL = { 6: '老阴 ●', 7: '少阳 —', 8: '少阴 --', 9: '老阳 ○' };
const LINE_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];

function randomBit() {
  const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
  if (c) { const a = new Uint8Array(1); c.getRandomValues(a); return a[0] & 1; }
  return Math.random() < 0.5 ? 1 : 0;
}
function throwCoin() { return randomBit() ? 3 : 2; }
function castOneLine() { return throwCoin() + throwCoin() + throwCoin(); }

// 爻值 → 本卦阴阳：7/9 阳(1)，6/8 阴(0)
function toYin(v) { return (v === 7 || v === 9) ? 1 : 0; }
// 变爻：老阳→阴，老阴→阳
function toChanged(v) { if (v === 9) return 0; if (v === 6) return 1; return toYin(v); }

function findHex(linesArr) { return HEX_INDEX[linesArr.join('')] || null; }
function hexByNum(n) { return HEXAGRAMS[n - 1] || null; }

function isValidLines(lineValues) {
  return Array.isArray(lineValues) && lineValues.length === 6 &&
    lineValues.every(v => v === 6 || v === 7 || v === 8 || v === 9);
}

// 由六次投掷结果推出本卦、变卦、动爻
function buildCast(lineValues) {
  const mainHex = findHex(lineValues.map(toYin));
  const movingIdxs = [];
  lineValues.forEach((v, i) => { if (v === 6 || v === 9) movingIdxs.push(i); });
  const changedHex = movingIdxs.length ? findHex(lineValues.map(toChanged)) : null;
  return { lineValues, mainHex, changedHex, movingIdxs };
}

// ============================================================
// 变占取断法度（朱熹《易学启蒙》）
// 返回 { rule: 说明文字, primary: [[名, 原文], ...] 主断依据 }
// ============================================================
function judgeRule(mainHex, changedHex, movingIdxs) {
  const n = movingIdxs.length;
  const yao = (hex, i) => [hex.yao[i][0], hex.yao[i][1]];
  const stillIdxs = [0, 1, 2, 3, 4, 5].filter(i => !movingIdxs.includes(i));

  if (n === 0) return {
    rule: '六爻不变，以本卦卦辞占。',
    primary: [[`《${mainHex.title}》卦辞`, mainHex.guaCi]]
  };
  if (n === 1) return {
    rule: '一爻动，以本卦动爻爻辞占。',
    primary: [yao(mainHex, movingIdxs[0])]
  };
  if (n === 2) {
    const upper = movingIdxs[1], lower = movingIdxs[0];
    return {
      rule: `二爻动，以本卦两动爻爻辞占，而以上者「${mainHex.yao[upper][0]}」为主，下者「${mainHex.yao[lower][0]}」为辅。`,
      primary: [yao(mainHex, upper), yao(mainHex, lower)]
    };
  }
  if (n === 3) return {
    rule: `三爻动，以本卦与变卦卦辞合占：本卦《${mainHex.title}》为贞（现状、根基），变卦《${changedHex.title}》为悔（走向、结果），以本卦为主。动爻爻辞仅作参照。`,
    primary: [[`《${mainHex.title}》卦辞`, mainHex.guaCi], [`《${changedHex.title}》卦辞`, changedHex.guaCi]]
  };
  if (n === 4) {
    const lo = stillIdxs[0], hi = stillIdxs[1];
    return {
      rule: `四爻动，以变卦《${changedHex.title}》中两不变之爻爻辞占，而以下者「${changedHex.yao[lo][0]}」为主，上者「${changedHex.yao[hi][0]}」为辅。`,
      primary: [yao(changedHex, lo), yao(changedHex, hi)]
    };
  }
  if (n === 5) {
    const i = stillIdxs[0];
    return {
      rule: `五爻动，以变卦《${changedHex.title}》中唯一不变之爻「${changedHex.yao[i][0]}」的爻辞占。`,
      primary: [yao(changedHex, i)]
    };
  }
  if (mainHex.yong) return {
    rule: `六爻皆动，${mainHex.name}卦以「${mainHex.yong[0]}」辞占，不取各爻爻辞。`,
    primary: [[mainHex.yong[0], mainHex.yong[1]]]
  };
  return {
    rule: `六爻皆动，以变卦《${changedHex.title}》卦辞占。`,
    primary: [[`《${changedHex.title}》卦辞`, changedHex.guaCi]]
  };
}

// ============================================================
// 今日一卦：按香港日期算出固定一卦，同一天所有人相同
// ============================================================
function hkDate(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d || new Date());
}
function dailyHexNum(dateStr) {
  let h = 0x811c9dc5;                         // FNV-1a
  const s = 'iching:' + dateStr;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h % 64) + 1;
}

// ============================================================
// 解析 AI 输出的分段：TAG_START ... TAG_END
// isFinal=false 时允许最后一段未收尾（流式渲染用）
// 返回 { TAG: { text, done } }
// ============================================================
function parseSections(fullText, tags, isFinal) {
  const out = {};
  tags.forEach(tag => {
    const s = tag + '_START', e = tag + '_END';
    const si = fullText.indexOf(s);
    if (si === -1) return;
    const bodyStart = si + s.length;
    const ei = fullText.indexOf(e, bodyStart);
    if (ei !== -1) { out[tag] = { text: fullText.slice(bodyStart, ei).trim(), done: true }; return; }
    // 没写 END：若下一段已开始，就当本段结束
    const nexts = tags.map(t => fullText.indexOf(t + '_START', bodyStart)).filter(i => i !== -1);
    if (nexts.length) { out[tag] = { text: fullText.slice(bodyStart, Math.min(...nexts)).trim(), done: true }; return; }
    let partial = fullText.slice(bodyStart);
    if (!isFinal) partial = partial.replace(/\n?[A-Z_]{0,12}$/, '');   // 去掉写了一半的标签
    partial = partial.replace(/^\s+/, '');
    if (isFinal) partial = partial.trim();
    if (partial || !isFinal) out[tag] = { text: partial, done: !!isFinal };
  });
  return out;
}

const api = {
  HEXAGRAMS, LINE_LABEL, LINE_NAMES,
  castOneLine, toYin, toChanged, findHex, hexByNum, isValidLines, buildCast,
  judgeRule, hkDate, dailyHexNum, parseSections
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.IchingCore = api;
})(typeof window !== 'undefined' ? window : this);
