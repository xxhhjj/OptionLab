'use strict';

// 支持带品种直达：/?product=sse50（分享链接或刷新后保持品种）
const initialProduct = new URLSearchParams(location.search).get('product');

const state = {
  product: initialProduct || 'mo',
  data: null,
  view: 'overview',
  history: false,
  countdown: 60,
  charts: new Map(),
  selectedMonth: 0,
  termMetric: 'skew',
  detailMonth: 0,
  chainSort: 'desc',
  quote: { month: '', period: 'daily', type: 'kline', data: null, overlays: new Set(['atmIv']) },
};

const $ = id => document.getElementById(id);
const fmt = (v, digits = 2) => Number.isFinite(v) ? Number(v).toFixed(digits) : '--';
const pct = (v, digits = 2) => Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%` : '--';
const cls = v => Number.isFinite(v) ? (v > 0 ? 'up' : v < 0 ? 'down' : '') : 'muted';

const TIPS = {
  futures: '期货价格的期限结构：展示不同到期月份对应的期货价格。实线为今日，虚线为昨日。涨幅基于上一交易日收盘价计算。',
  atm: '平值隐波：先用同行权价 call/put 中间价通过平价公式反推合成期货，再用 Black-76 反解隐波，最后对最接近合成期货的两个行权价做加权平均。不同数据源报价不同，绝对值会有差异，建议关注走势连贯性。',
  skew: '偏度（本页口径）：虚值认购（delta=0.25）与虚值认沽（delta=-0.25）隐波之差，即 RR25，>0 表示认购翼更贵。另有一组「平值偏度」用最近平值行权价的 call 隐波 − put 隐波，数值与 25Δ 口径不同，两者不要混用。昨日隐波/偏度均按新浪真实昨日收盘价重算。',
  bf: '蝶式 BF25：两翼 25Δ 隐波的平均值减去平值隐波，即 (IV(25Δ Call) + IV(25Δ Put)) / 2 − ATM IV，单位为波动率百分点。正值表示两翼平均水平高于平值（微笑更弯、凸度更大），负值表示两翼低于平值，接近零只说明两翼均值贴近平值，不代表整条曲线平坦。与偏度配合看：偏度看两翼谁高，蝶式看两翼整体弓起多少。',
  term: '期限结构：横轴为到期月份，纵轴为该口径下的波动率指标。25Δ Skew 反映两翼不对称（认购翼 − 认沽翼）；Butterfly 反映两翼相对平值的平均凸起；ATM IV 为平值隐波水平。实线为今日，虚线为昨日，点击数据点可切换右侧「选中到期详情」。',
};

function status(text, isError = false) {
  const el = $('statusLine');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

// ===== 品种检索面板：全部 / 板块 / 交易所 + 搜索（品种/拼音/code） =====
const pm = {
  loaded: false,
  loading: false,
  products: [],
  mode: 'all',      // all | group | exchange
  filter: '全部',
  q: '',
};
const EXCHANGE_ORDER = ['郑商所', '大商所', '上期所', '广期所', '上交所', '能源中心', '深交所', '中金所'];
const GROUP_ORDER = ['股指期权', '商品期权', '股票期权'];

async function loadProducts() {
  if (pm.loaded || pm.loading) return;
  pm.loading = true;
  try {
    const res = await fetch('/api/products');
    const json = await res.json();
    pm.products = json.products || [];
    pm.loaded = true;
  } catch (e) {
    pm.products = [];
  } finally {
    pm.loading = false;
  }
  renderProductPanel();
}

function pmChipOptions() {
  if (pm.mode === 'group') return ['全部', ...GROUP_ORDER.filter(g => pm.products.some(p => p.group === g))];
  if (pm.mode === 'exchange') return ['全部', ...EXCHANGE_ORDER.filter(x => pm.products.some(p => p.exchange === x))];
  return [];
}

function openProductMenu() {
  const menu = $('productMenu');
  if (!menu) return;
  menu.classList.remove('hidden');
  pm.q = '';
  $('pmSearch').value = '';
  $('pmClear').classList.add('hidden');
  renderProductPanel();
  loadProducts();
  setTimeout(() => $('pmSearch').focus(), 0);
}

function renderProductPanel() {
  const chipsEl = $('pmChips'), listEl = $('pmList');
  if (!chipsEl || !listEl) return;
  const chips = pmChipOptions();
  chipsEl.innerHTML = chips.map(c => `<button class="pm-chip${c === pm.filter ? ' active' : ''}" data-chip="${c}" type="button">${c}</button>`).join('');
  chipsEl.classList.toggle('hidden', pm.mode === 'all');

  const q = pm.q.trim().toLowerCase();
  const list = pm.products.filter(p => {
    // 有搜索词时跨全部交易所/板块检索，避免「先选了郑商所、再搜豆粕搜不到」
    if (q) return `${p.keywords || ''} ${p.label} ${p.short}`.toLowerCase().includes(q);
    if (pm.mode === 'group' && pm.filter !== '全部' && p.group !== pm.filter) return false;
    if (pm.mode === 'exchange' && pm.filter !== '全部' && p.exchange !== pm.filter) return false;
    return true;
  });
  if (q) chipsEl.classList.add('pm-dim'); else chipsEl.classList.remove('pm-dim');

  listEl.innerHTML = list.length
    ? list.map(p => `<button class="pm-item${p.code === state.product ? ' active' : ''}" data-product="${p.code}" type="button">
        <span>${p.label}</span><span class="pm-code">${p.short}</span></button>`).join('')
    : `<div class="pm-empty">${pm.loaded ? '没有匹配的品种' : '品种加载中…'}</div>`;

  chipsEl.querySelectorAll('.pm-chip').forEach(b => {
    b.addEventListener('click', () => { pm.filter = b.dataset.chip; renderProductPanel(); });
  });
  listEl.querySelectorAll('.pm-item').forEach(b => {
    b.addEventListener('click', () => {
      if (b.dataset.product === state.product) { $('productMenu').classList.add('hidden'); return; }
      state.product = b.dataset.product;
      $('productMenu').classList.add('hidden');
      loadData();
    });
  });
}

async function loadData() {
  status('数据加载中…');
  try {
    const res = await fetch(`/api/snapshot?product=${state.product}&t=${Date.now()}`);
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error || '接口异常');
    state.data = json;
    state.countdown = 60;
    // 品种写回地址栏，刷新后仍停在当前品种
    try {
      const u = new URL(location.href);
      u.searchParams.set('product', state.product);
      history.replaceState(null, '', u);
    } catch (e) { /* 忽略 */ }
    status(`数据更新：${new Date(json.updatedAt).toLocaleString('zh-CN')} · ${json.cached ? '缓存快照' : '实时抓取'} · 数据源：${json.meta.dataSource} · 合成期货反解隐波 · 实波口径 ${json.meta.rvSource || '主力连续'} · 22日实波 ${fmt(json.rv22)}%`
      + (json.percentile !== null && json.percentile !== undefined ? ` · 主力月隐波百分位 ${fmt(json.percentile, 1)}%` : '')
      + (json.skewPercentile !== null && json.skewPercentile !== undefined ? ` · 主力月偏度百分位 ${fmt(json.skewPercentile, 1)}%` : '')
      + (json.bfPercentile !== null && json.bfPercentile !== undefined ? ` · 主力月蝶式百分位 ${fmt(json.bfPercentile, 1)}%` : '')
      + (json.productType === 'etf' ? ' · 该品种隐波历史由本站按日归档（新浪不提供 ETF 期权历史日线）' : ''));
    render();
  } catch (e) {
    status('数据加载失败：' + e.message, true);
  }
}

function getChart(id) {
  const el = $(id);
  if (!el) return null;
  if (!state.charts.has(id)) state.charts.set(id, echarts.init(el));
  return state.charts.get(id);
}

function renderMini(id, months, valueToday, valuePrev, color) {
  const chart = getChart(id);
  if (!chart) return;
  const labels = months.map(m => m.label);
  chart.setOption({
    animation: false,
    grid: { left: 34, right: 8, top: 12, bottom: 18 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#fff', borderColor: '#e8e9ed', textStyle: { color: '#222', fontSize: 11 },
    },
    xAxis: { type: 'category', data: labels, axisLine: { lineStyle: { color: '#d7dae0' } }, axisTick: { show: false }, axisLabel: { color: '#9aa0aa', fontSize: 10 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: '#f0f1f3' } }, axisLabel: { color: '#9aa0aa', fontSize: 10, formatter: v => String(Math.round(v * 10) / 10) }, axisLine: { show: false } },
    series: [
      { name: '今日', type: 'line', data: months.map(valueToday), smooth: false, symbol: 'circle', symbolSize: 5, lineStyle: { color, width: 2 }, itemStyle: { color }, connectNulls: true },
      { name: '昨日', type: 'line', data: months.map(valuePrev), smooth: false, symbol: 'circle', symbolSize: 4, lineStyle: { color: '#c9cdd4', width: 1.5, type: 'dashed' }, itemStyle: { color: '#c9cdd4' }, connectNulls: true },
    ],
  }, true);
}

function renderSide() {
  const months = state.data.months;
  const isEtf = state.data.productType === 'etf';
  const futuresMonths = (state.data.futuresMonths || []).map(label => months.find(m => m.label === label)).filter(Boolean);
  const buildTable = (id, row1, row2, rows = months) => {
    const head = `<tr><th>指标</th>${rows.map(m => `<th>${m.label}</th>`).join('')}</tr>`;
    $(id).innerHTML = `<table><thead>${head}</thead><tbody>
      <tr><td>${row1.label}</td>${rows.map(m => `<td class="${row1.cls ? row1.cls(m) : ''}">${row1.value(m)}</td>`).join('')}</tr>
      <tr><td>${row2.label}</td>${rows.map(m => `<td class="${row2.cls ? row2.cls(m) : ''}">${row2.value(m)}</td>`).join('')}</tr>
    </tbody></table>`;
  };

  if (isEtf) {
    // ETF 期权没有对应期货，侧栏改为展示标的现价与涨跌幅
    $('futuresTitle').textContent = '标的';
    const u = state.data.underlying;
    $('futuresTable').innerHTML = `<table><thead><tr><th>指标</th><th>${u.name}</th></tr></thead><tbody>
      <tr><td>现价</td><td>${fmt(u.price, 3)}</td></tr>
      <tr><td>涨跌幅</td><td class="${cls(u.changePct)}">${pct(u.changePct)}</td></tr>
    </tbody></table>`;
    // ETF 各月份标的价相同，期限结构图没有信息量，直接隐藏
    $('futuresChart').classList.add('hidden');
  } else {
    $('futuresTitle').textContent = '期货';
    $('futuresChart').classList.remove('hidden');
    buildTable('futuresTable',
      { label: '现值', value: m => fmt(m.futuresPrice, 1) },
      { label: '涨幅', value: m => pct(m.futuresChangePct), cls: m => cls(m.futuresChangePct) },
      futuresMonths);
    renderMini('futuresChart', futuresMonths, m => m.futuresPrice, m => m.futuresPrev, '#2f8fd8');
  }

  buildTable('atmTable',
    { label: '现值', value: m => fmt(m.atmIv === null ? NaN : m.atmIv * 100) },
    { label: '日差', value: m => (Number.isFinite(m.atmIv) && Number.isFinite(m.atmIvPrev)) ? fmt((m.atmIv - m.atmIvPrev) * 100) : '--',
      cls: m => cls((m.atmIv || 0) - (m.atmIvPrev || 0)) });
  renderMini('atmChart', months, m => m.atmIv === null ? null : m.atmIv * 100, m => m.atmIvPrev === null ? null : m.atmIvPrev * 100, '#a259ff');

  buildTable('skewTable',
    { label: '现值', value: m => fmt(m.skew === null ? NaN : m.skew * 100) },
    { label: '日差', value: m => (Number.isFinite(m.skew) && Number.isFinite(m.skewPrev)) ? fmt((m.skew - m.skewPrev) * 100) : '--',
      cls: m => cls((m.skew || 0) - (m.skewPrev || 0)) });
  renderMini('skewChart', months, m => m.skew === null ? null : m.skew * 100, m => m.skewPrev === null ? null : m.skewPrev * 100, '#e0792c');

  buildTable('bfTable',
    { label: '现值', value: m => fmt(m.bf25 === null || m.bf25 === undefined ? NaN : m.bf25 * 100) },
    { label: '日差', value: m => (Number.isFinite(m.bf25) && Number.isFinite(m.bf25Prev)) ? fmt((m.bf25 - m.bf25Prev) * 100) : '--',
      cls: m => cls((m.bf25 || 0) - (m.bf25Prev || 0)) });
  renderMini('bfChart', months,
    m => (m.bf25 === null || m.bf25 === undefined) ? null : m.bf25 * 100,
    m => (m.bf25Prev === null || m.bf25Prev === undefined) ? null : m.bf25Prev * 100, '#d946a6');
}

function chartOption(month, big = false, chainMode = false) {
  const points = month.curve.slice().sort((a, b) => a.strike - b.strike);
  const strikes = points.map(p => p.strike);
  const iv = points.map(p => p.iv === null ? null : +(p.iv * 100).toFixed(2));
  const ivPrev = points.map(p => p.ivPrev === null ? null : +(p.ivPrev * 100).toFixed(2));
  const putOi = points.map(p => p.putOi ?? null);
  const callOi = points.map(p => p.callOi ?? null);
  const allIv = [...iv, ...ivPrev].filter(Number.isFinite);
  const minIv = allIv.length ? Math.floor(Math.min(...allIv) - 0.6) : 0;
  const maxIv = allIv.length ? Math.ceil(Math.max(...allIv) + 0.6) : 50;
  const history = (month.history || []).filter(h => Number.isFinite(h.iv));
  // 合成期货价格标注线：找到最接近合成期货价的行权价位置
  const synth = Number.isFinite(month.synthetic) ? month.synthetic : null;
  let synthStrike = null;
  if (synth !== null && strikes.length) {
    synthStrike = strikes.slice().sort((a, b) => Math.abs(a - synth) - Math.abs(b - synth))[0];
  }
  const markLine = synth !== null ? {
    silent: true, symbol: 'none',
    data: synthStrike !== null ? [{ xAxis: String(synthStrike) }] : [],
    lineStyle: { color: '#2f8fd8', width: 1.5, type: 'solid' },
    label: {
      show: big, formatter: `合成期货 ${fmt(synth, 2)}`,
      color: '#2f8fd8', fontSize: 10, position: 'insideEndTop',
    },
  } : undefined;

  const series = [
    {
      name: '认沽持仓', type: 'bar', yAxisIndex: 1, data: putOi, barWidth: big ? 7 : 4,
      itemStyle: { color: 'rgba(22,160,106,.45)' }, barGap: '-100%', z: 1,
    },
    {
      name: '认购持仓', type: 'bar', yAxisIndex: 1, data: callOi, barWidth: big ? 7 : 4,
      itemStyle: { color: 'rgba(224,69,63,.38)' }, barGap: '-100%', z: 1,
    },
    {
      name: '昨日', type: 'line', yAxisIndex: 0, data: ivPrev, smooth: false, symbol: 'none',
      lineStyle: { color: '#c9cdd4', width: 1.6, type: 'dashed' }, z: 3, connectNulls: true,
    },
    {
      name: '今日', type: 'line', yAxisIndex: 0, data: iv, smooth: false, symbol: 'circle', symbolSize: big ? 5 : 4,
      lineStyle: { color: '#a259ff', width: 2.2 }, itemStyle: { color: '#a259ff' }, z: 5, connectNulls: true,
      markLine,
    },
  ];
  if (state.history && history.length) {
    series.push({
      name: '历史隐波', type: 'line', xAxisIndex: 1, yAxisIndex: 0,
      data: history.map(h => [h.date, +(h.iv * 100).toFixed(2)]),
      smooth: false, symbol: 'none', lineStyle: { color: '#d8b4fe', width: 1.6, type: 'dashed' }, z: 2,
    });
  }

  return {
    animation: false,
    grid: { left: big ? 52 : 44, right: big ? 56 : 10, top: big ? 34 : 26, bottom: big ? 58 : 28 },
    legend: { show: false },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#fff', borderColor: '#e8e9ed', textStyle: { color: '#222', fontSize: 11 },
      axisPointer: { type: 'cross', crossStyle: { color: '#bbb' } },
      formatter: params => {
        const p = params.find(x => x.seriesName === '今日' || x.seriesName === '昨日');
        if (!p) return '';
        const item = points[p.dataIndex];
        if (!item) return '';
        return `<b>行权价 ${item.strike}</b><br/>
          今日隐波：${fmt(item.iv === null ? NaN : item.iv * 100)}%<br/>
          昨日隐波：${fmt(item.ivPrev === null ? NaN : item.ivPrev * 100)}%<br/>
          认购隐波：${fmt(item.callIv === null ? NaN : item.callIv * 100)}%　认沽隐波：${fmt(item.putIv === null ? NaN : item.putIv * 100)}%<br/>
          认购持仓：${item.callOi ?? '--'}　认沽持仓：${item.putOi ?? '--'}`;
      },
    },
    xAxis: [
      {
        type: 'category', data: strikes, boundaryGap: true,
        axisLine: { lineStyle: { color: '#cdd1d8' } }, axisTick: { show: false },
        axisLabel: { color: '#9aa0aa', fontSize: 10, interval: Math.max(1, Math.floor(strikes.length / 5)), hideOverlap: true },
      },
      { type: 'time', show: false },
    ],
    yAxis: [
      {
        type: 'value', min: minIv, max: maxIv, position: 'left',
        axisLabel: { formatter: v => `${v}%`, color: '#9aa0aa', fontSize: 10 },
        splitLine: { lineStyle: { color: '#f0f1f3' } }, axisLine: { show: false },
      },
      { type: 'value', position: 'right', show: !!big, name: '持仓量',
        nameTextStyle: { color: '#9aa0aa', fontSize: 10 },
        axisLabel: { color: '#9aa0aa', fontSize: 10, formatter: v => v >= 1000 ? (v / 1000) + 'k' : v },
        splitLine: { show: false }, axisLine: { show: false } },
    ],
    dataZoom: big ? [
      { type: 'inside', xAxisIndex: 0, start: 0, end: 100, zoomOnMouseWheel: true, moveOnMouseMove: true },
      { type: 'slider', xAxisIndex: 0, start: 0, end: 100, height: 18, bottom: 6,
        borderColor: 'transparent', backgroundColor: '#f7f7f9', fillerColor: 'rgba(162,89,255,.12)',
        handleStyle: { color: '#a259ff' }, textStyle: { color: '#999', fontSize: 9 } },
    ] : [],
    series,
  };
}

// ---------- 首页：期限结构大图 / 选中到期详情 / 偏度矩阵 ----------

const TERM_META = {
  skew: { title: '25Δ Skew', color: '#e0792c', sub: '25Δ Skew = IV(25Δ Call) − IV(25Δ Put)，单位：波动率百分点' },
  bf25: { title: 'Butterfly', color: '#d946a6', sub: 'Butterfly = (IV(25Δ Call) + IV(25Δ Put)) / 2 − ATM IV，单位：波动率百分点' },
  atmIv: { title: 'ATM IV', color: '#a259ff', sub: '平值隐波，在合成期货 F̂ 处对有效行权价插值，单位：%' },
};

// 三种口径都先换算成「波动率百分点」，与页面其它位置显示一致
const termNum = (m, key, prev) => {
  if (!m) return NaN;
  const v = prev
    ? (key === 'atmIv' ? m.atmIvPrev : key === 'skew' ? m.skewPrev : m.bf25Prev)
    : (key === 'atmIv' ? m.atmIv : key === 'skew' ? m.skew : m.bf25);
  return Number.isFinite(v) ? v * 100 : NaN;
};

const lerpOn = (a, b, t) => {
  const w = (t - a.x) / ((b.x - a.x) || 1);
  return { iv: a.y + w * (b.y - a.y), strike: a.k + w * (b.k - a.k) };
};

// 在 delta 轴上插值取 ±0.25 对应的隐波与行权价（行权价用于算 RR Slope）
function wingPoint(month, isCall, prev = false) {
  const ivKey = prev ? (isCall ? 'callIvPrevFit' : 'putIvPrevFit') : (isCall ? 'callIvFit' : 'putIvFit');
  const dKey = prev ? (isCall ? 'callDeltaPrev' : 'putDeltaPrev') : (isCall ? 'callDelta' : 'putDelta');
  const pts = (month.curve || [])
    .filter(p => Number.isFinite(p[ivKey]) && Number.isFinite(p[dKey]))
    .map(p => ({ x: p[dKey], y: p[ivKey], k: p.strike }))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 2) return { iv: NaN, strike: NaN };
  const target = isCall ? 0.25 : -0.25;
  if (target <= pts[0].x) return lerpOn(pts[0], pts[1], target);
  const last = pts[pts.length - 1];
  if (target >= last.x) return lerpOn(pts[pts.length - 2], last, target);
  for (let i = 0; i < pts.length - 1; i++) {
    if (target >= pts[i].x && target <= pts[i + 1].x) return lerpOn(pts[i], pts[i + 1], target);
  }
  return { iv: NaN, strike: NaN };
}

function renderTerm() {
  const months = state.data.months;
  const key = state.termMetric;
  const meta = TERM_META[key];
  $('termTitle').textContent = meta.title;
  $('termSub').textContent = meta.sub + ' · 实线今日 / 虚线昨日，点击图上任意位置切换右侧详情与下方矩阵';
  const labels = months.map(m => m.label);
  const today = months.map(m => { const v = termNum(m, key); return Number.isFinite(v) ? +v.toFixed(2) : null; });
  const prev = months.map(m => { const v = termNum(m, key, true); return Number.isFinite(v) ? +v.toFixed(2) : null; });
  const sel = Math.min(Math.max(state.detailMonth, 0), labels.length - 1);
  const hi = today.map((v, i) => (i === sel && v !== null ? v : null));
  const chart = getChart('termChart');
  // 悬停高亮的竖线跟随选中到期，作为与右侧详情联动的视觉锚点
  const markSel = { silent: true, symbol: 'none', animation: false, label: { show: false }, lineStyle: { color: meta.color, width: 1, type: 'dashed', opacity: .45 }, data: [{ xAxis: labels[sel] }] };
  chart.setOption({
    animation: false,
    grid: { left: 52, right: 24, top: 30, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#fff', borderColor: '#e8e9ed', textStyle: { color: '#222', fontSize: 11 },
      formatter: ps => {
        const i = ps[0].dataIndex;
        const m = months[i];
        const d = termNum(m, key) - termNum(m, key, true);
        return `<b>${m.label}</b> · ${m.days}天<br/>${ps.filter(p => p.seriesName !== '选中').map(p => `${p.marker}${p.seriesName}：${fmt(p.value, 2)}`).join('<br/>')}`
          + `<br/>日差：${Number.isFinite(d) ? (d >= 0 ? '+' : '') + d.toFixed(2) : '--'}`;
      },
    },
    xAxis: {
      type: 'category', data: labels, boundaryGap: false,
      axisLine: { lineStyle: { color: '#d7dae0' } }, axisTick: { show: false },
      axisLabel: { color: '#9aa0aa', fontSize: 10, hideOverlap: true },
    },
    yAxis: {
      type: 'value', scale: true,
      axisLabel: { color: '#9aa0aa', fontSize: 10 },
      splitLine: { lineStyle: { color: '#f0f1f3' } },
    },
    series: [
      {
        name: '今日', type: 'line', data: today, smooth: false, connectNulls: true,
        symbol: 'circle', symbolSize: 6, z: 4,
        lineStyle: { color: meta.color, width: 2.2 }, itemStyle: { color: meta.color },
        markLine: markSel,
      },
      {
        name: '昨日', type: 'line', data: prev, smooth: false, connectNulls: true,
        symbol: 'none', z: 3,
        lineStyle: { color: '#c2c6cd', width: 1.5, type: 'dashed' },
      },
      {
        // 选中点单独放大描边，和右侧详情、下方矩阵高亮行形成同一套提示
        name: '选中', type: 'scatter', data: hi, z: 8, silent: true,
        symbol: 'circle', symbolSize: 13,
        itemStyle: { color: meta.color, borderColor: '#fff', borderWidth: 2.5 },
      },
    ],
  }, true);

  // 点图上任意位置（含曲线以外）都按最近的到期横坐标选中，
  // 只靠 series 的 click 事件必须点中直径 6px 的圆点，实际很难点中
  chart.getZr().off('click');
  chart.getZr().on('click', e => {
    const n = labels.length;
    if (n < 2) return;
    const px = e.offsetX, py = e.offsetY;
    const g = (chart.getOption().grid || [{}])[0] || {};
    const x0 = Number(g.left) || 0;
    const x1 = chart.getWidth() - (Number(g.right) || 0);
    const y0 = Number(g.top) || 0;
    const y1 = chart.getHeight() - (Number(g.bottom) || 0);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    if (px < x0 - 12 || px > x1 + 12 || py < y0 - 12 || py > y1 + 12) return;
    // category 轴上 convertFromPixel 传数组坐标会返回 null，只有单值形式可用；
    // 再用线性映射兜底，确保任何 ECharts 版本下都能命中
    let idx = null;
    try {
      const conv = chart.convertFromPixel({ xAxisIndex: 0 }, px);
      const raw = Array.isArray(conv) ? conv[0] : conv;
      if (Number.isFinite(raw)) idx = Math.round(raw);
    } catch (err) { /* 退回线性映射 */ }
    if (idx === null) idx = Math.round(((px - x0) / ((x1 - x0) || 1)) * (n - 1));
    const i = Math.min(n - 1, Math.max(0, idx));
    if (i === state.detailMonth) return;
    state.detailMonth = i;
    renderTerm();
    renderDetail();
    renderMatrix();
  });
}

function renderDetail() {
  const months = state.data.months;
  const idx = Math.min(Math.max(state.detailMonth | 0, 0), months.length - 1);
  state.detailMonth = idx;
  const m = months[idx];
  const sel = $('detailMonth');
  const want = months.map(x => x.label).join(',');
  if (sel.dataset.labels !== want) {
    sel.innerHTML = months.map((x, i) => `<option value="${i}">${x.label} · ${x.days}天</option>`).join('');
    sel.dataset.labels = want;
  }
  sel.value = String(idx);
  $('detailMeta').textContent = `${m.expiry} · DTE ${m.days}d · ${state.data.productType === 'etf' ? '标的' : '期货'} ${fmt(m.futuresPrice, state.data.productType === 'etf' ? 3 : 1)} · 实线今日 / 虚线昨日`;

  const cw = wingPoint(m, true);
  const pw = wingPoint(m, false);
  const atm = Number.isFinite(m.atmIv) ? m.atmIv * 100 : NaN;
  const cwPrev = wingPoint(m, true, true);
  const pwPrev = wingPoint(m, false, true);
  const atmPrev = Number.isFinite(m.atmIvPrev) ? m.atmIvPrev * 100 : NaN;

  // ---- 微笑曲线 ----
  const curve = (m.curve || []).filter(p => Number.isFinite(p.strike));
  const callPts = curve.filter(p => Number.isFinite(p.callIvFit)).map(p => [p.strike, +(p.callIvFit * 100).toFixed(2)]);
  const putPts = curve.filter(p => Number.isFinite(p.putIvFit)).map(p => [p.strike, +(p.putIvFit * 100).toFixed(2)]);
  // 昨日微笑：同样是过滤后的有效点，供和今日做形状对比
  const callPrevPts = curve.filter(p => Number.isFinite(p.callIvPrevFit)).map(p => [p.strike, +(p.callIvPrevFit * 100).toFixed(2)]);
  const putPrevPts = curve.filter(p => Number.isFinite(p.putIvPrevFit)).map(p => [p.strike, +(p.putIvPrevFit * 100).toFixed(2)]);
  const fx = Number.isFinite(m.synthetic) ? m.synthetic : m.futuresPrice;
  const smile = getChart('smileChart');
  smile.setOption({
    animation: false,
    grid: { left: 44, right: 14, top: 14, bottom: 24 },
    tooltip: {
      backgroundColor: '#fff', borderColor: '#e8e9ed', textStyle: { color: '#222', fontSize: 11 },
      formatter: p => `行权价 ${fmt(p.value[0], 0)}<br/>${p.marker}${p.seriesName} ${fmt(p.value[1], 2)}%`,
    },
    xAxis: {
      type: 'value', scale: true, min: 'dataMin', max: 'dataMax',
      axisLine: { lineStyle: { color: '#d7dae0' } }, axisTick: { show: false },
      axisLabel: { color: '#9aa0aa', fontSize: 9, formatter: v => v.toFixed(0) },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value', scale: true,
      axisLabel: { color: '#9aa0aa', fontSize: 9, formatter: v => v.toFixed(1) + '%' },
      splitLine: { lineStyle: { color: '#f0f1f3' } },
    },
    series: [
      {
        name: 'Call IV 昨日', type: 'line', data: callPrevPts, connectNulls: true,
        symbol: 'none', z: 2,
        lineStyle: { color: 'rgba(224,69,63,.55)', width: 1.4, type: 'dashed' },
      },
      {
        name: 'Put IV 昨日', type: 'line', data: putPrevPts, connectNulls: true,
        symbol: 'none', z: 2,
        lineStyle: { color: 'rgba(22,160,106,.58)', width: 1.4, type: 'dashed' },
      },
      {
        name: 'Call IV', type: 'line', data: callPts, connectNulls: true,
        symbol: 'circle', symbolSize: 3.5,
        lineStyle: { color: '#e0453f', width: 1.6 }, itemStyle: { color: '#e0453f' },
      },
      {
        name: 'Put IV', type: 'line', data: putPts, connectNulls: true,
        symbol: 'circle', symbolSize: 3.5,
        lineStyle: { color: '#16a06a', width: 1.6 }, itemStyle: { color: '#16a06a' },
      },
      {
        name: '25Δ', type: 'scatter',
        data: [
          Number.isFinite(cw.strike) ? [cw.strike, +(cw.iv * 100).toFixed(2)] : null,
          Number.isFinite(pw.strike) ? [pw.strike, +(pw.iv * 100).toFixed(2)] : null,
        ].filter(Boolean),
        symbolSize: 8, z: 6,
        itemStyle: { color: '#7c3aed', borderColor: '#fff', borderWidth: 1.5 },
      },
      {
        name: 'ATM', type: 'scatter',
        data: Number.isFinite(fx) && Number.isFinite(atm) ? [[fx, +atm.toFixed(2)]] : [],
        symbolSize: 8, z: 6,
        itemStyle: { color: '#f5c518', borderColor: '#fff', borderWidth: 1.5 },
      },
    ],
  }, true);

  // ---- 结构拆解 ----
  const skew = (Number.isFinite(cw.iv) && Number.isFinite(pw.iv)) ? (cw.iv - pw.iv) * 100 : NaN;
  const skewPrev = (Number.isFinite(cwPrev.iv) && Number.isFinite(pwPrev.iv)) ? (cwPrev.iv - pwPrev.iv) * 100 : NaN;
  const bf = (Number.isFinite(cw.iv) && Number.isFinite(pw.iv) && Number.isFinite(atm))
    ? ((cw.iv + pw.iv) / 2 - m.atmIv) * 100 : NaN;
  const bfPrev = (Number.isFinite(cwPrev.iv) && Number.isFinite(pwPrev.iv) && Number.isFinite(atmPrev))
    ? ((cwPrev.iv + pwPrev.iv) / 2 - m.atmIvPrev) * 100 : NaN;
  // RR Slope：每 100 点行权价的偏度变化，便于横向比较不同标的的偏度陡峭度
  const span = (Number.isFinite(cw.strike) && Number.isFinite(pw.strike)) ? (cw.strike - pw.strike) / 100 : NaN;
  const slope = Number.isFinite(skew) && span > 0 ? skew / span : NaN;
  const slopePrev = Number.isFinite(skewPrev) && span > 0 ? skewPrev / span : NaN;

  const setVal = (id, diffId, v, d, digits = 2, suffix = '') => {
    $(id).textContent = Number.isFinite(v) ? v.toFixed(digits) + suffix : '--';
    const el = $(diffId);
    el.textContent = Number.isFinite(d) ? `日差 ${d >= 0 ? '+' : ''}${d.toFixed(digits)}` : '日差 --';
    el.className = 'sm-diff ' + cls(d);
  };
  setVal('structSkew', 'structSkewDiff', skew, skew - skewPrev);
  setVal('structBf', 'structBfDiff', bf, bf - bfPrev);
  setVal('structSlope', 'structSlopeDiff', slope, slope - slopePrev, 4);
  $('structCap').textContent = `${m.label} · ${m.days}d`;
  const setWing = (id, kid, iv, k) => {
    $(id).textContent = Number.isFinite(iv) ? (iv * 100).toFixed(2) + '%' : '--';
    $(kid).textContent = Number.isFinite(k) ? 'K ' + fmt(k, 0) : '';
  };
  setWing('structPut', 'structPutK', pw.iv, pw.strike);
  setWing('structAtm', 'structAtmK', m.atmIv, fx);
  setWing('structCall', 'structCallK', cw.iv, cw.strike);
}

function renderMatrix() {
  const months = state.data.months;
  const pts = v => Number.isFinite(v) ? (v * 100).toFixed(2) : '--';
  const dlt = (a, b) => {
    const d = (a - b) * 100;
    return Number.isFinite(d) ? `${d >= 0 ? '+' : ''}${d.toFixed(2)}` : '--';
  };
  const rows = months.map((m, i) => {
    const sel = i === state.detailMonth ? ' matrix-sel' : '';
    return `<tr data-index="${i}" class="matrix-row${sel}">
      <td class="mono">${m.expiry}</td>
      <td class="mono sub">${m.days}d</td>
      <td class="mono">${pts(m.atmIv)}%</td>
      <td class="mono ${cls(m.atmIv - m.atmIvPrev)}">${dlt(m.atmIv, m.atmIvPrev)}</td>
      <td class="mono">${pts(m.skew)}</td>
      <td class="mono ${cls(m.skew - m.skewPrev)}">${dlt(m.skew, m.skewPrev)}</td>
      <td class="mono">${pts(m.bf25)}</td>
      <td class="mono ${cls(m.bf25 - m.bf25Prev)}">${dlt(m.bf25, m.bf25Prev)}</td>
    </tr>`;
  }).join('');
  $('skewMatrix').innerHTML = `<table class="matrix-table">
    <thead><tr>
      <th>到期</th><th>DTE</th><th>ATM IV</th><th>ATM IV 日差</th>
      <th>25Δ Skew</th><th>Skew 日差</th><th>Butterfly</th><th>BF 日差</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
  $('skewMatrix').querySelectorAll('.matrix-row').forEach(tr => {
    tr.addEventListener('click', () => {
      state.detailMonth = Number(tr.dataset.index);
      renderTerm();
      renderDetail();
      renderMatrix();
    });
  });
}

