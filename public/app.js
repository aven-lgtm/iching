// 易经问道 · 页面逻辑（版本一：原视觉）
// 卦象数据见 hexagrams.js，起卦与取断规则见 iching-core.js；
// 解读提示词在服务器端（lib/prompts.js），前端只传问题和六爻。
const Core = window.IchingCore;
const { LINE_LABEL, LINE_NAMES } = Core;

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

let _toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 当前这一卦的全部状态
let current = null;   // { id, question, lines, cast, reading, followups, saved }

// ============================================================
// 粒子
// ============================================================
(function createParticles() {
  const c = document.getElementById('particles');
  for (let i = 0; i < 25; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    p.style.cssText = `left:${Math.random()*100}%;width:${1+Math.random()*2}px;height:${1+Math.random()*2}px;--drift:${(Math.random()-0.5)*100}px;animation-duration:${8+Math.random()*15}s;animation-delay:${Math.random()*15}s;opacity:${0.2+Math.random()*0.5}`;
    c.appendChild(p);
  }
})();

// ============================================================
// 铜钱动画：逐爻显示
// ============================================================
function renderCoinRow(lineResults, revealIdx) {
  const container = document.getElementById('yarrowContainer');
  container.innerHTML = '';
  // 反推三枚铜钱的一种可能组合（仅用于展示）
  const COMBOS = { 6:[[2,2,2]], 7:[[3,2,2],[2,3,2],[2,2,3]], 8:[[3,3,2],[3,2,3],[2,3,3]], 9:[[3,3,3]] };

  for (let i = 0; i <= revealIdx; i++) {
    const val = lineResults[i];
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:12px;';

    const lbl = document.createElement('span');
    lbl.style.cssText = 'color:rgba(201,149,42,0.55);font-size:0.72rem;letter-spacing:0.1em;width:28px;text-align:right;flex-shrink:0;';
    lbl.textContent = LINE_NAMES[i];
    row.appendChild(lbl);

    const combo = COMBOS[val][Math.floor(Math.random() * COMBOS[val].length)];
    const coinsWrap = document.createElement('div');
    coinsWrap.style.cssText = 'display:flex;gap:7px;';
    combo.forEach(cv => {
      const coin = document.createElement('div');
      const yang = cv === 3;
      coin.style.cssText = `width:24px;height:24px;border-radius:50%;background:${yang?'radial-gradient(circle at 38% 35%,#f5d878,#b87c1a)':'radial-gradient(circle at 38% 35%,#7a6a4a,#3a2a0a)'};border:1px solid ${yang?'#e8c56a':'#5a4a2a'};display:flex;align-items:center;justify-content:center;font-size:8px;color:${yang?'#5a3000':'#c9a060'};box-shadow:0 2px 6px rgba(0,0,0,0.5),inset 0 1px 2px rgba(255,255,255,0.15);`;
      coin.textContent = yang ? '字' : '花';
      coinsWrap.appendChild(coin);
    });
    row.appendChild(coinsWrap);

    const moving = val === 6 || val === 9;
    const resLbl = document.createElement('span');
    resLbl.style.cssText = `font-size:0.78rem;letter-spacing:0.05em;color:${moving?'#e87a5a':'rgba(201,149,42,0.75)'};`;
    resLbl.textContent = LINE_LABEL[val] + (moving ? ' ✦' : '');
    row.appendChild(resLbl);

    container.appendChild(row);
  }
}

// ============================================================
// 画卦（本卦、今日一卦共用）
// ============================================================
function drawHexLines(el, hex, movingIdxs, lineResults) {
  el.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const moving = movingIdxs.includes(i);
    const yang = hex.lines[i] === 1;
    const lineEl = document.createElement('div');
    lineEl.className = 'hex-line';
    lineEl.style.animationDelay = `${(5-i) * 0.12}s`;
    if (yang) {
      const bar = document.createElement('div');
      bar.className = 'line-bar' + (moving ? ' moving' : '');
      lineEl.appendChild(bar);
    } else {
      const b1 = document.createElement('div');
      b1.className = 'line-bar broken' + (moving ? ' moving' : '');
      const gap = document.createElement('div');
      gap.style.cssText = 'width:12px;flex-shrink:0;';
      const b2 = document.createElement('div');
      b2.className = 'line-bar broken' + (moving ? ' moving' : '');
      lineEl.appendChild(b1); lineEl.appendChild(gap); lineEl.appendChild(b2);
    }
    if (moving && lineResults) {
      const dot = document.createElement('span');
      dot.className = 'moving-dot';
      dot.title = LINE_LABEL[lineResults[i]];
      lineEl.appendChild(dot);
      const tag = document.createElement('span');
      tag.style.cssText = 'font-size:0.68rem;color:#e87a5a;margin-left:4px;letter-spacing:0.08em;';
      tag.textContent = `${hex.yao[i][0]} ${lineResults[i]===9 ? '○' : '●'}`;
      lineEl.appendChild(tag);
    }
    el.appendChild(lineEl);
  }
}

