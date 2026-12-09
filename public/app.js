// 易经问道 · 页面逻辑（版本二）
// 卦象数据见 hexagrams.js，起卦与取断规则见 iching-core.js；
// 解读提示词在服务器端（lib/prompts.js），前端只传问题和六爻。
const Core = window.IchingCore;
const { LINE_LABEL, LINE_NAMES } = Core;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
let _toastTimer = null;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
const loadingHtml = (tip) => `<div class="loading"><span>${tip}</span><span class="dots"><i></i><i></i><i></i></span></div>`;

let current = null;   // { id, question, lines, cast, reading, followups }

// ---------- 粒子 ----------
(function particles() {
  if (reduceMotion) return;
  const c = $('particles');
  for (let i = 0; i < 22; i++) {
    const p = document.createElement('div');
    const size = 1 + Math.random() * 2;
    p.className = 'particle';
    p.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;--drift:${(Math.random() - 0.5) * 100}px;--o:${0.25 + Math.random() * 0.45};animation-duration:${9 + Math.random() * 14}s;animation-delay:${Math.random() * 14}s`;
    c.appendChild(p);
  }
})();

// ---------- 画卦 ----------
function drawHex(el, hex, movingIdxs, lineValues, withLabels) {
  el.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const moving = movingIdxs.includes(i);
    const row = document.createElement('div');
    row.className = 'hl' + (moving ? ' moving' : '');
    row.style.animationDelay = `${(5 - i) * 0.12}s`;
    const bar = hex.lines[i] === 1 ? '<b></b>' : '<b></b><b></b>';
    const mark = moving && lineValues ? (lineValues[i] === 9 ? '○' : '●') : '';
    row.innerHTML = `<span class="pos">${withLabels ? hex.yao[i][0] : ''}</span><span class="bar">${bar}</span><span class="mark">${mark}</span>`;
    el.appendChild(row);
  }
}
function miniHex(el, hex) {
  el.innerHTML = hex.lines.slice().reverse().map(l => l ? '<i><b></b></i>' : '<i><b></b><b></b></i>').join('');
}

// ---------- 首页 ----------
$('questionInput').addEventListener('input', (e) => { $('qCount').textContent = `${e.target.value.length} / 500`; });
$('castBtn').addEventListener('click', castHexagram);
$('resetBtn').addEventListener('click', resetAll);
$('retryBtn').addEventListener('click', () => current && requestReading());
$('followBtn').addEventListener('click', askFollowup);
$('followInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) askFollowup(); });
$('copyBtn').addEventListener('click', copyResultText);
$('imageBtn').addEventListener('click', (e) => saveResultImage(e.currentTarget));

// ---------- 起卦 ----------
const COMBOS = { 6: [[2, 2, 2]], 7: [[3, 2, 2], [2, 3, 2], [2, 2, 3]], 8: [[3, 3, 2], [3, 2, 3], [2, 3, 3]], 9: [[3, 3, 3]] };

async function castHexagram() {
  const ta = $('questionInput');
  const question = ta.value.trim();
  if (!question) {
    ta.focus();
    ta.style.borderColor = 'rgba(200,60,50,0.75)';
    setTimeout(() => { ta.style.borderColor = ''; }, 1600);
    return;
  }
  $('castBtn').disabled = true;
  const casting = $('casting');
  const rows = $('castingRows');
  rows.innerHTML = '';
  $('castingStatus').textContent = '虔心起卦，天机感应中……';
  casting.hidden = false;
  document.body.style.overflow = 'hidden';

  const lines = [];
  for (let i = 0; i < 6; i++) {
    await sleep(reduceMotion ? 60 : 180);
    const v = Core.castOneLine();
    lines.push(v);
    const combo = COMBOS[v][Math.floor(Math.random() * COMBOS[v].length)];
    const moving = v === 6 || v === 9;
    const row = document.createElement('div');
    row.className = 'coin-row';
    row.innerHTML = `<span class="pos">${LINE_NAMES[i]}</span><span class="coins">${combo.map(c =>
      `<span class="coin ${c === 3 ? 'zi' : 'hua'}"><span>${c === 3 ? '字' : '花'}</span></span>`).join('')}</span><span class="val${moving ? ' moving' : ''}">${LINE_LABEL[v]}${moving ? '　动' : ''}</span>`;
    rows.appendChild(row);
    $('castingStatus').textContent = `正在起${LINE_NAMES[i]}（${i + 1}/6）`;
    await sleep(reduceMotion ? 120 : 520);
  }
  $('castingStatus').textContent = '卦象已成';
  await sleep(reduceMotion ? 200 : 900);

  const cast = Core.buildCast(lines);
  casting.hidden = true;
  document.body.style.overflow = '';
  current = { id: Date.now(), question, lines, cast, reading: null, followups: [] };
  showResult(cast, question);
  requestReading();
}

function showResult(cast, question) {
  const { mainHex, changedHex, movingIdxs, lineValues } = cast;
  $('home').hidden = true;
  $('result').hidden = false;
  window.scrollTo({ top: 0 });

  $('questionChip').textContent = `「${question}」`;
  $('hexNum').textContent = `第${toChineseNum(mainHex.num)}卦`;
  $('hexName').textContent = mainHex.name;
  $('hexTitle').textContent = mainHex.title;
  setWatermark($('hexWatermark'), mainHex.name);
  drawHex($('hexLines'), mainHex, movingIdxs, lineValues, true);

  const change = $('hexChange');
  change.innerHTML = changedHex
    ? `<span>${movingIdxs.length === 6 ? '六爻皆动' : movingIdxs.map(i => mainHex.yao[i][0]).join('、') + (movingIdxs.length === 1 ? '一爻' : '') + '动'}</span>
       <svg width="22" height="10" viewBox="0 0 22 10" fill="none" stroke="#c9952a" stroke-width="1.2" aria-hidden="true"><path d="M0 5h20M16 1l4 4-4 4"/></svg>
       <span>变卦</span><strong>${escapeHtml(changedHex.title)}</strong>`
    : '<span>六爻皆静，以本卦卦辞为断</span>';

  // 主断依据
  const rule = Core.judgeRule(mainHex, changedHex, movingIdxs);
  const primaryNames = rule.primary.map(p => p[0]);
  let html = rule.primary.map(([n, t]) => `<p class="primary-row"><b>${escapeHtml(n)}</b>${escapeHtml(t)}</p>`).join('');
  const others = (movingIdxs.length === 6 && mainHex.yong) ? [] :
    movingIdxs.map(i => mainHex.yao[i]).filter(([n]) => !primaryNames.includes(n));
  if (others.length) html += others.map(([n, t]) => `<p class="other-row"><b>${escapeHtml(n)}</b>${escapeHtml(t)}</p>`).join('');
  $('primaryList').innerHTML = html;
  $('ruleText').textContent = '取断法度：' + rule.rule;
  $('guaCiRaw').textContent = mainHex.guaCi;

  $('retryBtn').hidden = true;
  $('followSection').hidden = true;
  $('followList').innerHTML = '';
  $('followInput').value = '';
}

function setWatermark(el, name) {
  el.textContent = name;
  el.style.fontSize = name.length > 1 ? '150px' : '';
}

function toChineseNum(n) {
  const d = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n < 10) return d[n];
  const t = Math.floor(n / 10), u = n % 10;
  return (t === 1 ? '' : d[t]) + '十' + d[u];
}

// ---------- 流式接口 ----------
async function streamApi(url, body, onText, onSearching) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error.message; } catch {}
    const err = new Error(msg || `接口返回 ${res.status}`);
    err.status = res.status;
    throw err;
  }
  let fullText = '';
  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('text/event-stream') || !res.body) {
    const data = await res.json();
    fullText = (data.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('\n');
    onText(fullText);
    return fullText;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buf = '', last = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buf.indexOf('\n\n')) !== -1) {
      const raw = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLines = raw.split('\n').filter(l => l.startsWith('data:'));
      if (!dataLines.length) continue;
      let evt;
      try { evt = JSON.parse(dataLines.map(l => l.slice(5).trim()).join('')); } catch { continue; }
      if (evt.type === 'error') throw new Error((evt.error && evt.error.message) || '解读中断');
      if (evt.type === 'content_block_start' && evt.content_block && onSearching) {
        if (evt.content_block.type === 'server_tool_use') onSearching(true);
        else if (evt.content_block.type === 'text') onSearching(false);
      }
      if (evt.type === 'content_block_delta' && evt.delta && evt.delta.type === 'text_delta') {
        fullText += evt.delta.text;
        const now = performance.now();
        if (now - last > 60) { onText(fullText); last = now; }
      }
    }
  }
  onText(fullText);
  return fullText;
}

function renderStream(el, text, done) {
  el.textContent = text;
  if (!done) { const c = document.createElement('span'); c.className = 'cursor'; el.appendChild(c); }
}

// ---------- 解读 ----------
const SECTIONS = [['GUACI', 'guaCiText', '正在推演'], ['XIANGYI', 'xiangYiText', '天机流转'], ['ANSWER', 'answerText', '卦象解读中'], ['ADVICE', 'adviceText', '指引显现']];

async function requestReading() {
  const run = current;
  $('retryBtn').hidden = true;
  $('followSection').hidden = true;
  SECTIONS.forEach(([, id, tip]) => { $(id).innerHTML = loadingHtml(tip); });
  const started = {};
  const tags = SECTIONS.map(s => s[0]);
  const render = (text, isFinal) => {
    if (run !== current) return;
    const parsed = Core.parseSections(text, tags, isFinal);
    SECTIONS.forEach(([tag, id]) => {
      const p = parsed[tag];
      if (!p || (!started[id] && !p.text && !p.done)) return;
      started[id] = true;
      renderStream($(id), p.text, p.done);
    });
  };
  const searching = (on) => SECTIONS.forEach(([, id, tip]) => {
    if (started[id]) return;
    const s = $(id).querySelector('.loading > span');
    if (s) s.textContent = on ? '查证时局，天机推演' : tip;
  });

  try {
    const text = await streamApi('/api/reading', { question: run.question, lines: run.lines }, t => render(t, false), searching);
    if (run !== current) return;
    render(text, true);
    const parsed = Core.parseSections(text, tags, true);
    const get = (t) => (parsed[t] && parsed[t].text) || '';
    if (!get('ANSWER')) throw new Error('解读内容不完整');
    SECTIONS.forEach(([tag, id]) => { if (!get(tag)) $(id).textContent = '（这一段没有生成出来）'; });
    run.reading = { guaCi: get('GUACI'), xiangYi: get('XIANGYI'), answer: get('ANSWER'), advice: get('ADVICE') };
    saveToHistory(run);
    showFollow();
  } catch (err) {
    if (run !== current) return;
    console.warn('解读失败', err);
    const { mainHex } = run.cast;
    const reason = err && err.status === 429 ? '起卦过于频繁，请稍候片刻' : '网络或服务暂时出了问题';
    $('guaCiText').textContent = '';
    $('xiangYiText').textContent = mainHex.desc;
    $('answerText').textContent = `这次解读没能生成出来（${reason}）。卦辞原文和主断依据都在上面，点「重新解读」再试一次，卦象不会变。`;
    $('adviceText').textContent = '';
    $('retryBtn').hidden = false;
  }
}

// ---------- 追问 ----------
const MAX_FOLLOWUPS = 3;
function showFollow() {
  $('followSection').hidden = false;
  renderFollowList();
  updateFollowForm();
}
function renderFollowList() {
  $('followList').innerHTML = current.followups.map(f =>
    `<div class="follow-item"><p class="follow-q">问：${escapeHtml(f.q)}</p><div class="ai-text">${escapeHtml(f.a)}</div></div>`).join('');
}
function updateFollowForm() {
  const left = MAX_FOLLOWUPS - current.followups.length;
  $('followForm').hidden = left <= 0;
  $('followHint').textContent = `这一卦还可以追问 ${left} 次`;
}
async function askFollowup() {
  const run = current;
  if (!run || !run.reading || $('followBtn').disabled) return;
  const input = $('followInput');
  const ask = input.value.trim();
  if (!ask) { input.focus(); return; }
  if (run.followups.length >= MAX_FOLLOWUPS) return;
  $('followBtn').disabled = true; input.disabled = true;
  const item = document.createElement('div');
  item.className = 'follow-item';
  item.innerHTML = `<p class="follow-q">问：${escapeHtml(ask)}</p><div class="ai-text">${loadingHtml('就卦再推')}</div>`;
  $('followList').appendChild(item);
  const textEl = item.querySelector('.ai-text');
  try {
    const text = await streamApi('/api/followup',
      { question: run.question, lines: run.lines, reading: run.reading, followups: run.followups, ask },
      t => { if (run === current && t) renderStream(textEl, t, false); },
      on => { const s = textEl.querySelector('.loading > span'); if (s) s.textContent = on ? '查证时局' : '就卦再推'; });
    if (run !== current) return;
    if (!text.trim()) throw new Error('empty');
    run.followups.push({ q: ask, a: text.trim() });
    input.value = '';
    renderFollowList();
    saveToHistory(run);
  } catch (err) {
    if (run !== current) return;
    item.remove();
    showToast(err.status === 429 ? '追问过于频繁，请稍候片刻' : (err.status === 400 && err.message) || '追问没有成功，请再试一次');
  } finally {
    $('followBtn').disabled = false; input.disabled = false;
    if (run === current) updateFollowForm();
  }
}

// ---------- 重置 ----------
function resetAll() {
  current = null;
  $('result').hidden = true;
  $('home').hidden = false;
  $('questionInput').value = '';
  $('qCount').textContent = '0 / 500';
  $('castBtn').disabled = false;
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
}

// ---------- 复制 / 存图 ----------
function collectResultText() {
  const run = current;
  const { mainHex, changedHex, movingIdxs } = run.cast;
  const rule = Core.judgeRule(mainHex, changedHex, movingIdxs);
  const txt = (id) => { const c = $(id).cloneNode(true); c.querySelectorAll('.cursor,.loading').forEach(n => n.remove()); return c.textContent.trim(); };
  const out = ['【易经问道】', `问：${run.question}`, '', `本卦：第${mainHex.num}卦《${mainHex.title}》`];
  if (changedHex) out.push(`变卦：《${changedHex.title}》`);
  out.push('', '主断依据：', ...rule.primary.map(([n, t]) => `  ${n}：${t}`), `  ${rule.rule}`);
  out.push('', '【卦辞】', mainHex.guaCi, txt('guaCiText'), '', '【象义】', txt('xiangYiText'), '', '【针对所问】', txt('answerText'), '', '【趋吉避凶】', txt('adviceText'));
  if (run.followups.length) { out.push('', '【追问】'); run.followups.forEach(f => out.push(`问：${f.q}`, f.a, '')); }
  out.push('', new Date().toLocaleString('zh-CN'));
  return out.join('\n');
}
async function copyResultText() {
  if (!current) return;
  const text = collectResultText();
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    showToast('已复制全文');
  } catch { showToast('复制失败，请手动选择文字复制'); }
}
let _h2c = null;
function loadHtml2Canvas() {
  if (window.html2canvas) return Promise.resolve();
  if (_h2c) return _h2c;
  _h2c = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    s.onload = resolve;
    s.onerror = () => { _h2c = null; reject(new Error('html2canvas 加载失败')); };
    document.head.appendChild(s);
  });
  return _h2c;
}
async function saveResultImage(btn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '生成中…';
  try {
    await loadHtml2Canvas();
    const target = $('capture');
    target.querySelectorAll('.cursor').forEach(n => n.remove());
    const canvas = await html2canvas(target, {
      backgroundColor: '#140d06',
      scale: Math.min(2, window.devicePixelRatio || 1) * 1.25,
      useCORS: true, logging: false,
      ignoreElements: el => el.classList && el.classList.contains('no-capture'),
    });
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('生成图片失败');
    const url = URL.createObjectURL(blob);
    const name = `易经问道_${current.cast.mainHex.name}卦_${Core.hkDate()}.png`;
    if (/iPad|iPhone|iPod/.test(navigator.userAgent)) { window.open(url, '_blank'); showToast('长按图片即可保存到相册'); }
    else { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); showToast('图片已保存'); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { console.error(e); showToast('生成图片失败，请稍后重试'); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// ---------- 弹出页 ----------
let _lastFocus = null;
function openSheet(id) {
  _lastFocus = document.activeElement;
  if (id === 'historyPanel') renderHistory();
  if (id === 'dictPanel') renderDict();
  if (id === 'dailyPanel') openDaily();
  $(id).hidden = false;
  $(id).scrollTop = 0;
  document.body.style.overflow = 'hidden';
  const close = $(id).querySelector('[data-close]');
  if (close) close.focus();
}
function closeSheet(id) {
  $(id).hidden = true;
  if (!document.querySelector('.sheet:not([hidden])')) document.body.style.overflow = '';
  if (_lastFocus) _lastFocus.focus();
}
document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openSheet(b.dataset.open)));
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.closest('.sheet').id)));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = Array.from(document.querySelectorAll('.sheet:not([hidden])')).pop();
  if (open) closeSheet(open.id);
});

// ---------- 问卦记录 ----------
const HISTORY_KEY = 'iching_history';
function getHistory() { try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; } }
function saveToHistory(run) {
  const { mainHex, changedHex, movingIdxs } = run.cast;
  const r = run.reading || {};
  const rec = {
    id: run.id,
    time: new Date(run.id).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
    question: run.question, lines: run.lines,
    hexNum: mainHex.num, hexName: mainHex.name, hexTitle: mainHex.title,
    changedName: changedHex ? changedHex.name : null, changedTitle: changedHex ? changedHex.title : null,
    movingCount: movingIdxs.length,
    guaCi: r.guaCi || '', xiangYi: r.xiangYi || '', answer: r.answer || '', advice: r.advice || '',
    followups: run.followups.slice(),
  };
  const list = getHistory().filter(x => x.id !== rec.id);
  list.unshift(rec);
  if (list.length > 50) list.splice(50);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch (e) { console.warn(e); }
}
function renderHistory() {
  const list = getHistory();
  const box = $('historyList');
  if (!list.length) { box.innerHTML = '<p class="empty">还没有问卦记录<br>起卦后会自动保存在这里</p>'; return; }
  const sec = (label, text) => text ? `<h4>${escapeHtml(label)}</h4>${escapeHtml(text)}` : '';
  box.innerHTML = list.map(r => `
    <article class="card h-item">
      <div class="h-head">
        <span class="h-name">${escapeHtml(r.hexName)}</span>
        <span class="h-sub">${escapeHtml(r.hexTitle)}${r.changedTitle ? '，之' + escapeHtml(r.changedTitle) : ''}</span>
        <span class="h-time">${escapeHtml(r.time)}</span>
      </div>
      <p class="h-q">「${escapeHtml(r.question)}」</p>
      <button type="button" class="h-toggle" aria-expanded="false" data-toggle="${r.id}">展开解读</button>
      <div class="h-body" id="hb${r.id}" hidden>${sec('卦辞', r.guaCi)}${sec('象义', r.xiangYi)}${sec('针对所问', r.answer)}${sec('趋吉避凶', r.advice)}${(r.followups || []).map(f => sec('追问：' + f.q, f.a)).join('')}
        <div class="h-actions"><button type="button" class="h-del" data-del="${r.id}">删除这条记录</button></div>
      </div>
    </article>`).join('');
}
$('historyList').addEventListener('click', (e) => {
  const t = e.target.closest('[data-toggle]');
  if (t) {
    const body = $('hb' + t.dataset.toggle);
    body.hidden = !body.hidden;
    t.setAttribute('aria-expanded', String(!body.hidden));
    t.textContent = body.hidden ? '展开解读' : '收起';
    return;
  }
  const d = e.target.closest('[data-del]');
  if (d && confirm('删除这一条问卦记录？')) {
    const id = +d.dataset.del;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(getHistory().filter(r => r.id !== id)));
    renderHistory();
  }
});

// ---------- 卦典 ----------
let _dictReady = false;
function renderDict() {
  if (_dictReady) return;
  $('dictGrid').innerHTML = Core.HEXAGRAMS.map(h =>
    `<button type="button" class="dict-cell" data-num="${h.num}" aria-pressed="false" aria-label="第${h.num}卦 ${escapeHtml(h.title)}">${escapeHtml(h.name)}<small>${h.num}</small></button>`).join('');
  _dictReady = true;
}
function showDictEntry(num) {
  const h = Core.hexByNum(num);
  document.querySelectorAll('.dict-cell').forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.num === num)));
  $('dictDetail').innerHTML = `
    <section class="card hex-card">
      <span class="watermark hex-watermark" aria-hidden="true" style="font-size:${h.name.length > 1 ? 150 : 220}px">${escapeHtml(h.name)}</span>
      <div class="hex-num">第${toChineseNum(h.num)}卦</div>
      <div class="hex-lines" id="dictLines"></div>
      <h3 class="hex-name">${escapeHtml(h.name)}</h3>
      <div class="hex-title">${escapeHtml(h.title)}</div>
    </section>
    <section class="card"><h3 class="tag">卦辞</h3><p class="raw">${escapeHtml(h.guaCi)}</p><div class="ai-text">${escapeHtml(h.desc)}</div></section>
    <section class="card"><h3 class="tag">爻辞</h3>
      ${h.yao.slice().reverse().map(([n, t]) => `<p class="dict-yao"><b>${escapeHtml(n)}</b>${escapeHtml(t)}</p>`).join('')}
      ${h.yong ? `<p class="dict-yao"><b>${escapeHtml(h.yong[0])}</b>${escapeHtml(h.yong[1])}</p>` : ''}
    </section>`;
  drawHex($('dictLines'), h, [], null, true);
  $('dictDetail').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}
$('dictGrid').addEventListener('click', (e) => { const c = e.target.closest('.dict-cell'); if (c) showDictEntry(+c.dataset.num); });
$('dictSearch').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  document.querySelectorAll('.dict-cell').forEach(c => {
    const h = Core.hexByNum(+c.dataset.num);
    c.hidden = q && !(h.title.includes(q) || h.name.includes(q) || String(h.num) === q);
  });
});

// ---------- 今日一卦 ----------
const today = Core.hkDate();
const todayHex = Core.hexByNum(Core.dailyHexNum(today));
const DAILY = [['GUACI', 'dGuaCi'], ['XIANGYI', 'dXiangYi'], ['ANSWER', 'dAnswer'], ['ADVICE', 'dAdvice']];

miniHex($('deLines'), todayHex);
$('deTitle').textContent = todayHex.title;
$('deGuaCi').textContent = todayHex.guaCi;
$('dailyEntry').addEventListener('click', () => openSheet('dailyPanel'));
$('dRetry').addEventListener('click', () => loadDaily(true));

function openDaily() {
  const [y, m, d] = today.split('-');
  $('dNum').textContent = `${+m}月${+d}日　第${toChineseNum(todayHex.num)}卦`;
  $('dName').textContent = todayHex.name;
  $('dTitle').textContent = todayHex.title;
  setWatermark($('dWatermark'), todayHex.name);
  $('dGuaCiRaw').textContent = todayHex.guaCi;
  drawHex($('dLines'), todayHex, [], null, true);
  loadDaily(false);
}
let _dailyBusy = false;
async function loadDaily(force) {
  const key = 'iching_daily_' + today;
  let data = null;
  if (!force) { try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch {} }
  const show = (s) => DAILY.forEach(([t, id]) => { $(id).textContent = s[t] || ''; });
  $('dRetry').hidden = true;
  if (data && data.sections) return show(data.sections);
  if (_dailyBusy) return;
  _dailyBusy = true;
  DAILY.forEach(([, id]) => { $(id).innerHTML = loadingHtml('今日卦意推演中'); });
  try {
    const res = await fetch('/api/daily?d=' + today);
    if (!res.ok) throw new Error('daily ' + res.status);
    data = await res.json();
    if (!data.sections) throw new Error('bad data');
    try {
      Object.keys(localStorage).filter(k => k.startsWith('iching_daily_') && k !== key).forEach(k => localStorage.removeItem(k));
      localStorage.setItem(key, JSON.stringify(data));
    } catch {}
    show(data.sections);
  } catch (err) {
    console.warn('今日一卦获取失败', err);
    DAILY.forEach(([, id]) => { $(id).textContent = ''; });
    $('dXiangYi').textContent = todayHex.desc;
    $('dAnswer').textContent = '今日解读暂时没有获取到。卦辞原文在上面，可以点下方按钮再试一次。';
    $('dRetry').hidden = false;
  } finally { _dailyBusy = false; }
}