function renderOverview() {
  if (!state.data || !state.data.months || !state.data.months.length) return;
  if (state.detailMonth >= state.data.months.length) state.detailMonth = 0;
  renderTerm();
  renderDetail();
  renderMatrix();
  renderCards();
}

function renderCards() {
  const wrap = $('chartsView');
  // 先释放旧实例，否则 innerHTML 清空后 ECharts 仍绑定在已移除的 DOM 上，图表会变空白
  for (const [id, chart] of state.charts) {
    if (id.startsWith('cardChart')) {
      chart.dispose();
      state.charts.delete(id);
    }
  }
  wrap.innerHTML = '';
  state.data.months.forEach((month, idx) => {
    const card = document.createElement('div');
    card.className = 'month-card';
    const ivChg = Number.isFinite(month.atmIv) && Number.isFinite(month.atmIvPrev)
      ? (month.atmIv - month.atmIvPrev) * 100 : NaN;
    card.innerHTML = `
      <div class="card-head">
        <div class="card-main">
          <span class="card-code">${month.label}</span>
          <span class="card-days">${month.days} 天</span>
        </div>
        <div class="card-metrics">
          <div><div class="metric-value">${fmt(month.futuresPrice, state.data.productType === 'etf' ? 3 : 1)}</div><div class="metric-change ${cls(month.futuresChangePct)}">(${pct(month.futuresChangePct)})</div><div class="metric-label">${state.data.productType === 'etf' ? '标的' : '期货'}</div></div>
          <div><div class="metric-value" style="color:var(--purple)">${fmt(month.atmIv === null ? NaN : month.atmIv * 100)}</div><div class="metric-change ${cls(ivChg)}">(${Number.isFinite(ivChg) ? (ivChg >= 0 ? '+' : '') + ivChg.toFixed(2) : '--'})</div><div class="metric-label">平值隐波</div></div>
        </div>
      </div>
      <div class="legend-row">
        <span><i class="legend-dot" style="background:rgba(22,160,106,.5)"></i>认沽持仓</span>
        <span><i class="legend-dot" style="background:rgba(224,69,63,.45)"></i>认购持仓</span>
        <span><i class="legend-dot" style="background:#a259ff"></i>今日</span>
        <span><i class="legend-dot" style="background:#c9cdd4"></i>昨日</span>
        ${state.history ? '<span><i class="legend-dot" style="background:#d8b4fe"></i>历史</span>' : ''}
      </div>
      <div class="card-chart" id="cardChart${idx}"></div>
      <button class="expand-btn" data-index="${idx}" type="button" title="展开详情">⤢</button>`;
    wrap.appendChild(card);
  });

  wrap.querySelectorAll('.expand-btn').forEach(btn => {
    btn.addEventListener('click', () => openModal(Number(btn.dataset.index)));
  });
  state.data.months.forEach((month, idx) => {
    const chart = getChart(`cardChart${idx}`);
    chart.setOption(chartOption(month), true);
    chart.resize();
  });
}