// ============================================================
// 主起卦流程
// ============================================================
async function castHexagram() {
  const question = document.getElementById('questionInput').value.trim();
  if (!question) {
    const ta = document.getElementById('questionInput');
    ta.focus();
    ta.style.borderColor = 'rgba(180,40,40,0.7)';
    ta.style.boxShadow = '0 0 16px rgba(180,40,40,0.2)';
    setTimeout(() => { ta.style.borderColor = 'rgba(201,149,42,0.2)'; ta.style.boxShadow = ''; }, 1800);
    return;
  }

  const overlay = document.getElementById('castingOverlay');
  document.getElementById('yarrowContainer').innerHTML = '';
  document.getElementById('castingStatusText').textContent = '虔心起卦，天机感应中……';
  overlay.classList.add('active');
  document.getElementById('castBtn').disabled = true;

  // 铜钱起卦：逐爻投掷
  const lineResults = [];
  for (let i = 0; i < 6; i++) {
    await sleep(120);
    lineResults.push(Core.castOneLine());
    renderCoinRow(lineResults, i);
    document.getElementById('castingStatusText').textContent = `正在起${LINE_NAMES[i]}……（${i+1}/6）`;
    await sleep(420);
  }
  document.getElementById('castingStatusText').textContent = '卦象已成，天机显现……';
  await sleep(900);

  const cast = Core.buildCast(lineResults);
  overlay.classList.remove('active');
  if (!cast.mainHex) { alert('起卦出错，请重试'); document.getElementById('castBtn').disabled = false; return; }

  const qCard = document.getElementById('questionCard');
  qCard.style.opacity = '0.4';
  qCard.style.pointerEvents = 'none';
  document.getElementById('dailyEntry').style.display = 'none';

  current = { id: Date.now(), question, lines: lineResults, cast, reading: null, followups: [], saved: false };
  displayResult(cast, question);
  setTimeout(() => requestReading(), 350);
}

// ============================================================
// 渲染卦象 & 变卦
// ============================================================
function displayResult(cast, question) {
  const { mainHex, changedHex, movingIdxs, lineValues } = cast;

  const badge = document.getElementById('intentBadge');
  badge.textContent = `「${question.slice(0,20)}${question.length>20?'…':''}」· 心有所惑，天机为您指点迷津`;
  badge.style.color = '#c9952a';
  badge.style.borderColor = '#c9952a44';
  badge.style.display = 'block';

  document.getElementById('hexNumber').textContent = `第 ${mainHex.num} 卦`;
  document.getElementById('hexName').textContent = mainHex.name;
  document.getElementById('hexTitle').textContent = mainHex.title;
  document.getElementById('hexSymbolBg').textContent = mainHex.name;
  drawHexLines(document.getElementById('hexLines'), mainHex, movingIdxs, lineValues);

  // 动爻爻辞原文 + 取断法度
  const yaoSection = document.getElementById('yaoCiSection');
  const yaoList    = document.getElementById('yaoCiList');
  yaoList.innerHTML = '';
  if (movingIdxs.length > 0) {
    const rule = Core.judgeRule(mainHex, changedHex, movingIdxs);
    const rows = (movingIdxs.length === 6 && mainHex.yong)
      ? [[mainHex.yong[0], mainHex.yong[1]]]
      : movingIdxs.map(i => [mainHex.yao[i][0], mainHex.yao[i][1]]);
    rows.forEach(([nm, tx]) => {
      const row = document.createElement('div');
      row.className = 'yaoci-row';
      row.innerHTML = `<span class="yaoci-name">${escapeHtml(nm)}</span><span class="yaoci-text">${escapeHtml(tx)}</span>`;
      yaoList.appendChild(row);
    });
    document.getElementById('yaoCiRule').innerHTML = `<b>取断法度</b>　${escapeHtml(rule.rule)}`;
    yaoSection.style.display = 'block';
  } else {
    yaoSection.style.display = 'none';
  }

  // 变卦
  const changedSection = document.getElementById('changedHexSection');
  if (changedHex) {
    document.getElementById('changedHexName').textContent = changedHex.name;
    document.getElementById('changedHexTitle').textContent = changedHex.title;
    document.getElementById('movingCount').textContent = movingIdxs.length;
    const cLinesEl = document.getElementById('changedHexLines');
    cLinesEl.innerHTML = '';
    for (let i = 0; i < 6; i++) {
      const el = document.createElement('div');
      el.className = 'hex-line-sm';
      if (changedHex.lines[i] === 1) {
        const b = document.createElement('div');
        b.className = 'line-bar-sm';
        el.appendChild(b);
      } else {
        const b1 = document.createElement('div'); b1.className = 'line-bar-sm broken-sm';
        const g = document.createElement('div'); g.style.cssText = 'width:8px';
        const b2 = document.createElement('div'); b2.className = 'line-bar-sm broken-sm';
        el.appendChild(b1); el.appendChild(g); el.appendChild(b2);
      }
      cLinesEl.appendChild(el);
    }
    changedSection.style.display = 'block';
  } else {
    changedSection.style.display = 'none';
  }

  const result = document.getElementById('result');
  result.classList.add('show');
  result.scrollIntoView({ behavior:'smooth', block:'start' });
}