function chainTable(month) {
  const rows = month.curve.slice().sort((a, b) => state.chainSort === 'asc' ? a.strike - b.strike : b.strike - a.strike);
  const arrow = state.chainSort === 'asc' ? '↑' : '↓';
  const iv = v => (v === null || v === undefined || !Number.isFinite(v * 100)) ? '--' : fmt(v * 100) + '%';
  // 持仓量背景条：按当列最大值归一化后取 0.4 次幂压缩（持仓量长尾很重，纯线性会让非主力
  // 行权价几乎看不见），从单元格左侧填充；留 3% 下限让小额持仓也可见
  const callOiMax = Math.max(1, ...rows.map(p => Number.isFinite(p.callOi) ? p.callOi : 0));
  const putOiMax = Math.max(1, ...rows.map(p => Number.isFinite(p.putOi) ? p.putOi : 0));
  const oiCell = (v, max, side) => {
    if (!Number.isFinite(v)) return `<td class="${side}">--</td>`;
    const color = side === 'call-side' ? 'rgba(224,69,63,.21)' : 'rgba(22,160,106,.23)';
    const w = Math.min(100, Math.max(v > 0 ? 3 : 0, Math.pow(v / max, 0.4) * 100));
    return `<td class="${side} oi-bar" style="background-image:linear-gradient(to right, ${color} ${w.toFixed(1)}%, transparent ${w.toFixed(1)}%)">${v}</td>`;
  };
  const head = `<tr>
    <th colspan="8" class="call-side">看涨期权</th>
    <th class="strike"><button class="strike-sort" type="button" title="点击切换行权价排序">行权价 ${arrow}</button></th>
    <th colspan="8" class="put-side">看跌期权</th>
  </tr><tr>
    <th>Delta</th><th>成交量</th><th>持仓量</th><th>隐波</th><th>涨幅%</th><th>最新价</th><th>卖价</th><th>买价</th>
    <th class="strike">Strike</th>
    <th>买价</th><th>卖价</th><th>最新价</th><th>涨幅%</th><th>隐波</th><th>持仓量</th><th>成交量</th><th>Delta</th>
  </tr>`;
  const underlying = `<tr class="underlying-row">
    <td colspan="8" class="call-side"></td>
    <td class="strike">期货 ${fmt(month.futuresPrice, 1)}<br/><span class="muted">${month.label}</span></td>
    <td colspan="8" class="put-side"></td>
  </tr>`;
  const body = rows.map(p => `<tr>
    <td class="call-side">${fmt(p.callDelta, 3)}</td><td class="call-side">${p.callVolume ?? p.callOi ?? '--'}</td>${oiCell(p.callOi, callOiMax, 'call-side')}
    <td class="call-side">${iv(p.callIv)}</td><td class="call-side ${cls(p.callPct)}">${pct(p.callPct)}</td><td class="call-side">${fmt(p.callPrice)}</td>
    <td class="call-side ask">${fmt(p.callAsk)}</td><td class="call-side bid">${fmt(p.callBid)}</td>
    <td class="strike">${p.strike}</td>
    <td class="put-side bid">${fmt(p.putBid)}</td><td class="put-side ask">${fmt(p.putAsk)}</td>
    <td class="put-side">${fmt(p.putPrice)}</td><td class="put-side ${cls(p.putPct)}">${pct(p.putPct)}</td><td class="put-side">${iv(p.putIv)}</td>
    ${oiCell(p.putOi, putOiMax, 'put-side')}<td class="put-side">${p.putVolume ?? p.putOi ?? '--'}</td><td class="put-side">${fmt(p.putDelta, 3)}</td>
  </tr>`).join('');
  return `<table class="chain-table"><thead>${head}</thead><tbody>${underlying}${body}</tbody></table>`;
}

function bindStrikeSort(root) {
  root.querySelectorAll('.strike-sort').forEach(btn => {
    btn.onclick = () => {
      state.chainSort = state.chainSort === 'asc' ? 'desc' : 'asc';
      if (state.view === 'chain') renderChain();
    };
  });
}

function renderChain() {
  const wrap = $('chainView');
  const options = state.data.months.map((m, i) => `<option value="${i}" ${i === state.selectedMonth ? 'selected' : ''}>${m.label} · ${m.days}天</option>`).join('');
  wrap.innerHTML = `
    <div class="chain-card-title"><span>T型报价</span><span class="muted">数据源：新浪财经 · 隐波按 Black-76 计算</span></div>
    <div class="chain-select"><span>到期月份</span><select id="chainMonth">${options}</select></div>
    <div class="chain-card-title"><span id="chainSummary"></span></div>
    <div>${chainTable(state.data.months[state.selectedMonth])}</div>`;
  bindStrikeSort(wrap);
  $('chainMonth').addEventListener('change', e => {
    state.selectedMonth = Number(e.target.value);
    renderChain();
  });
  const m = state.data.months[state.selectedMonth];
  const tag = state.data.productType === 'etf' ? '标的' : '期货';
  $('chainSummary').textContent = `${m.label}　${tag} ${fmt(m.futuresPrice, state.data.productType === 'etf' ? 3 : 1)}　平值隐波 ${fmt(m.atmIv === null ? NaN : m.atmIv * 100)}%　偏度 ${fmt(m.skew === null ? NaN : m.skew * 100)}　蝶式 ${fmt(m.bf25 == null ? NaN : m.bf25 * 100)}　预期波动 ${fmt(m.expectedMove, state.data.productType === 'etf' ? 3 : 1)} ${state.data.productType === 'etf' ? '元' : '点'}`;
}