// ============================================================
// 读取流式接口：把 Anthropic 的 SSE 拼成文本，边收边回调
// ============================================================
async function streamApi(url, body, onText, onSearching) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
  let buf = '', lastRender = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buf.indexOf('\n\n')) !== -1) {
      const rawEvent = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLines = rawEvent.split('\n').filter(l => l.startsWith('data:'));
      if (!dataLines.length) continue;
      let evt;
      try { evt = JSON.parse(dataLines.map(l => l.slice(5).trim()).join('')); } catch { continue; }
      if (evt.type === 'error') throw new Error((evt.error && evt.error.message) || '解读中断');
      if (evt.type === 'content_block_start' && evt.content_block) {
        if (evt.content_block.type === 'server_tool_use') onSearching && onSearching(true);
        else if (evt.content_block.type === 'text') onSearching && onSearching(false);
      }
      if (evt.type === 'content_block_delta' && evt.delta && evt.delta.type === 'text_delta') {
        fullText += evt.delta.text;
        const now = performance.now();
        if (now - lastRender > 60) { onText(fullText); lastRender = now; }
      }
    }
  }
  onText(fullText);
  return fullText;
}

// ============================================================
// AI 解读
// ============================================================
const SECTIONS = [['GUACI','guaCiText'], ['XIANGYI','xiangYiText'], ['ANSWER','answerText'], ['ADVICE','adviceText']];
const LOADING_TIPS = { guaCiText:'正在推演', xiangYiText:'天机流转', answerText:'卦象解读中', adviceText:'指引显现' };
const loadingHtml = (tip) => `<div class="ai-loading"><span>${tip}</span><div class="dot-loader"><span></span><span></span><span></span></div></div>`;

function setLoadingAll() {
  SECTIONS.forEach(([, id]) => {
    const el = document.getElementById(id);
    el.style.opacity = '1'; el.style.transition = 'none';
    el.innerHTML = loadingHtml(LOADING_TIPS[id]);
  });
}

function renderStreamText(el, text, done) {
  el.style.opacity = '1'; el.style.transition = 'none';
  el.textContent = text;
  if (!done) {
    const cur = document.createElement('span');
    cur.className = 'stream-cursor';
    el.appendChild(cur);
  }
}

async function requestReading() {
  const run = current;
  document.getElementById('retryBtn').style.display = 'none';
  document.getElementById('followSection').style.display = 'none';
  setLoadingAll();

  const started = {};
  const tags = SECTIONS.map(s => s[0]);
  const render = (fullText, isFinal) => {
    if (run !== current) return;
    const parsed = Core.parseSections(fullText, tags, isFinal);
    SECTIONS.forEach(([tag, id]) => {
      const p = parsed[tag];
      if (!p) return;
      if (!started[id] && !p.text && !p.done) return;
      started[id] = true;
      renderStreamText(document.getElementById(id), p.text, p.done);
    });
  };
  const setSearching = (on) => {
    SECTIONS.forEach(([, id]) => {
      if (started[id]) return;
      const span = document.getElementById(id).querySelector('.ai-loading > span');
      if (span) span.textContent = on ? '查证时局，天机推演' : LOADING_TIPS[id];
    });
  };

  try {
    const fullText = await streamApi('/api/reading', { question: run.question, lines: run.lines },
      (t) => render(t, false), setSearching);
    if (run !== current) return;
    render(fullText, true);
    const parsed = Core.parseSections(fullText, tags, true);
    const get = (t) => (parsed[t] && parsed[t].text) || '';
    if (!get('ANSWER')) throw new Error('解读内容不完整');
    run.reading = { guaCi: get('GUACI'), xiangYi: get('XIANGYI'), answer: get('ANSWER'), advice: get('ADVICE') };
    SECTIONS.forEach(([tag, id]) => { if (!get(tag)) renderStreamText(document.getElementById(id), '（这一段没有生成出来）', true); });
    saveToHistory(run);
    showFollowSection();
  } catch (err) {
    if (run !== current) return;
    console.warn('AI解读异常', err);
    showReadingFailure(run, err);
  }
}

// 解读失败：只给原文，不编内容；可以重新解读
function showReadingFailure(run, err) {
  const { mainHex, changedHex, movingIdxs } = run.cast;
  const rule = Core.judgeRule(mainHex, changedHex, movingIdxs);
  const reason = err && err.status === 429 ? '起卦过于频繁，请稍候片刻' : '网络或服务暂时出了问题';
  setFadeText('guaCiText', mainHex.guaCi);
  setFadeText('xiangYiText', mainHex.desc);
  setFadeText('answerText', `这次解读没能生成出来（${reason}）。上面是本卦的卦辞原文和卦义，下面是这一卦的主断依据。点「重新解读」再试一次，卦象不会变。`);
  setFadeText('adviceText', `${rule.rule}\n${rule.primary.map(([n, t]) => `${n}：${t}`).join('\n')}`);
  document.getElementById('retryBtn').style.display = 'block';
}

function retryReading() {
  if (!current) return;
  requestReading();
}

// ============================================================
// 追问
// ============================================================
const MAX_FOLLOWUPS = 3;

function showFollowSection() {
  document.getElementById('followSection').style.display = 'block';
  renderFollowList();
  updateFollowForm();
}

function renderFollowList() {
  const list = document.getElementById('followList');
  list.innerHTML = current.followups.map(f => `
    <div class="follow-item">
      <div class="follow-q">问：${escapeHtml(f.q)}</div>
      <div class="interp-text">${escapeHtml(f.a)}</div>
    </div>`).join('');
}

function updateFollowForm() {
  const left = MAX_FOLLOWUPS - current.followups.length;
  document.getElementById('followForm').style.display = left > 0 ? 'block' : 'none';
  document.getElementById('followHint').textContent = `这一卦还可以追问 ${left} 次`;
  document.getElementById('followSection').querySelector('.section-tag').textContent = '追 问';
}

async function askFollowup() {
  const run = current;
  if (!run || !run.reading) return;
  const input = document.getElementById('followInput');
  const ask = input.value.trim();
  if (!ask) { input.focus(); return; }
  if (run.followups.length >= MAX_FOLLOWUPS) return;

  const btn = document.getElementById('followBtn');
  btn.disabled = true; input.disabled = true;
  const item = document.createElement('div');
  item.className = 'follow-item';
  item.innerHTML = `<div class="follow-q">问：${escapeHtml(ask)}</div><div class="interp-text">${loadingHtml('就卦再推')}</div>`;
  document.getElementById('followList').appendChild(item);
  const textEl = item.querySelector('.interp-text');

  try {
    const text = await streamApi('/api/followup', {
      question: run.question, lines: run.lines, reading: run.reading,
      followups: run.followups, ask,
    }, (t) => { if (run === current && t) renderStreamText(textEl, t, false); },
       (on) => { const s = textEl.querySelector('.ai-loading > span'); if (s) s.textContent = on ? '查证时局' : '就卦再推'; });
    if (run !== current) return;
    if (!text.trim()) throw new Error('empty');
    run.followups.push({ q: ask, a: text.trim() });
    input.value = '';
    renderFollowList();
    saveToHistory(run);
  } catch (err) {
    if (run !== current) return;
    item.remove();
    showToast(err && err.status === 429 ? '追问过于频繁，请稍候片刻' : (err.message && err.status === 400 ? err.message : '追问没有成功，请再试一次'));
  } finally {
    btn.disabled = false; input.disabled = false;
    if (run === current) updateFollowForm();
  }
}