async function loadQuote() {
  const q = state.quote;
  if (!q.month) return;
  try {
    const res = await fetch(`/api/quote?product=${state.product}&month=${q.month}&period=${q.period}&t=${Date.now()}`);
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error || '行情接口异常');
    q.data = json;
    renderQuoteMetrics();
    renderQuoteChart();
  } catch (e) {
    $('quoteNote').textContent = '行情加载失败：' + e.message;
  }
}

function renderQuoteMetrics() {
  const c = state.quote.data.current;
  const isEtf = state.data && state.data.productType === 'etf';
  const pctOrDash = v => Number.isFinite(v) ? `${fmt(v, 1)}%` : '--';
  const items = [
    { label: isEtf ? '标的' : '期货', value: fmt(c.futures, isEtf ? 3 : 1), sub: pct(c.changePct), subCls: cls(c.changePct) },
    { label: '隐波', value: fmt(c.atmIv), sub: '平值隐波', color: '#a259ff' },
    { label: '实波', value: fmt(c.rv22), sub: '22日', color: '#16a06a' },
    { label: '偏度', value: fmt(c.skew), sub: '25 delta', color: '#e0792c' },
    { label: '蝶式', value: fmt(c.bf25), sub: 'BF25', color: '#d946a6' },
    { label: '隐波%', value: pctOrDash(c.ivPercentile), sub: '历史百分位' },
    { label: '偏度%', value: pctOrDash(c.skewPercentile), sub: '历史百分位' },
    { label: '蝶式%', value: pctOrDash(c.bfPercentile), sub: '历史百分位' },
    { label: '预期波动', value: fmt(c.expectedMove, isEtf ? 3 : 1), sub: isEtf ? '元' : '点', color: '#2f8fd8' },
  ];
  $('quoteMetrics').innerHTML = items.map(it => `<div class="quote-metric">
    <div class="label">${it.label}</div>
    <div class="value" ${it.color ? `style="color:${it.color}"` : ''}>${it.value}</div>
    <div class="sub ${it.subCls || ''}">${it.sub}</div>
  </div>`).join('');
  const q = state.quote.data;
  const cur = q.current || {};
  let note;
  if (q.intraday) {
    note = '分时/5日模式下，波动率指标以当前值作为参考线（新浪期权历史数据为日线）。';
  } else if (isEtf) {
    const n = Number.isFinite(cur.historyDays) ? cur.historyDays : 0;
    note = `ETF 期权新浪不提供历史日线，隐波/偏度/蝶式由本站按日归档（当前 ${n} 个交易日），`
      + '攒够 2 天后自动连成曲线；不足时以当前值画虚线参考。实波取自标的 ETF 的 22 日滚动波动率。';
  } else {
    note = '波动率指标按日对齐：隐波/偏度/预期波动由期权日线重建，实波为标的指数 22 日滚动波动率。';
    if (Number.isFinite(cur.historyDays)) {
      note += cur.historyDays === 0
        ? '（该月份暂无可重建的历史隐波）'
        : (cur.historyDays < 20
          ? `（该月份仅 ${cur.historyDays} 个交易日历史，百分位样本不足，暂不显示）`
          : `（历史样本 ${cur.historyDays} 个交易日）`);
    }
  }
  $('quoteNote').textContent = note;
}

function renderQuoteChart() {
  const d = state.quote.data;
  if (!d) return;
  const chart = getChart('quoteChart');
  const labels = d.klines.map(k => d.intraday ? k.date.slice(11, 16) : k.date.slice(5));
  const isKline = state.quote.type === 'kline';
  const priceName = state.data && state.data.productType === 'etf' ? '标的' : '期货';
  const priceSeries = isKline ? [{
    name: priceName, type: 'candlestick', yAxisIndex: 0,
    data: d.klines.map(k => [k.open, k.close, k.low, k.high]),
    itemStyle: { color: '#e0453f', color0: '#16a06a', borderColor: '#e0453f', borderColor0: '#16a06a' },
    z: 3,
  }] : [{
    name: priceName, type: 'line', yAxisIndex: 0, data: d.klines.map(k => k.close),
    smooth: false, symbol: 'none', lineStyle: { color: '#2f8fd8', width: 2 },
    areaStyle: { color: 'rgba(47,143,216,.12)' }, z: 3,
  }];
  const volumeSeries = [{
    name: '成交量', type: 'bar', yAxisIndex: 1, data: d.klines.map(k => k.volume),
    itemStyle: { color: 'rgba(160,170,185,.28)' }, barWidth: '55%', z: 1,
  }];
  const meta = {
    atmIv: { name: '平值隐波', color: '#a259ff', axis: 2, unit: '%' },
    rv22: { name: '实波', color: '#16a06a', axis: 2, unit: '%' },
    skew: { name: '偏度', color: '#e0792c', axis: 2, unit: '%' },
    // 蝶式数值量级（0.2~1.5）远小于隐波（30~50），共用隐波轴会贴底看不清，单独给一条隐藏轴
    bf25: { name: '蝶式', color: '#d946a6', axis: 5, unit: '' },
    oi: { name: '持仓量', color: '#eab308', axis: 3, unit: '' },
    em: { name: '预期波动', color: '#2f8fd8', axis: 4, unit: '' },
  };
  // 退化序列（当前值参考线）画虚线，与真实逐日曲线区分
  const flatKeys = Array.isArray(d.flatKeys) ? d.flatKeys : (d.intraday ? Object.keys(meta) : []);
  const overlaySeries = [...state.quote.overlays].filter(k => meta[k]).map(k => ({
    name: meta[k].name, type: 'line', yAxisIndex: meta[k].axis, data: d.overlays[k],
    smooth: false, symbol: 'none', connectNulls: true,
    lineStyle: { color: meta[k].color, width: 1.8, type: flatKeys.includes(k) ? 'dashed' : 'solid' },
    itemStyle: { color: meta[k].color }, z: 5,
  }));
  chart.setOption({
    animation: false,
    grid: { left: 58, right: 62, top: 28, bottom: 56 },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'cross', crossStyle: { color: '#bbb' } },
      backgroundColor: '#fff', borderColor: '#e8e9ed', textStyle: { color: '#222', fontSize: 11 },
      formatter: params => {
        const i = params[0].dataIndex;
        const k = d.klines[i];
        let html = `<b>${d.klines[i].date}</b><br/>开 ${fmt(k.open,1)} 高 ${fmt(k.high,1)} 低 ${fmt(k.low,1)} 收 ${fmt(k.close,1)}<br/>成交量 ${k.volume ?? '--'}　持仓 ${k.oi ?? '--'}`;
        params.forEach(p => {
          const m = Object.values(meta).find(x => x.name === p.seriesName);
          if (m || p.seriesName === priceName) {
            const v = Array.isArray(p.value) ? p.value[1] : p.value;
            html += `<br/>${p.marker}${p.seriesName}：${Number.isFinite(v) ? fmt(v, 2) : '--'}${m ? m.unit : ''}`;
          }
        });
        return html;
      },
    },
    xAxis: { type: 'category', data: labels, boundaryGap: true, axisLine: { lineStyle: { color: '#d7dae0' } }, axisLabel: { color: '#9aa0aa', fontSize: 10, hideOverlap: true } },
    yAxis: [
      { type: 'value', scale: true, position: 'left', axisLabel: { color: '#9aa0aa', fontSize: 10 }, splitLine: { lineStyle: { color: '#f0f1f3' } } },
      // 成交量轴隐藏，但把刻度上限压到最大量的 4 倍，使最高柱只占绘图区约 1/4 高度，
      // 避免柱子顶到图上把 K 线遮住
      { type: 'value', position: 'right', show: false, min: 0, max: v => Math.max(v.max, 1) * 4 },
      { type: 'value', scale: true, position: 'right', axisLabel: { formatter: v => `${v}%`, color: '#9aa0aa', fontSize: 10 }, splitLine: { show: false } },
      { type: 'value', scale: true, position: 'right', show: false },
      { type: 'value', scale: true, position: 'right', show: false },
      { type: 'value', scale: true, position: 'right', show: false },
    ],
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, start: 0, end: 100 },
      { type: 'slider', xAxisIndex: 0, height: 16, bottom: 8, borderColor: 'transparent', backgroundColor: '#f7f7f9', fillerColor: 'rgba(162,89,255,.12)', handleStyle: { color: '#a259ff' }, textStyle: { color: '#999', fontSize: 9 } },
    ],
    series: [...priceSeries, ...volumeSeries, ...overlaySeries],
  }, true);
  chart.resize();
}