// ============================================================
// 文字淡入
// ============================================================
function setFadeText(id, text) {
  const el = document.getElementById(id);
  el.style.opacity = '0';
  el.style.transition = 'none';
  el.innerHTML = '';
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      el.style.transition = 'opacity 0.7s ease';
      el.style.opacity = '1';
      el.textContent = text;
    });
  });
}

// ============================================================
// 重置
// ============================================================
function resetDivination() {
  current = null;
  document.getElementById('result').classList.remove('show');
  const qCard = document.getElementById('questionCard');
  qCard.style.opacity = '1';
  qCard.style.pointerEvents = 'auto';
  document.getElementById('questionInput').value = '';
  document.getElementById('castBtn').disabled = false;
  document.getElementById('intentBadge').style.display = 'none';
  document.getElementById('dailyEntry').style.display = '';
  setLoadingAll();
  document.getElementById('yaoCiSection').style.display = 'none';
  document.getElementById('yaoCiList').innerHTML = '';
  document.getElementById('retryBtn').style.display = 'none';
  document.getElementById('followSection').style.display = 'none';
  document.getElementById('followList').innerHTML = '';
  document.getElementById('followInput').value = '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ============================================================
// 复制全文 / 保存为图片
// ============================================================
function collectResultText() {
  const g = (id) => {
    const el = document.getElementById(id);
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.stream-cursor, .ai-loading').forEach(n => n.remove());
    return clone.textContent.trim();
  };
  const run = current;
  const { mainHex, changedHex } = run.cast;
  const yaoShown = document.getElementById('yaoCiSection').style.display !== 'none';
  const yaoRows = yaoShown
    ? Array.from(document.querySelectorAll('#yaoCiList .yaoci-row'))
        .map(r => `${r.querySelector('.yaoci-name').textContent}：${r.querySelector('.yaoci-text').textContent}`)
    : [];
  const lines = [];
  lines.push('【易经占卜 · 问道天机】');
  lines.push(`问：${run.question}`);
  lines.push('');
  lines.push(`本卦：第 ${mainHex.num} 卦 《${mainHex.title}》${mainHex.name}`);
  if (changedHex) lines.push(`变卦：《${changedHex.title}》`);
  if (yaoRows.length) { lines.push(''); lines.push('动爻爻辞：'); yaoRows.forEach(r => lines.push('  ' + r)); lines.push('  ' + g('yaoCiRule')); }
  lines.push('');
  lines.push('【卦辞】'); lines.push(g('guaCiText'));
  lines.push('');
  lines.push('【象义】'); lines.push(g('xiangYiText'));
  lines.push('');
  lines.push('【针对所问】'); lines.push(g('answerText'));
  lines.push('');
  lines.push('【趋吉避凶】'); lines.push(g('adviceText'));
  if (run.followups.length) {
    lines.push('');
    lines.push('【追问】');
    run.followups.forEach(f => { lines.push(`问：${f.q}`); lines.push(f.a); lines.push(''); });
  }
  lines.push('');
  lines.push(new Date().toLocaleString('zh-CN'));
  return lines.join('\n');
}

async function copyResultText() {
  if (!current) return;
  const text = collectResultText();
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    showToast('已复制全文');
  } catch (e) {
    console.error(e);
    showToast('复制失败，请手动选择文字复制');
  }
}

let _html2canvasLoading = null;
function loadHtml2Canvas() {
  if (window.html2canvas) return Promise.resolve();
  if (_html2canvasLoading) return _html2canvasLoading;
  _html2canvasLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    s.onload = resolve;
    s.onerror = () => { _html2canvasLoading = null; reject(new Error('html2canvas 加载失败')); };
    document.head.appendChild(s);
  });
  return _html2canvasLoading;
}