function openModal(idx) {
  const month = state.data.months[idx];
  $('modalTitle').textContent = `${state.data ? state.data.productLabel : '标的'} · ${month.label}`;
  $('modalSub').textContent = `到期 ${month.expiry} · 剩余 ${month.days} 天 · 平值隐波 ${fmt(month.atmIv === null ? NaN : month.atmIv * 100)}% · 偏度 ${fmt(month.skew === null ? NaN : month.skew * 100)} · 蝶式 ${fmt(month.bf25 == null ? NaN : month.bf25 * 100)} · 预期波动 ${fmt(month.expectedMove, 1)} 点`;
  $('detailModal').dataset.index = String(idx);
  $('detailModal').showModal();
  const chart = getChart('modalChart');
  // 模态框刚打开时容器宽度可能还没稳定，ECharts 会按错误宽度布局（图表挤在左侧一条）。
  // 渲染前后各 resize 一次，再用双 rAF 兜底修正，配合 ResizeObserver。
  chart.resize();
  chart.setOption(chartOption(month, true, true), true);
  requestAnimationFrame(() => {
    chart.resize();
    requestAnimationFrame(() => chart.resize());
  });
}

function render() {
  if (!state.data) return;
  $('productBtnLabel').textContent = state.data.productLabel;
  renderSide();
  if (!state.quote.month || !state.data.months.some(m => m.label === state.quote.month)) {
    state.quote.month = state.data.months[0] ? state.data.months[0].label : '';
  }
  const select = $('quoteMonth');
  // 用标签串比对而不是数量：不同品种可能有相同月份个数但月份不同（如 au 2702/2704 与 m 2703/2705）
  const wantLabels = state.data.months.map(m => m.label).join(',');
  if (select && select.dataset.labels !== wantLabels) {
    select.innerHTML = state.data.months.map(m => `<option value="${m.label}">${m.label} · ${m.days}天</option>`).join('');
    select.dataset.labels = wantLabels;
  }
  if (select) select.value = state.quote.month;
  if (state.view === 'overview') renderOverview();
  else if (state.view === 'quote') loadQuote();
  else renderChain();
}