async function saveResultImage(btn) {
  const origLabel = btn.textContent;
  btn.disabled = true; btn.textContent = '生成中…';
  try {
    await loadHtml2Canvas();
    const target = document.getElementById('result');
    target.querySelectorAll('.stream-cursor').forEach(n => n.remove());
    const canvas = await html2canvas(target, {
      backgroundColor: '#1a1208',
      scale: Math.min(2, window.devicePixelRatio || 1) * 1.25,
      useCORS: true,
      logging: false,
      ignoreElements: (el) => el.classList && el.classList.contains('no-capture'),
    });
    const hexName = (document.getElementById('hexName').textContent || '卦').trim();
    const filename = `易经占卜_${hexName}卦_${new Date().toISOString().slice(0,10)}.png`;
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('生成图片失败');
    const url = URL.createObjectURL(blob);
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    if (isIOS) {
      window.open(url, '_blank');
      showToast('长按图片即可保存到相册');
    } else {
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      showToast('图片已保存');
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    console.error(e);
    showToast('生成图片失败，请稍后重试');
  } finally {
    btn.disabled = false; btn.textContent = origLabel;
  }
}

// ============================================================
// 历史记录（localStorage，只存在这台设备的这个浏览器里）
// ============================================================
const HISTORY_KEY = 'iching_history';

function saveToHistory(run) {
  const { mainHex, changedHex, movingIdxs } = run.cast;
  const r = run.reading || {};
  const record = {
    id: run.id,
    time: new Date(run.id).toLocaleString('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' }),
    question: run.question,
    lines: run.lines,
    hexNum: mainHex.num, hexName: mainHex.name, hexTitle: mainHex.title,
    changedName: changedHex ? changedHex.name : null,
    changedTitle: changedHex ? changedHex.title : null,
    movingCount: movingIdxs.length,
    guaCi: r.guaCi || '', xiangYi: r.xiangYi || '', answer: r.answer || '', advice: r.advice || '',
    followups: run.followups.slice(),
  };
  const list = getHistory().filter(x => x.id !== record.id);
  list.unshift(record);
  if (list.length > 50) list.splice(50);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch (e) { console.warn(e); }
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); }
  catch (e) { return []; }
}

function openPanel(id) { document.getElementById(id).classList.add('open'); document.body.style.overflow = 'hidden'; }
function closePanel(id) { document.getElementById(id).classList.remove('open'); document.body.style.overflow = ''; }
function openHistory() { renderHistory(); openPanel('historyPanel'); }
function closeHistory() { closePanel('historyPanel'); }
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  ['historyPanel', 'dictPanel', 'dailyPanel'].forEach(id => {
    if (document.getElementById(id).classList.contains('open')) closePanel(id);
  });
});

function deleteHistoryItem(id, evt) {
  if (evt) evt.stopPropagation();
  if (!confirm('删除这一条问卦记录？')) return;
  const list = getHistory().filter(r => r.id !== id);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  renderHistory();
}

function renderHistory() {
  const list = getHistory();
  const container = document.getElementById('historyList');
  if (list.length === 0) {
    container.innerHTML = '<div class="history-empty">暂无问卦记录<br><br>起卦后记录将自动保存</div>';
    return;
  }
  const block = (label, text) => text
    ? `<div style="margin-bottom:10px"><span style="color:#c9952a;letter-spacing:0.2em;font-size:0.75rem">${label}</span><br>${escapeHtml(text).replace(/\n/g,'<br>')}</div>` : '';
  container.innerHTML = list.map(r => `
    <div class="history-item" id="hitem${r.id}" onclick="toggleHistoryItem(${r.id})">
      <div class="history-item-header">
        <div>
          <span class="history-hex-name">${escapeHtml(r.hexName)}</span>
          <span style="font-size:0.8rem;color:rgba(201,149,42,0.5);margin-left:10px;letter-spacing:0.15em">${escapeHtml(r.hexTitle)}</span>
          ${r.changedName ? `<span style="font-size:0.78rem;color:rgba(201,149,42,0.4);margin-left:8px">→ ${escapeHtml(r.changedName)}</span>` : ''}
        </div>
        <div class="history-date">
          ${escapeHtml(r.time)}
          <button class="history-delete-btn" onclick="deleteHistoryItem(${r.id}, event)">删除</button>
        </div>
      </div>
      <div class="history-question">「${escapeHtml(r.question)}」</div>
      <div class="history-tags">
        <span class="history-tag">第${r.hexNum}卦</span>
        ${r.movingCount > 0 ? `<span class="history-tag">${r.movingCount}个动爻</span>` : '<span class="history-tag">静卦</span>'}
        ${r.changedName ? `<span class="history-tag">变卦·${escapeHtml(r.changedTitle)}</span>` : ''}
        ${(r.followups && r.followups.length) ? `<span class="history-tag">追问${r.followups.length}次</span>` : ''}
      </div>
      <div class="history-answer">
        ${block('卦辞', r.guaCi)}${block('象义', r.xiangYi)}${block('针对所问', r.answer)}${block('趋吉避凶', r.advice)}
        ${(r.followups || []).map(f => block('追问：' + f.q, f.a)).join('')}
      </div>
      <div class="history-expand-hint">点击展开/收起详情</div>
    </div>
  `).join('');
}

function toggleHistoryItem(id) {
  const el = document.getElementById('hitem' + id);
  if (el) el.classList.toggle('expanded');
}

// ============================================================
// 卦典
// ============================================================
let _dictRendered = false;
function openDict() {
  if (!_dictRendered) {
    document.getElementById('dictList').innerHTML = Core.HEXAGRAMS.map(h => `
      <div class="history-item" id="dict${h.num}" onclick="this.classList.toggle('expanded')">
        <div class="history-item-header">
          <div>
            <span class="history-hex-name">${escapeHtml(h.name)}</span>
            <span style="font-size:0.8rem;color:rgba(201,149,42,0.5);margin-left:10px;letter-spacing:0.15em">${escapeHtml(h.title)}</span>
          </div>
          <div class="history-date">第${h.num}卦</div>
        </div>
        <div class="history-question">${escapeHtml(h.guaCi)}</div>
        <div class="history-answer">
          <div style="margin-bottom:10px"><span style="color:#c9952a;letter-spacing:0.2em;font-size:0.75rem">卦义</span><br>${escapeHtml(h.desc)}</div>
          <div><span style="color:#c9952a;letter-spacing:0.2em;font-size:0.75rem">爻辞</span>
            ${h.yao.slice().reverse().map(([n, t]) => `<div class="dict-yao"><b>${escapeHtml(n)}</b>${escapeHtml(t)}</div>`).join('')}
            ${h.yong ? `<div class="dict-yao"><b>${escapeHtml(h.yong[0])}</b>${escapeHtml(h.yong[1])}</div>` : ''}
          </div>
        </div>
        <div class="history-expand-hint">点击展开六爻爻辞</div>
      </div>`).join('');
    _dictRendered = true;
  }
  openPanel('dictPanel');
}

// ============================================================
// 今日一卦
// ============================================================
const DAILY_TAGS = [['GUACI','dGuaCi'], ['XIANGYI','dXiangYi'], ['ANSWER','dAnswer'], ['ADVICE','dAdvice']];
const today = Core.hkDate();
const todayHex = Core.hexByNum(Core.dailyHexNum(today));

(function initDailyEntry() {
  drawHexLines(document.getElementById('deLines'), todayHex, [], null);
  document.getElementById('deName').textContent = todayHex.name;
  document.getElementById('deTitle').textContent = todayHex.title;
  document.getElementById('deGuaCi').textContent = todayHex.guaCi;
  document.getElementById('dailyEntry').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDaily(); }
  });
})();

function openDaily() {
  document.getElementById('dHexNumber').textContent = `${today}　第 ${todayHex.num} 卦`;
  document.getElementById('dHexName').textContent = todayHex.name;
  document.getElementById('dHexTitle').textContent = todayHex.title;
  document.getElementById('dHexSymbolBg').textContent = todayHex.name;
  document.getElementById('dGuaCiRaw').textContent = todayHex.guaCi;
  drawHexLines(document.getElementById('dHexLines'), todayHex, [], null);
  openPanel('dailyPanel');
  loadDaily(false);
}

let _dailyLoading = false;
async function loadDaily(force) {
  const key = 'iching_daily_' + today;
  let data = null;
  if (!force) { try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch {} }
  const show = (sections) => DAILY_TAGS.forEach(([t, id]) => setFadeText(id, sections[t] || ''));
  document.getElementById('dRetry').style.display = 'none';
  if (data && data.sections) { show(data.sections); return; }
  if (_dailyLoading) return;
  _dailyLoading = true;
  DAILY_TAGS.forEach(([, id]) => { document.getElementById(id).innerHTML = loadingHtml('今日卦意推演中'); });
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
    DAILY_TAGS.forEach(([, id]) => { document.getElementById(id).textContent = ''; });
    setFadeText('dXiangYi', todayHex.desc);
    setFadeText('dAnswer', '今日解读暂时没有获取到。上面是今日一卦的卦辞原文，可以点下方按钮再试一次。');
    document.getElementById('dRetry').style.display = 'block';
  } finally {
    _dailyLoading = false;
  }
}