function bindEvents() {
  // 左侧栏收起/展开：收起后主图区独占整行，图表需要手动 resize（ECharts 不跟随容器）
  const setSideHidden = hidden => {
    const ws = document.querySelector('.workspace');
    if (ws) ws.classList.toggle('side-hidden', hidden);
    $('sideRestore').classList.toggle('hidden', !hidden);
    try { localStorage.setItem('optionlab.sideHidden', hidden ? '1' : '0'); } catch (e) { /* 隐私模式下忽略 */ }
    setTimeout(() => state.charts.forEach(c => { try { c.resize(); } catch (e) { /* 已销毁的实例 */ } }), 60);
  };
  $('sidebarToggle').addEventListener('click', () => setSideHidden(true));
  $('sideRestore').addEventListener('click', () => setSideHidden(false));
  try { if (localStorage.getItem('optionlab.sideHidden') === '1') setSideHidden(true); } catch (e) { /* 忽略 */ }

  $('productBtn').addEventListener('click', e => {
    e.stopPropagation();
    const menu = $('productMenu');
    if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
    openProductMenu();
  });
  // 面板内的点击不要冒泡到 document，否则一交互就关闭
  $('productMenu').addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => $('productMenu').classList.add('hidden'));
  $('pmSearch').addEventListener('input', e => {
    pm.q = e.target.value;
    $('pmClear').classList.toggle('hidden', !pm.q);
    renderProductPanel();
  });
  $('pmSearch').addEventListener('keydown', e => {
    if (e.key === 'Escape') $('productMenu').classList.add('hidden');
    if (e.key === 'Enter') {
      const first = $('pmList').querySelector('.pm-item');
      if (first) first.click();
    }
  });
  $('pmClear').addEventListener('click', () => {
    pm.q = '';
    $('pmSearch').value = '';
    $('pmClear').classList.add('hidden');
    renderProductPanel();
    $('pmSearch').focus();
  });
  // 顶部导航：全部品种 / 板块 / 交易所 —— 点击即打开品种面板并按该维度筛选
  $$('.nav-tab').forEach(tab => {
    tab.addEventListener('click', e => {
      e.stopPropagation();
      pm.mode = tab.dataset.mode;
      pm.filter = '全部';
      $$('.nav-tab').forEach(t => t.classList.toggle('active', t === tab));
      openProductMenu();
    });
  });
  document.querySelectorAll('.main-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      state.view = tab.dataset.tab;
      document.querySelectorAll('.main-tab').forEach(t => t.classList.toggle('active', t === tab));
      $('overviewView').classList.toggle('hidden', state.view !== 'overview');
      $('quoteView').classList.toggle('hidden', state.view !== 'quote');
      $('chainView').classList.toggle('hidden', state.view !== 'chain');
      render();
      setTimeout(() => state.charts.forEach(c => c.resize()), 0);
    });
  });
  document.querySelectorAll('#termBtns button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.termMetric = btn.dataset.metric;
      document.querySelectorAll('#termBtns button').forEach(b => b.classList.toggle('active', b === btn));
      renderTerm();
    });
  });
  $('detailMonth').addEventListener('change', e => {
    state.detailMonth = Number(e.target.value) || 0;
    renderTerm();
    renderDetail();
    renderMatrix();
  });
  $('historyToggle').addEventListener('change', e => {
    state.history = e.target.checked;
    render();
  });
  $('refreshBtn').addEventListener('click', loadData);
  $('modalClose').addEventListener('click', () => $('detailModal').close());
  document.querySelectorAll('.info').forEach(el => {
    el.addEventListener('mouseenter', () => {
      const box = $('tipBox');
      box.textContent = TIPS[el.dataset.tip] || '';
      const r = el.getBoundingClientRect();
      box.style.left = Math.min(r.left, window.innerWidth - 440) + 'px';
      box.style.top = (r.bottom + 8) + 'px';
      box.classList.remove('hidden');
    });
    el.addEventListener('mouseleave', () => $('tipBox').classList.add('hidden'));
  });
  $('quoteMonth').addEventListener('change', e => {
    state.quote.month = e.target.value;
    loadQuote();
  });
  document.querySelectorAll('#periodBtns button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quote.period = btn.dataset.period;
      $$('#periodBtns button').forEach(b => b.classList.toggle('active', b === btn));
      loadQuote();
    });
  });
  document.querySelectorAll('#typeBtns button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quote.type = btn.dataset.type;
      $$('#typeBtns button').forEach(b => b.classList.toggle('active', b === btn));
      renderQuoteChart();
    });
  });
  document.querySelectorAll('#overlayToggles input').forEach(input => {
    input.addEventListener('change', () => {
      const key = input.dataset.key;
      if (input.checked) state.quote.overlays.add(key); else state.quote.overlays.delete(key);
      input.parentElement.classList.toggle('active', input.checked);
      renderQuoteChart();
    });
  });
  $('helpBtn').addEventListener('click', () => {
    alert('OptionLab 期权波动率分析：\n\n1. 首页期限结构大图（25Δ Skew / Butterfly / ATM IV 三种口径）与偏度矩阵\n2. 选中到期的隐波微笑曲线、结构拆解\n3. 行情图表：标的 K 线叠加平值隐波/偏度/蝶式/实波\n4. T 型报价与合约详情弹窗\n5. 支持股指、商品、ETF 三类期权共 40+ 品种\n\n所有指标由新浪财经行情自行计算，仅供参考。');
  });
  // ?noauto=1 关闭自动刷新（便于自动化截图/调试，正常访问不受影响）
  if (!/[?&]noauto=1/.test(location.search)) {
    setInterval(() => {
      state.countdown -= 1;
      if (state.countdown <= 0) loadData();
      $('countdown').textContent = Math.max(state.countdown, 0);
    }, 1000);
  }
  window.addEventListener('resize', () => {
    state.charts.forEach(c => c.resize());
  });
  // 模态图容器尺寸变化时自动修正，兜底「展开后图表挤在左侧、刷新才恢复」的问题
  const modalChartEl = $('modalChart');
  if (modalChartEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      const c = state.charts.get('modalChart');
      if (c) c.resize();
    }).observe(modalChartEl);
  }
}

function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

bindEvents();
loadData();
loadProducts();
