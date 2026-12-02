'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;
// 打包成单文件可执行程序后，__dirname 指向只读的虚拟快照：可写目录必须落在程序同级，
// 静态资源也优先读同级 public/（这样改样式不用重新打包）
const IS_PACKED = !!process.pkg || !!process.env.SEA;
const APP_DIR = IS_PACKED ? path.dirname(process.execPath) : ROOT;
const PUBLIC_DIR = IS_PACKED && fs.existsSync(path.join(APP_DIR, 'public'))
  ? path.join(APP_DIR, 'public')
  : path.join(ROOT, 'public');
const CACHE_DIR = IS_PACKED ? path.join(APP_DIR, 'data') : path.join(ROOT, 'data');
// ETF 期权缺少公开历史日线，改为运行期按日归档，落盘在这里
const ETF_HIST_DIR = path.join(CACHE_DIR, 'etf-iv');
const UT = Number(process.env.UT || 'bd1d9ddb04089700cf9c27f6f7426281');
const RISK_FREE = Number(process.env.RISK_FREE || 0.02);
// 历史样本少于该值时不算百分位：样本太少时排名只有 0/14/28… 这种跨度，没有参考意义
const MIN_PCT_SAMPLES = 20;
const SNAPSHOT_TTL = Number(process.env.SNAPSHOT_TTL || 45) * 1000;
const HISTORY_TTL = Number(process.env.HISTORY_TTL || 3600) * 1000;

const PRODUCTS = {
  // ===== 中金所 股指期权 =====
  mo: { type: 'index', exName: '中金所', group: '股指期权', label: '中证1000股指期权', short: 'IM', name: '中证1000', index: 'sh000852', future: 'IM', product: 'mo', exchange: 'cffex' },
  io: { type: 'index', exName: '中金所', group: '股指期权', label: '沪深300股指期权', short: 'IF', name: '沪深300', index: 'sh000300', future: 'IF', product: 'io', exchange: 'cffex' },
  ho: { type: 'index', exName: '中金所', group: '股指期权', label: '上证50股指期权', short: 'IH', name: '上证50', index: 'sh000016', future: 'IH', product: 'ho', exchange: 'cffex' },

  // ===== 郑商所 商品期权 =====
  sr: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '白糖期权', short: 'SR', name: '白糖', product: 'sr', exchange: 'czce', future: 'SR' },
  cf: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '棉花期权', short: 'CF', name: '棉花', product: 'cf', exchange: 'czce', future: 'CF' },
  ta: { type: 'commodity', exName: '郑商所', group: '商品期权', label: 'PTA期权', short: 'TA', name: 'PTA', product: 'ta', exchange: 'czce', future: 'TA' },
  ma: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '甲醇期权', short: 'MA', name: '甲醇', product: 'ma', exchange: 'czce', future: 'MA' },
  rm: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '菜粕期权', short: 'RM', name: '菜粕', product: 'rm', exchange: 'czce', future: 'RM' },
  oi: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '菜油期权', short: 'OI', name: '菜油', product: 'oi', exchange: 'czce', future: 'OI' },
  pk: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '花生期权', short: 'PK', name: '花生', product: 'pk', exchange: 'czce', future: 'PK' },
  fg: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '玻璃期权', short: 'FG', name: '玻璃', product: 'fg', exchange: 'czce', future: 'FG' },
  ap: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '苹果期权', short: 'AP', name: '苹果', product: 'ap', exchange: 'czce', future: 'AP' },
  px: { type: 'commodity', exName: '郑商所', group: '商品期权', label: '对二甲苯期权', short: 'PX', name: '对二甲苯', product: 'PX', exchange: 'czce', future: 'PX' },

  // ===== 大商所 商品期权 =====
  m: { type: 'commodity', exName: '大商所', group: '商品期权', label: '豆粕期权', short: 'M', name: '豆粕', product: 'm_o', exchange: 'dce', future: 'm' },
  c: { type: 'commodity', exName: '大商所', group: '商品期权', label: '玉米期权', short: 'C', name: '玉米', product: 'c_o', exchange: 'dce', future: 'c' },
  i: { type: 'commodity', exName: '大商所', group: '商品期权', label: '铁矿石期权', short: 'I', name: '铁矿石', product: 'i_o', exchange: 'dce', future: 'i' },
  l: { type: 'commodity', exName: '大商所', group: '商品期权', label: '塑料期权', short: 'L', name: '聚乙烯', product: 'l_o', exchange: 'dce', future: 'l' },
  v: { type: 'commodity', exName: '大商所', group: '商品期权', label: 'PVC期权', short: 'V', name: 'PVC', product: 'v_o', exchange: 'dce', future: 'v' },
  pp: { type: 'commodity', exName: '大商所', group: '商品期权', label: '聚丙烯期权', short: 'PP', name: '聚丙烯', product: 'pp_o', exchange: 'dce', future: 'pp' },
  eg: { type: 'commodity', exName: '大商所', group: '商品期权', label: '乙二醇期权', short: 'EG', name: '乙二醇', product: 'eg_o', exchange: 'dce', future: 'eg' },
  eb: { type: 'commodity', exName: '大商所', group: '商品期权', label: '苯乙烯期权', short: 'EB', name: '苯乙烯', product: 'eb_o', exchange: 'dce', future: 'eb' },
  pg: { type: 'commodity', exName: '大商所', group: '商品期权', label: 'LPG期权', short: 'PG', name: '液化石油气', product: 'pg_o', exchange: 'dce', future: 'pg' },
  lh: { type: 'commodity', exName: '大商所', group: '商品期权', label: '生猪期权', short: 'LH', name: '生猪', product: 'lh_o', exchange: 'dce', future: 'lh' },

  // ===== 上期所 商品期权 =====
  au: { type: 'commodity', exName: '上期所', group: '商品期权', label: '黄金期权', short: 'AU', name: '黄金', product: 'au_o', exchange: 'shfe', future: 'au' },
  ag: { type: 'commodity', exName: '上期所', group: '商品期权', label: '白银期权', short: 'AG', name: '白银', product: 'ag_o', exchange: 'shfe', future: 'ag' },
  cu: { type: 'commodity', exName: '上期所', group: '商品期权', label: '铜期权', short: 'CU', name: '铜', product: 'cu_o', exchange: 'shfe', future: 'cu' },
  rb: { type: 'commodity', exName: '上期所', group: '商品期权', label: '螺纹钢期权', short: 'RB', name: '螺纹钢', product: 'rb_o', exchange: 'shfe', future: 'rb' },
  ru: { type: 'commodity', exName: '上期所', group: '商品期权', label: '天然橡胶期权', short: 'RU', name: '天然橡胶', product: 'ru_o', exchange: 'shfe', future: 'ru' },
  zn: { type: 'commodity', exName: '上期所', group: '商品期权', label: '锌期权', short: 'ZN', name: '锌', product: 'zn_o', exchange: 'shfe', future: 'zn' },
  al: { type: 'commodity', exName: '上期所', group: '商品期权', label: '铝期权', short: 'AL', name: '铝', product: 'al_o', exchange: 'shfe', future: 'al' },
  ni: { type: 'commodity', exName: '上期所', group: '商品期权', label: '镍期权', short: 'NI', name: '镍', product: 'ni_o', exchange: 'shfe', future: 'ni' },
  ao: { type: 'commodity', exName: '上期所', group: '商品期权', label: '氧化铝期权', short: 'AO', name: '氧化铝', product: 'ao_o', exchange: 'shfe', future: 'ao' },
  br: { type: 'commodity', exName: '上期所', group: '商品期权', label: '丁二烯橡胶期权', short: 'BR', name: '丁二烯橡胶', product: 'br_o', exchange: 'shfe', future: 'br' },

  // ===== 广期所 商品期权 =====
  si: { type: 'commodity', exName: '广期所', group: '商品期权', label: '工业硅期权', short: 'SI', name: '工业硅', product: 'si_o', exchange: 'gfex', future: 'si' },
  lc: { type: 'commodity', exName: '广期所', group: '商品期权', label: '碳酸锂期权', short: 'LC', name: '碳酸锂', product: 'lc_o', exchange: 'gfex', future: 'lc' },

  // ===== 上海国际能源交易中心 =====
  sc: { type: 'commodity', exName: '能源中心', group: '商品期权', label: '原油期权', short: 'SC', name: '原油', product: 'sc_o', exchange: 'ine', future: 'sc' },
  bc: { type: 'commodity', exName: '能源中心', group: '商品期权', label: '国际铜期权', short: 'BC', name: '国际铜', product: 'bc_o', exchange: 'ine', future: 'bc' },

  // ===== 上交所 股票期权 =====
  sse50: { type: 'etf', exName: '上交所', group: '股票期权', label: '50ETF期权', short: '510050', name: '上证50ETF', exchange: '上交所', cate: '50ETF', index: 'sh510050' },
  sse300: { type: 'etf', exName: '上交所', group: '股票期权', label: '300ETF期权', short: '510300', name: '沪深300ETF', exchange: '上交所', cate: '300ETF', index: 'sh510300' },
  sse500: { type: 'etf', exName: '上交所', group: '股票期权', label: '500ETF期权', short: '510500', name: '中证500ETF', exchange: '上交所', cate: '500ETF', index: 'sh510500' },
  sse588: { type: 'etf', exName: '上交所', group: '股票期权', label: '科创50ETF期权', short: '588000', name: '科创50ETF', exchange: '上交所', cate: '科创50', index: 'sh588000' },
  sse588080: { type: 'etf', exName: '上交所', group: '股票期权', label: '科创板50ETF期权', short: '588080', name: '科创板50ETF', exchange: '上交所', cate: '科创板50', index: 'sh588080' },

  // ===== 深交所 股票期权 =====
  szse100: { type: 'etf', exName: '深交所', group: '股票期权', label: '深证100ETF期权', short: '159901', name: '深证100ETF', exchange: '深交所', cate: '159901', index: 'sz159901' },
  szse159: { type: 'etf', exName: '深交所', group: '股票期权', label: '创业板ETF期权', short: '159915', name: '创业板ETF', exchange: '深交所', cate: '159915', index: 'sz159915' },
  szse300: { type: 'etf', exName: '深交所', group: '股票期权', label: '300ETF期权(深)', short: '159919', name: '沪深300ETF(深)', exchange: '深交所', cate: '159919', index: 'sz159919' },
  szse500: { type: 'etf', exName: '深交所', group: '股票期权', label: '500ETF期权(深)', short: '159922', name: '中证500ETF(深)', exchange: '深交所', cate: '159922', index: 'sz159922' },
};

// 拼音首字母，供前端搜索框「拼音」检索（如 dp → 豆粕期权）
const PRODUCT_PY = {
  mo: 'zz1000gz gzqq', io: 'hs300gz gzqq', ho: 'sz50gz gzqq',
  sr: 'bt', cf: 'mh', ta: 'pta', ma: 'jc', rm: 'cp', oi: 'cy', pk: 'hs', fg: 'bl', ap: 'pg', px: 'dejb',
  m: 'dp', c: 'ym', i: 'tks', l: 'jyx sl', v: 'pvc', pp: 'jbx', eg: 'yec', eb: 'byx', pg: 'lpg yhsyq', lh: 'sz',
  au: 'hj', ag: 'by', cu: 't', rb: 'lwg', ru: 'trxj', zn: 'x', al: 'l', ni: 'n', ao: 'yhl', br: 'dexxj',
  si: 'gyg', lc: 'tsl', sc: 'yy', bc: 'gjt',
  sse50: 'sz50etf wj50', sse300: 'hs300etf', sse500: 'zz500etf', sse588: 'kc50etf', sse588080: 'kcb50etf',
  szse100: 'sz100etf', szse159: 'cybetf', szse300: 'hs300etf', szse500: 'zz500etf',
};
for (const [code, py] of Object.entries(PRODUCT_PY)) {
  if (PRODUCTS[code]) PRODUCTS[code].py = py;
}

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  'Referer': 'https://stock.finance.sina.com.cn/',
  'Accept': '*/*',
};

const snapshotCache = new Map();
const historyCache = new Map();
// 按需构建历史隐波时需要「指数日线 + 当前行权价集合」，快照阶段先存下来，
// 供懒加载复用（值只含本地已抓到的数组，不额外发请求）
const historyInputs = new Map();

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchBuffer(url, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await sleep(300 * (i + 1));
    }
  }
  throw lastErr;
}

// 打包后的 Node 是精简 ICU 版本，TextDecoder 可能不认识 gb18030（新浪行情是 GBK 编码），
// 此时退回纯 JS 的 iconv-lite，保证可执行文件与源码运行行为一致
let iconvLib;
function decodeBuffer(buf, encoding) {
  const norm = String(encoding || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(norm).decode(buf);
  } catch (e) {
    if (iconvLib === undefined) {
      try { iconvLib = require('iconv-lite'); } catch (err) { iconvLib = null; }
    }
    if (iconvLib) return iconvLib.decode(Buffer.from(buf), norm);
    return Buffer.from(buf).toString('utf8');
  }
}

async function fetchText(url, encoding = 'utf-8') {
  const buf = await fetchBuffer(url);
  return decodeBuffer(buf, encoding);
}

async function fetchJson(url) {
  const text = await fetchText(url);
  return JSON.parse(text.replace(/^\/\*[\s\S]*?\*\/\s*/, '').trim());
}

async function fetchJsonp(url) {
  const raw = (await fetchText(url)).trim();
  // 多数接口是 cb({...}) 形式，但个别接口（如 StockOptionService）直接返回裸 JSON
  const start = raw.indexOf('(');
  const end = raw.lastIndexOf(')');
  if (start < 0 || end <= start) {
    if (raw.startsWith('{') || raw.startsWith('[')) return JSON.parse(raw);
    throw new Error('JSONP 格式异常: ' + raw.slice(0, 120));
  }
  return JSON.parse(raw.slice(start + 1, end));
}

// ---------- 新浪行情解析 ----------
function parseQuotes(text) {
  const out = {};
  const re = /var hq_str_([^=]+)="([^"]*)"/g;
  let m;
  while ((m = re.exec(text))) out[m[1]] = m[2] ? m[2].split(',') : [];
  return out;
}

function num(v, fallback = null) {
  if (v === undefined || v === null || v === '' || v === '-') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// 新浪期货实时行情代码必须大写：nf_M2701 / nf_SR2701 / nf_IM2612
// （日K的 JSON 接口大小写都认，实时行情不认小写）
function futSymbol(code) {
  return 'nf_' + String(code).toUpperCase();
}

// 新浪期货实时行情有两种字段布局，按首字段是否为中文名区分：
// 1) 中金所金融期货（IM/IF/IC/IH）：无名称字段，[0]开 [1]高 [2]低 [3]最新 [4]量 [6]持仓 [13]昨收 [36]日期 [37]时间
// 2) 商品期货（DCE/CZCE/SHFE）：[0]名称 [1]时间 [2]开 [3]高 [4]低 [8]最新 [10]昨结 [13]持仓 [14]量 [17]日期
function parseFuturesQuote(arr) {
  if (!arr || !arr.length) return null;
  const named = !Number.isFinite(Number(arr[0]));
  if (named) {
    return {
      last: num(arr[8]), prev: num(arr[10]), oi: num(arr[13]), volume: num(arr[14]),
      open: num(arr[2]), high: num(arr[3]), low: num(arr[4]),
      date: String(arr[17] || '').trim(),
      time: hhmmss(arr[1]),
      name: String(arr[0] || ''),
    };
  }
  return {
    last: num(arr[3]), prev: num(arr[13]), oi: num(arr[6]), volume: num(arr[4]),
    open: num(arr[0]), high: num(arr[1]), low: num(arr[2]),
    date: String(arr[36] || '').trim(),
    time: String(arr[37] || '').trim(),
    name: String(arr[49] || ''),
  };
}

// 商品期货时间字段是 135544 这种紧凑格式，统一成 13:55:44
function hhmmss(v) {
  const s = String(v || '').trim();
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 2)}:${s.slice(2, 4)}:${s.slice(4, 6)}`;
  return s;
}

function expiryToMs(dateStr) {
  // 中金所股指期权到期日为到期月份第三个星期五 15:00 交割
  return new Date(`${dateStr}T15:00:00+08:00`).getTime();
}

// 商品期权到期日近似（合约月份为 monthCode，如 m2701 → 2027 年 1 月）
// 各交易所规则：
//   大商所/广期所：标的期货交割月前一个月的第 5 个交易日
//   郑商所：      标的期货交割月前一个月的第 3 个交易日
//   上期所/能源中心：标的期货交割月前一个月的倒数第 5 个交易日
// 未扣法定节假日，误差 1~3 天，对 T 的影响约 1%~5%，隐波影响可忽略
function commodityExpiry(monthCode, exchange) {
  const m = String(monthCode).match(/(\d{4})$/);
  if (!m) return null;
  const year = 2000 + Number(m[1].slice(0, 2));
  const mm = Number(m[1].slice(2, 4));
  let ey = year, em = mm - 1;
  if (em <= 0) { em = 12; ey = year - 1; }
  const fromEnd = exchange === 'shfe' || exchange === 'ine';
  const nth = fromEnd ? 5 : (exchange === 'czce' ? 3 : 5);
  if (fromEnd) {
    // 从月末往前数第 nth 个交易日
    const d = new Date(Date.UTC(ey, em, 0)); // em 月的最后一天
    let count = 0;
    while (count < nth) {
      const wd = d.getUTCDay();
      if (wd !== 0 && wd !== 6) count++;
      if (count < nth) d.setUTCDate(d.getUTCDate() - 1);
    }
    return d.toISOString().slice(0, 10);
  }
  const d = new Date(Date.UTC(ey, em - 1, 1));
  let count = 0;
  while (count < nth) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
    if (count < nth) d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

function thirdFriday(year, monthIndex) {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  const weekday = d.getUTCDay();
  const offset = (5 - weekday + 7) % 7;
  return new Date(Date.UTC(year, monthIndex, 1 + offset + 14)).toISOString().slice(0, 10);
}

function shortMonth(code) {
  const m = code.match(/(\d{4})$/);
  return m ? m[1] : code;
}

// ---------- 数理工具 ----------
function normCdf(x) {
  // Abramowitz-Stegun 7.1.26, |误差| < 7.5e-8
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

function black76Price(F, K, T, sigma, r, isCall) {
  if (!(F > 0) || !(K > 0) || !(T > 0) || !(sigma > 0)) return NaN;
  const sq = Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / (sigma * sq);
  const d2 = d1 - sigma * sq;
  const df = Math.exp(-r * T);
  return isCall ? df * (F * normCdf(d1) - K * normCdf(d2)) : df * (K * normCdf(-d2) - F * normCdf(-d1));
}

function impliedVol(price, F, K, T, r, isCall, eps = 0.05) {
  if (!(price > 0) || !(F > 0) || !(K > 0) || !(T > 0)) return NaN;
  const intrinsic = Math.max(0, isCall ? F - K : K - F) * Math.exp(-r * T);
  if (price <= intrinsic + eps) return NaN;
  let lo = 0.001, hi = 3;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const v = black76Price(F, K, T, mid, r, isCall);
    if (v > price) hi = mid; else lo = mid;
  }
  const iv = (lo + hi) / 2;
  return Number.isFinite(iv) && iv > 0.001 && iv < 2.5 ? iv : NaN;
}

function black76Delta(F, K, T, sigma, r, isCall) {
  const sq = Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / (sigma * sq);
  const df = Math.exp(-r * T);
  return isCall ? df * normCdf(d1) : df * (normCdf(d1) - 1);
}

function interpolate(points, target, key = 'x', value = 'y') {
  if (!points || points.length === 0) return NaN;
  const sorted = points.slice().sort((a, b) => a[key] - b[key]);
  if (sorted.length === 1) return sorted[0][value];
  if (target <= sorted[0][key]) {
    const a = sorted[0], b = sorted[1];
    const w = (target - a[key]) / (b[key] - a[key] || 1);
    return a[value] + w * (b[value] - a[value]);
  }
  if (target >= sorted[sorted.length - 1][key]) {
    const a = sorted[sorted.length - 2], b = sorted[sorted.length - 1];
    const w = (target - a[key]) / (b[key] - a[key] || 1);
    return a[value] + w * (b[value] - a[value]);
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (target >= a[key] && target <= b[key]) {
      const w = (target - a[key]) / (b[key] - a[key] || 1);
      return a[value] + w * (b[value] - a[value]);
    }
  }
  return NaN;
}

function realizedVol(closes, window = 22) {
  if (!closes || closes.length <= window) return NaN;
  const slice = closes.slice(-(window + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) rets.push(Math.log(slice[i] / slice[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (rets.length - 1);
  return Math.sqrt(variance * 252) * 100;
}

function percentileOf(value, series, key = 'iv') {
  const arr = series.map(v => v && v[key]).filter(v => Number.isFinite(v));
  if (!arr.length || !Number.isFinite(value)) return null;
  const below = arr.filter(v => v <= value).length;
  return below / arr.length * 100;
}

// 期权权利金量级：股指/商品以「点」报价（有效权利金门槛 2 点），
// ETF 期权以「元」报价（门槛 0.002 元）。所有最小权利金/平价容差都按此缩放，
// 否则 ETF 期权会因 0.0017 < 2 被整体过滤，导致平值隐波为空。
function premiumScale(product) {
  return product && product.type === 'etf' ? 0.001 : 1;
}

// 标的行情代码：股指/ETF 用 index（sh000852 / sh510050），商品用主力连续期货 nf_M0
function underlyingSymbol(product) {
  return product.type === 'commodity' ? futSymbol(product.future + '0') : product.index;
}

// ---------- 新浪数据获取 ----------
async function getMonthCodes(productCode) {
  const p = PRODUCTS[productCode];

  // 商品期权：品种页面里渲染出的月份合约（如 m2701 / sr2701）
  if (p.type === 'commodity') {
    const html = await fetchText(`https://stock.finance.sina.com.cn/futures/view/optionsDP.php/${p.product}/${p.exchange}`, 'gb18030');
    const re = new RegExp(`data-value="(${p.future}\\d{3,4})"`, 'gi');
    const codes = [...new Set((html.match(re) || []).map(s => s.match(/data-value="([^"]+)"/)[1]))];
    return codes.sort();
  }

  // 股票期权（ETF）：当月、下月、当季、下季
  if (p.type === 'etf') {
    const now = new Date();
    const y = now.getUTCFullYear(), m = now.getUTCMonth(); // 0-based
    const fmt = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
    const out = [fmt(y, m + 1)];
    let nm = m + 1, ny = y;
    if (nm > 11) { nm = 0; ny = y + 1; }
    out.push(fmt(ny, nm + 1));
    // 随后两个季月（3/6/9/12 月）
    const quarters = [2, 5, 8, 11];
    let qy = y, added = 0;
    for (let step = 0; step < 14 && added < 2; step++) {
      const cur = new Date(Date.UTC(qy, m + step, 1));
      const cy = cur.getUTCFullYear(), cm = cur.getUTCMonth();
      if (quarters.includes(cm) && fmt(cy, cm + 1) !== out[0]) {
        out.push(fmt(cy, cm + 1));
        added++;
      }
    }
    return [...new Set(out)].slice(0, 4);
  }

  const url = `https://stock.finance.sina.com.cn/futures/view/optionsCffexDP.php/${productCode}/cffex`;
  const html = await fetchText(url, 'gb18030');
  const codes = [...new Set((html.match(new RegExp(`data-value="(${productCode}\\d{4})"`, 'g')) || [])
    .map(s => s.match(/data-value="([^"]+)"/)[1]))];
  if (codes.length) return codes;
  // 兜底：按中金所规则生成当月、下两月及随后三个季月
  const now = new Date();
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const out = [];
  for (let i = 0; i < 2; i++) out.push(productCode + String(y).slice(2) + String(m + i + 1).padStart(2, '0'));
  for (let i = 0; i < 3; i++) {
    const qm = [3, 6, 9, 12].find(q => q > m + i) - 1;
    const yy = qm < m ? y + 1 : y;
    out.push(productCode + String(yy).slice(2) + String(qm + 1).padStart(2, '0'));
  }
  return [...new Set(out)].slice(0, 6);
}

// ETF 分类名不是固定的：标的除息/除权当天，新浪会把 cate 改成 XD50ETF / XR… / DR…
// 传原来的「50ETF」就会拿到空 cateId，整页 ETF 期权失效。这里先拉一次分类列表做对齐。
const etfCateCache = new Map();
async function resolveEtfCate(product) {
  const key = product.exchange + ':' + product.cate;
  const cached = etfCateCache.get(key);
  if (cached && Date.now() - cached.at < 3600 * 1000) return cached.cate;
  const norm = s => String(s || '').replace(/^(XD|XR|DR)/i, '');
  try {
    const json = await fetchJsonp(`https://stock.finance.sina.com.cn/futures/api/openapi.php/StockOptionService.getStockName?exchange=${encodeURIComponent(product.exchange)}`);
    const list = (json && json.result && json.result.data && json.result.data.cateList) || [];
    const hit = list.find(c => norm(c) === product.cate);
    if (hit) {
      etfCateCache.set(key, { at: Date.now(), cate: hit });
      return hit;
    }
  } catch (e) { /* 取不到就回退用配置里的 cate */ }
  return product.cate;
}

// 股票期权（ETF）期权链：先取 cateId，再用 OP_UP_/OP_DOWN_ 拿合约，最后 CON_OP_ 取行情
// 返回结构与 OptionService.getOptionData 保持一致（up/down/info），可复用下游解析
async function getEtfOptionChain(productCode, monthCode) {
  const p = PRODUCTS[productCode];
  const enc = encodeURIComponent;
  const cate = await resolveEtfCate(p);
  const rem = await fetchJsonp(`https://stock.finance.sina.com.cn/futures/api/openapi.php/StockOptionService.getRemainderDay?exchange=${enc(p.exchange)}&cate=${enc(cate)}&date=${monthCode}`);
  const d = rem && rem.result && rem.result.data;
  if (!d || !d.cateId) return { up: [], down: [], info: {} };
  const cateId = d.cateId;                       // 如 510050C2612 / 510500C2612A07500（除权调整合约）
  // 合约列表 id 用「标的代码 + YYMM」，不能用 cateId 去字母，否则 510500C2612A07500
  // 会被拼成 510500261207500 导致拿不到合约列表
  const idNum = String(d.stockId) + monthCode.slice(2, 4) + monthCode.slice(5, 7);
  const listText = await fetchText(`https://hq.sinajs.cn/list=OP_UP_${idNum},OP_DOWN_${idNum}`, 'gb18030');
  const pick = name => {
    const m = listText.match(new RegExp(`hq_str_${name}="([^"]*)"`));
    return m ? m[1].split(',').filter(Boolean) : [];
  };
  const upCodes = pick(`OP_UP_${idNum}`);
  const downCodes = pick(`OP_DOWN_${idNum}`);
  const all = [...upCodes, ...downCodes];
  if (!all.length) return { up: [], down: [], info: {} };
  const quotes = await getQuotes(all);
  // CON_OP_ 字段：[0]买量 [1]买价 [2]最新 [3]卖价 [4]卖量 [5]持仓 [6]涨跌% [7]行权价 [41]成交量
  // 转成 [买量,买价,最新,卖价,卖量,持仓,涨跌%,行权价,合约代码,成交量] 供 parseChainSide 复用
  const toRow = code => {
    const a = quotes[code];
    if (!a) return null;
    return [num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5]), num(a[6]), num(a[7]), code, num(a[41])];
  };
  return {
    up: upCodes.map(toRow).filter(Boolean),
    down: downCodes.map(toRow).filter(Boolean),
    info: { days: Number(d.remainderDays), expire_date: d.expireDay },
  };
}

async function getOptionChain(productCode, monthCode) {
  const p = PRODUCTS[productCode];
  if (p.type === 'etf') return getEtfOptionChain(productCode, monthCode);
  const url = `https://stock.finance.sina.com.cn/futures/api/openapi.php/OptionService.getOptionData?type=futures&product=${p.product}&exchange=${p.exchange}&pinzhong=${monthCode}&callback=cb`;
  const json = await fetchJsonp(url);
  if (json.result && json.result.status && json.result.status.code !== 0) {
    throw new Error(json.result.status.msg || '期权链接口异常');
  }
  return json.result.data;
}

async function getQuotes(symbols) {
  if (!symbols.length) return {};
  const out = {};
  for (let i = 0; i < symbols.length; i += 70) {
    const batch = symbols.slice(i, i + 70);
    const text = await fetchText(`https://hq.sinajs.cn/list=${batch.join(',')}`, 'gb18030');
    Object.assign(out, parseQuotes(text));
  }
  return out;
}

async function getIndexHistory(symbol, datalen = 300) {
  const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=${datalen}`;
  const rows = await fetchJson(url);
  return rows.map(r => ({
    date: r.day,
    open: num(r.open),
    high: num(r.high),
    low: num(r.low),
    close: num(r.close),
    volume: num(r.volume),
  })).filter(r => Number.isFinite(r.close));
}

async function getOptionDayline(symbol) {
  const url = `https://stock.finance.sina.com.cn/futures/api/json.php/FutureOptionAllService.getOptionDayline?symbol=${symbol}`;
  try {
    const rows = await fetchJson(url);
    const map = new Map();
    for (const r of rows) {
      const c = num(r.c);
      if (Number.isFinite(c)) map.set(r.d, c);
    }
    return map;
  } catch (e) {
    return new Map();
  }
}

// ---------- 指标计算 ----------
function parseChainSide(rows, isCall, monthCode, S = 1) {
  const out = [];
  for (const r of rows || []) {
    const symbol = String(r[8] || r[7] || '');
    let strike = num(r[7]);
    if (!Number.isFinite(strike)) {
      const m = symbol.match(/(\d{3,6})$/);
      if (m) strike = Number(m[1]);
    }
    const bid = num(r[1]), ask = num(r[3]), last = num(r[2]);
    const pct = num(r[6]);
    const oi = num(r[5]);
    if (!Number.isFinite(strike)) continue;
    let mid = Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0 ? (bid + ask) / 2 : last;
    let prev = null;
    if (Number.isFinite(mid) && Number.isFinite(pct) && Math.abs(pct) <= 50) prev = mid / (1 + pct / 100);
    if (prev !== null && prev < 2 * S) prev = null;
    out.push({
      symbol,
      strike,
      isCall,
      bid, ask, last, mid, oi,
      pct,
      prev,
      volume: num(r[9]),
    });
  }
  return out;
}

function buildCurve(calls, puts, F, T, Fprev, Tprev, S = 1) {
  const callMap = new Map(calls.map(o => [o.strike, o]));
  const putMap = new Map(puts.map(o => [o.strike, o]));
  const strikes = [...new Set([...callMap.keys(), ...putMap.keys()])].sort((a, b) => a - b);
  const cleanIv = v => Number.isFinite(v) && v > 0.05 && v < 1.2 ? v : NaN;
  const minPrem = 2 * S;
  const eps = 0.05 * S;
  const usable = o => o && Number.isFinite(o.mid) && o.mid >= minPrem && Number.isFinite(o.oi) && o.oi >= 10;
  const usablePrev = o => o && Number.isFinite(o.prev) && o.prev >= minPrem && Number.isFinite(o.oi) && o.oi >= 10;
  const points = [];
  for (const strike of strikes) {
    const c = callMap.get(strike), p = putMap.get(strike);
    const cIvRaw = cleanIv(usable(c) ? impliedVol(c.mid, F, strike, T, RISK_FREE, true, eps) : NaN);
    const pIvRaw = cleanIv(usable(p) ? impliedVol(p.mid, F, strike, T, RISK_FREE, false, eps) : NaN);
    const cIvPrevRaw = cleanIv(usablePrev(c) ? impliedVol(c.prev, Fprev, strike, Tprev, RISK_FREE, true, eps) : NaN);
    const pIvPrevRaw = cleanIv(usablePrev(p) ? impliedVol(p.prev, Fprev, strike, Tprev, RISK_FREE, false, eps) : NaN);
    let cIv = cIvRaw, pIv = pIvRaw, cIvPrev = cIvPrevRaw, pIvPrev = pIvPrevRaw;
    const cDeltaRaw = Number.isFinite(cIv) ? black76Delta(F, strike, T, cIv, RISK_FREE, true) : NaN;
    const pDeltaRaw = Number.isFinite(pIv) ? black76Delta(F, strike, T, pIv, RISK_FREE, false) : NaN;
    const cDeltaPrevRaw = Number.isFinite(cIvPrev) ? black76Delta(Fprev, strike, Tprev, cIvPrev, RISK_FREE, true) : NaN;
    const pDeltaPrevRaw = Number.isFinite(pIvPrev) ? black76Delta(Fprev, strike, Tprev, pIvPrev, RISK_FREE, false) : NaN;
    // 过滤深度虚值合约：其隐波对买卖价差极度敏感，容易造成曲线尖刺
    if (!(cDeltaRaw >= 0.05 && cDeltaRaw <= 0.50)) cIv = NaN;
    if (!(pDeltaRaw <= -0.05 && pDeltaRaw >= -0.50)) pIv = NaN;
    if (!(cDeltaPrevRaw >= 0.05 && cDeltaPrevRaw <= 0.50)) cIvPrev = NaN;
    if (!(pDeltaPrevRaw <= -0.05 && pDeltaPrevRaw >= -0.50)) pIvPrev = NaN;
    const valid = [cIv, pIv].filter(Number.isFinite);
    const weights = [c && c.oi > 0 ? c.oi : 1, p && p.oi > 0 ? p.oi : 1];
    let iv = NaN;
    if (valid.length === 2) iv = (cIv * weights[0] + pIv * weights[1]) / (weights[0] + weights[1]);
    else if (valid.length === 1) iv = valid[0];
    const validPrev = [cIvPrev, pIvPrev].filter(Number.isFinite);
    const ivPrev = validPrev.length ? validPrev.reduce((a, b) => a + b, 0) / validPrev.length : NaN;
    points.push({
      strike,
      iv: Number.isFinite(iv) ? iv : null,
      ivPrev: Number.isFinite(ivPrev) ? ivPrev : null,
      callIv: Number.isFinite(cIvRaw) ? cIvRaw : null,
      putIv: Number.isFinite(pIvRaw) ? pIvRaw : null,
      callIvFit: Number.isFinite(cIv) ? cIv : null,
      putIvFit: Number.isFinite(pIv) ? pIv : null,
      callPrice: c ? c.mid : null,
      putPrice: p ? p.mid : null,
      callBid: c ? c.bid : null,
      callAsk: c ? c.ask : null,
      putBid: p ? p.bid : null,
      putAsk: p ? p.ask : null,
      callOi: c ? c.oi : null,
      putOi: p ? p.oi : null,
      callPct: c ? c.pct : null,
      putPct: p ? p.pct : null,
      callVolume: c ? c.volume : null,
      putVolume: p ? p.volume : null,
      callDelta: Number.isFinite(cIvRaw) ? black76Delta(F, strike, T, cIvRaw, RISK_FREE, true) : null,
      putDelta: Number.isFinite(pIvRaw) ? black76Delta(F, strike, T, pIvRaw, RISK_FREE, false) : null,
      callIvPrev: Number.isFinite(cIvPrevRaw) ? cIvPrevRaw : null,
      putIvPrev: Number.isFinite(pIvPrevRaw) ? pIvPrevRaw : null,
      callIvPrevFit: Number.isFinite(cIvPrev) ? cIvPrev : null,
      putIvPrevFit: Number.isFinite(pIvPrev) ? pIvPrev : null,
      callDeltaPrev: Number.isFinite(cIvPrevRaw) ? black76Delta(Fprev, strike, Tprev, cIvPrevRaw, RISK_FREE, true) : null,
      putDeltaPrev: Number.isFinite(pIvPrevRaw) ? black76Delta(Fprev, strike, Tprev, pIvPrevRaw, RISK_FREE, false) : null,
    });
  }
  return points;
}

function atmFromCurve(points, F) {
  const valid = points.filter(p => Number.isFinite(p.iv));
  if (!valid.length) return null;
  return interpolate(valid.map(p => ({ x: p.strike, y: p.iv })), F);
}

// 取 25Δ 认购翼 / 认沽翼 IV：按 delta 插值定位（±0.25 处），RR25 与 BF25 共用同一套取点
function wingsFromCurve(points, prev = false) {
  const ivKey = prev ? 'callIvPrevFit' : 'callIvFit';
  const divKey = prev ? 'callDeltaPrev' : 'callDelta';
  const pivKey = prev ? 'putIvPrevFit' : 'putIvFit';
  const pdvKey = prev ? 'putDeltaPrev' : 'putDelta';
  const callPts = points.filter(p => Number.isFinite(p[ivKey]) && Number.isFinite(p[divKey]) && p[divKey] > 0.01 && p[divKey] < 0.99)
    .map(p => ({ x: p[divKey], y: p[ivKey], strike: p.strike }));
  const putPts = points.filter(p => Number.isFinite(p[pivKey]) && Number.isFinite(p[pdvKey]) && p[pdvKey] < -0.01 && p[pdvKey] > -0.99)
    .map(p => ({ x: p[pdvKey], y: p[pivKey], strike: p.strike }));
  return { call25: interpolate(callPts, 0.25), put25: interpolate(putPts, -0.25) };
}

// RR25（偏度）= IV(25Δ Call) − IV(25Δ Put)
function skewFromCurve(points, T, prev = false) {
  const { call25, put25 } = wingsFromCurve(points, prev);
  return Number.isFinite(call25) && Number.isFinite(put25) ? call25 - put25 : null;
}

// BF25（蝶式）= (IV(25Δ Call) + IV(25Δ Put)) / 2 − ATM IV
// 正值：两翼平均高于平值（微笑更弯）；负值：两翼低于平值
function butterflyFromWings(wings, atmIv) {
  const { call25, put25 } = wings || {};
  if (!Number.isFinite(call25) || !Number.isFinite(put25) || !Number.isFinite(atmIv)) return null;
  return (call25 + put25) / 2 - atmIv;
}

// 约定「偏度」口径：取最靠近合成期货的行权价，用其 call 隐波减 put 隐波。
// 与 25delta skew（call25 IV - put25 IV）不同，两者不要混用。
function atmCallPutSkew(points, F, prev = false) {
  const ck = prev ? 'callIvPrev' : 'callIv';
  const pk = prev ? 'putIvPrev' : 'putIv';
  const valid = points.filter(p => Number.isFinite(p[ck]) && Number.isFinite(p[pk]));
  if (!valid.length || !(F > 0)) return null;
  const near = valid.slice().sort((a, b) => Math.abs(a.strike - F) - Math.abs(b.strike - F))[0];
  return { strike: near.strike, value: near[ck] - near[pk] };
}

// 依据约定口径：用同期限 call/put 中间价通过平价公式反推合成期货
function syntheticForwardFromPairs(pairs, refF, T, S = 1) {
  if (!pairs || !pairs.length) return refF;
  const dfInv = Math.exp(RISK_FREE * T);
  const minPrem = 0.2 * S;
  const candidates = pairs
    .filter(p => Number.isFinite(p.cPrice) && Number.isFinite(p.pPrice) && p.cPrice >= minPrem && p.pPrice >= minPrem)
    .map(p => ({
      f: p.k + (p.cPrice - p.pPrice) * dfInv,
      k: p.k,
      w: 1 / (1 + Math.abs(p.k - refF) / (refF * 0.035)),
    }))
    .sort((a, b) => Math.abs(a.k - refF) - Math.abs(b.k - refF))
    .slice(0, 9)
    .filter(p => Number.isFinite(p.f) && p.f > 0 && Math.abs(p.f - refF) < refF * 0.1);
  if (!candidates.length) return refF;
  const totalW = candidates.reduce((s, p) => s + p.w, 0);
  return candidates.reduce((s, p) => s + p.f * p.w, 0) / totalW;
}

function syntheticForward(calls, puts, refF, T, usePrev = false, S = 1) {
  const callMap = new Map(calls.map(o => [o.strike, o]));
  const putMap = new Map(puts.map(o => [o.strike, o]));
  const pairs = [];
  for (const k of callMap.keys()) {
    const c = callMap.get(k), p = putMap.get(k);
    if (!c || !p) continue;
    if (Number.isFinite(c.oi) && c.oi < 10) continue;
    if (Number.isFinite(p.oi) && p.oi < 10) continue;
    pairs.push({ k, cPrice: usePrev ? c.prev : c.mid, pPrice: usePrev ? p.prev : p.mid });
  }
  return syntheticForwardFromPairs(pairs, refF, T, S);
}

function expectedMoveFromCurve(points, F) {
  const valid = points.filter(p => Number.isFinite(p.callPrice) && Number.isFinite(p.putPrice));
  if (!valid.length) return null;
  valid.sort((a, b) => Math.abs(a.strike - F) - Math.abs(b.strike - F));
  return valid[0].callPrice + valid[0].putPrice;
}

async function buildHistory(month, indexRows, chainRows, S = 1) {
  const expiryMs = expiryToMs(month.expiry);
  const minPrem = 2 * S;
  const eps = 0.05 * S;
  const F0 = month.futuresPrice || month.spotPrice;
  const usedStrikes = chainRows
    .map(r => Number.isFinite(r) ? r : r.strike)
    .filter(Number.isFinite)
    .sort((a, b) => Math.abs(a - F0) - Math.abs(b - F0))
    .slice(0, 13)
    .sort((a, b) => a - b);

  const calls = new Map(), puts = new Map();
  const tasks = [];
  for (const k of usedStrikes) {
    const cSym = `${month.code}C${k}`;
    const pSym = `${month.code}P${k}`;
    tasks.push(getOptionDayline(cSym).then(m => calls.set(k, m)));
    tasks.push(getOptionDayline(pSym).then(m => puts.set(k, m)));
  }
  await Promise.all(tasks);

  const closes = indexRows.map(r => ({ date: r.date, close: r.close }));
  const series = [];
  for (let i = 60; i < closes.length; i++) {
    const row = closes[i];
    const tMs = expiryToMs(row.date);
    const T = (expiryMs - tMs) / (365 * 24 * 3600 * 1000);
    if (T <= 1 / 365) continue;
    const pairs = usedStrikes.map(k => ({
      k,
      cPrice: calls.get(k) && calls.get(k).get(row.date),
      pPrice: puts.get(k) && puts.get(k).get(row.date),
    }));
    const Fhat = syntheticForwardFromPairs(pairs, row.close, T, S);
    const pts = [];
    const callDeltas = [], putDeltas = [];
    let em = NaN;
    let emDistance = Infinity;
    for (const pair of pairs) {
      const k = pair.k;
      const cPrice = pair.cPrice, pPrice = pair.pPrice;
      let cIv = Number.isFinite(cPrice) && cPrice >= minPrem ? impliedVol(cPrice, Fhat, k, T, RISK_FREE, true, eps) : NaN;
      let pIv = Number.isFinite(pPrice) && pPrice >= minPrem ? impliedVol(pPrice, Fhat, k, T, RISK_FREE, false, eps) : NaN;
      if (Number.isFinite(cIv)) {
        const d = black76Delta(Fhat, k, T, cIv, RISK_FREE, true);
        if (d >= 0.05 && d <= 0.50) callDeltas.push({ x: d, y: cIv });
        else cIv = NaN;
      }
      if (Number.isFinite(pIv)) {
        const d = black76Delta(Fhat, k, T, pIv, RISK_FREE, false);
        if (d <= -0.05 && d >= -0.50) putDeltas.push({ x: d, y: pIv });
        else pIv = NaN;
      }
      const ivs = [cIv, pIv].filter(v => Number.isFinite(v) && v > 0.05 && v < 1.2);
      if (ivs.length) pts.push({ x: k, y: ivs.reduce((a, b) => a + b, 0) / ivs.length });
      if (Number.isFinite(cPrice) && Number.isFinite(pPrice) && Math.abs(k - Fhat) < emDistance) {
        emDistance = Math.abs(k - Fhat);
        em = cPrice + pPrice;
      }
    }
    if (pts.length < 2) continue;
    const iv = interpolate(pts, Fhat);
    if (!Number.isFinite(iv)) continue;
    const c25 = interpolate(callDeltas, 0.25);
    const p25 = interpolate(putDeltas, -0.25);
    const skew = Number.isFinite(c25) && Number.isFinite(p25) ? c25 - p25 : null;
    // 历史 BF25 用当日重建的 ATM IV 作基准，供蝶式百分位使用
    const bf25 = Number.isFinite(c25) && Number.isFinite(p25) ? (c25 + p25) / 2 - iv : null;
    series.push({
      date: row.date,
      iv,
      spot: row.close,
      rv22: realizedVol(closes.slice(0, i + 1).map(c => c.close), 22),
      skew,
      bf25,
      em: Number.isFinite(em) ? em : null,
    });
  }
  return series;
}

// 按需重建某个月份的历史隐波（懒加载）。
// 快照阶段只预构建前三个月，远月在用户真正选中时才构建，避免每次刷新都拉上百个合约日线。
async function ensureMonthHistory(productCode, month) {
  const product = PRODUCTS[productCode];
  if (!product || !month) return [];
  // ETF 期权：新浪没有历史日线，只能读本地归档
  if (product.type === 'etf') {
    const arr = readEtfHistory(productCode, month.code);
    month.history = arr;
    return arr;
  }
  if (month.history && month.history.length) return month.history;
  const hKey = `${productCode}:${month.code}`;
  const cached = historyCache.get(hKey);
  if (cached && Date.now() - cached.at < HISTORY_TTL) {
    month.history = cached.data;
    return cached.data;
  }
  const inputs = historyInputs.get(hKey);
  // 没有输入（快照还没跑过、或该月不在本次链条里）时不做无根据的构建
  if (!inputs) return [];
  const series = await buildHistory(month, inputs.indexRows, inputs.allRows, premiumScale(product));
  historyCache.set(hKey, { at: Date.now(), data: series });
  month.history = series;
  return series;
}

// ---------- ETF 期权历史归档 ----------
// 新浪只给股指/商品期权提供 getOptionDayline，ETF 期权合约是 8 位数字代码
// （如 10012639），既不认 sh10012639，也没有对应的日线服务，历史无法回溯。
// 因此改为运行期每个交易日归档一条（同日反复刷新只覆盖不追加），
// 归档满 2 个交易日后行情图即可画出真实的隐波曲线。
function etfHistFile(productCode, monthCode) {
  const safe = String(monthCode || '').replace(/[^0-9A-Za-z_-]/g, '');
  return path.join(ETF_HIST_DIR, `${productCode}-${safe}.json`);
}

function readEtfHistory(productCode, monthCode) {
  try {
    const file = etfHistFile(productCode, monthCode);
    if (!fs.existsSync(file)) return [];
    const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(arr) ? arr.filter(r => r && r.date && Number.isFinite(r.iv)) : [];
  } catch (e) {
    return [];
  }
}

const etfHistThrottle = new Map();
function recordEtfHistory(productCode, month) {
  if (!month || !Number.isFinite(month.atmIv)) return;
  const key = `${productCode}:${month.code}`;
  if (Date.now() - (etfHistThrottle.get(key) || 0) < 5 * 60 * 1000) return;  // 5 分钟内不重复落盘
  etfHistThrottle.set(key, Date.now());
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const row = {
    date,
    iv: month.atmIv,
    skew: Number.isFinite(month.skew) ? month.skew : null,
    bf25: Number.isFinite(month.bf25) ? month.bf25 : null,
    em: Number.isFinite(month.expectedMove) ? month.expectedMove : null,
  };
  try {
    if (!fs.existsSync(ETF_HIST_DIR)) fs.mkdirSync(ETF_HIST_DIR, { recursive: true });
    const arr = readEtfHistory(productCode, month.code).filter(r => r.date !== date);
    arr.push(row);
    arr.sort((a, b) => (a.date < b.date ? -1 : 1));
    fs.writeFileSync(etfHistFile(productCode, month.code), JSON.stringify(arr));
  } catch (e) {
    // 归档失败不影响主流程
  }
}

async function getSnapshot(productCode) {
  const product = PRODUCTS[productCode];
  if (!product) throw new Error('不支持的品种: ' + productCode);

  const cached = snapshotCache.get(productCode);
  if (cached && Date.now() - cached.at < SNAPSHOT_TTL) return { ...cached.data, cached: true };

  const monthCodes = (await getMonthCodes(productCode)).slice().sort();

  // 标的生活方式：股指用指数、商品用主力连续期货、ETF 用基金行情
  const loadUnderlying = async () => {
    const symbol = underlyingSymbol(product);
    const raw = await fetchText(`https://hq.sinajs.cn/list=${symbol}`, 'gb18030');
    const arr = parseQuotes(raw)[symbol] || [];
    if (product.type === 'commodity') {
      const f = parseFuturesQuote(arr);
      return { spot: f ? f.last : null, spotPrev: f ? f.prev : null, date: f ? f.date : null, time: f ? f.time : null, arr };
    }
    // 指数 / ETF 行情：昨收在 [2]，日期 [30]、时间 [31]
    return {
      spot: num(arr[3]), spotPrev: num(arr[2]),
      date: arr[30] || null, time: arr[31] || null, arr,
    };
  };
  const loadUnderlyingHistory = () => {
    if (product.type === 'commodity') return getFuturesKLine(product.future + '0', 'daily');
    return getIndexHistory(product.index, 300);
  };

  const [underlying, chainDatas, indexRows] = await Promise.all([
    loadUnderlying(),
    Promise.all(monthCodes.map(code => getOptionChain(productCode, code))),
    loadUnderlyingHistory(),
  ]);
  const spot = underlying.spot;
  const spotPrev = underlying.spotPrev;

  // 期货合约代码：商品期权的月份合约本身即期货代码（如 m2701→nf_M2701），ETF 无期货
  const futureCodes = product.type === 'etf' ? []
    : monthCodes.map(c => futSymbol(product.type === 'commodity' ? c : product.future + shortMonth(c)));
  const futureQuotes = futureCodes.length
    ? parseQuotes(await fetchText(`https://hq.sinajs.cn/list=${futureCodes.join(',')}`, 'gb18030'))
    : {};

  // 期权实时行情（补充成交量）；ETF 合约代码已是 CON_OP_ 形式，不需要再套 P_OP_
  const allOptionSymbols = product.type === 'etf' ? []
    : chainDatas.flatMap(d => [...d.up, ...d.down].map(r => String(r[8] || '')).filter(Boolean));
  const optionQuotes = allOptionSymbols.length
    ? await getQuotes(allOptionSymbols.map(s => 'P_OP_' + s))
    : {};

  const months = [];
  for (let i = 0; i < monthCodes.length; i++) {
    const code = monthCodes[i];
    const raw = chainDatas[i];
    const info = raw.info || {};
    let expiry;
    if (product.type === 'etf') {
      expiry = info.expire_date;
    } else if (product.type === 'commodity') {
      expiry = info.expire_date || commodityExpiry(code, product.exchange);
    } else {
      expiry = info.expire_date || thirdFriday(new Date().getFullYear(), Number(shortMonth(code).slice(2)) - 1);
    }
    if (!expiry) continue;
    const days = Number.isFinite(Number(info.days)) ? Number(info.days) : Math.max(0, Math.ceil((expiryToMs(expiry) - Date.now()) / 86400000));
    const fqKey = product.type === 'etf' ? null
      : futSymbol(product.type === 'commodity' ? code : product.future + shortMonth(code));
    const fq = fqKey ? parseFuturesQuote(futureQuotes[fqKey]) : null;
    const hasFutures = !!(fq && fq.last > 0);
    const futuresPrice = hasFutures ? fq.last : spot;
    const futuresPrev = hasFutures && fq.prev > 0 ? fq.prev : spotPrev;
    const futuresOi = hasFutures ? fq.oi : null;
    const fChange = hasFutures && Number.isFinite(futuresPrice) && Number.isFinite(futuresPrev) && futuresPrev > 0
      ? (futuresPrice / futuresPrev - 1) * 100 : null;

    const S = premiumScale(product);
    const calls = parseChainSide(raw.up, true, code, S);
    const puts = parseChainSide(raw.down, false, code, S);
    for (const o of [...calls, ...puts]) {
      const hq = optionQuotes['P_OP_' + o.symbol];
      if (hq) {
        o.volume = num(hq[42]) ?? num(hq[21]);
        // 新浪期权行情字段[8]是昨日收盘价，优先于用涨幅反推的 prev。
        // 反推法在深虚值/低流动性合约上误差极大（例如 2702 曾反推成 3.01），
        // 导致昨日隐波/偏度失真、日差方向与约定相反。
        const realPrev = num(hq[8]);
        if (Number.isFinite(realPrev) && realPrev >= 2 * S) o.prev = realPrev;
      }
    }
    const T = (expiryToMs(expiry) - Date.now()) / (365 * 24 * 3600 * 1000);
    const Tprev = (expiryToMs(expiry) - (Date.now() - 86400000)) / (365 * 24 * 3600 * 1000);
    // 约定口径：不直接用期货价反解 IV，而是用 call/put 中间价通过平价公式反推合成期货
    const synthetic = syntheticForward(calls, puts, futuresPrice, Math.max(T, 1 / 365 / 24), false, S);
    const syntheticPrev = syntheticForward(calls, puts, futuresPrev, Math.max(Tprev, 2 / 365), true, S);
    const curve = buildCurve(calls, puts, synthetic, Math.max(T, 1 / 365 / 24), syntheticPrev, Math.max(Tprev, 2 / 365), S);
    const atmIv = atmFromCurve(curve, synthetic);
    const atmIvPrev = atmFromCurve(curve.map(p => ({ ...p, iv: p.ivPrev })), syntheticPrev);
    const skew = skewFromCurve(curve, T);
    const skewPrev = skewFromCurve(curve, Tprev, true);
    // BF25 与 RR25 共用同一套 25Δ 翼部取点，只差一个 ATM 基准
    const bf25 = butterflyFromWings(wingsFromCurve(curve, false), atmIv);
    const bf25Prev = butterflyFromWings(wingsFromCurve(curve, true), atmIvPrev);
    // 约定口径的偏度（平值 call IV - put IV），供对照，不改变主 skew 字段
    const atmSkew = atmCallPutSkew(curve, synthetic, false);
    const atmSkewPrev = atmCallPutSkew(curve, syntheticPrev, true);
    const em = expectedMoveFromCurve(curve, synthetic);

    months.push({
      code,
      label: shortMonth(code),
      expiry,
      days,
      spotPrice: spot,
      futuresPrice,
      futuresPrev,
      futuresChangePct: fChange,
      futuresOi,
      hasFutures,
      synthetic,
      atmIv: Number.isFinite(atmIv) ? atmIv : null,
      atmIvPrev: Number.isFinite(atmIvPrev) ? atmIvPrev : null,
      skew: Number.isFinite(skew) ? skew : null,
      skewPrev: Number.isFinite(skewPrev) ? skewPrev : null,
      // BF25 蝶式：(25Δ call IV + 25Δ put IV)/2 − ATM IV，单位同隐波（百分点）
      bf25: Number.isFinite(bf25) ? bf25 : null,
      bf25Prev: Number.isFinite(bf25Prev) ? bf25Prev : null,
      // 约定口径的平值偏度（call IV - put IV），用于页面对照说明
      atmSkew: atmSkew ? { strike: atmSkew.strike, value: Number.isFinite(atmSkew.value) ? atmSkew.value : null } : null,
      atmSkewPrev: atmSkewPrev ? { strike: atmSkewPrev.strike, value: Number.isFinite(atmSkewPrev.value) ? atmSkewPrev.value : null } : null,
      expectedMove: em,
      curve,
    });
  }

  // 历史隐波：前三个月份在快照阶段预构建，其余月份按需懒加载（见 ensureMonthHistory）
  // ETF 期权合约是数字代码（如 10012639），无法按「月份+行权价」拼符号，暂不重建历史
  const parseStrike = r => {
    let k = num(r[7]);
    if (!Number.isFinite(k)) {
      const m = String(r[7] || r[8] || '').match(/(\d{3,6})$/);
      if (m) k = Number(m[1]);
    }
    return k;
  };
  // 先把每个月的当前行权价集合缓存起来，懒加载时直接复用，不必重新拉链
  months.forEach((month, i) => {
    if (product.type === 'etf') return;
    const rows = chainDatas[i] || {};
    const allRows = [...(rows.up || []), ...(rows.down || [])].map(parseStrike).filter(Number.isFinite);
    historyInputs.set(`${productCode}:${month.code}`, { indexRows, allRows });
  });
  for (const month of (product.type === 'etf' ? [] : months.slice(0, 3))) {
    const hKey = `${productCode}:${month.code}`;
    let series;
    if (historyCache.has(hKey) && Date.now() - historyCache.get(hKey).at < HISTORY_TTL) {
      series = historyCache.get(hKey).data;
    } else {
      const inputs = historyInputs.get(hKey);
      series = await buildHistory(month, indexRows, inputs ? inputs.allRows : [], premiumScale(product));
      historyCache.set(hKey, { at: Date.now(), data: series });
    }
    month.history = series;
  }
  if (product.type === 'etf') {
    // ETF 期权无公开历史日线：归档今天这一条，并读回已有归档
    for (const month of months) {
      recordEtfHistory(productCode, month);
      month.history = readEtfHistory(productCode, month.code);
    }
  } else {
    for (const month of months.slice(3)) month.history = [];
  }

  // 约定口径：实波基于品种主力连续合约的 22 日滚动收益率，而非指数现货
  // ETF 期权没有对应期货，直接用基金行情算
  let mainRows = [];
  if (product.type !== 'etf') {
    try { mainRows = await getFuturesKLine(product.future + '0', 'daily'); } catch (e) { mainRows = []; }
  }
  const rvCloses = mainRows.length ? mainRows : indexRows;
  const rvSeries = rvCloses.map((_, i) => ({
    date: rvCloses[i].date,
    rv22: realizedVol(rvCloses.slice(0, i + 1).map(c => c.close), 22),
  })).filter(r => Number.isFinite(r.rv22));
  const rv22 = rvSeries.length ? rvSeries[rvSeries.length - 1].rv22 : null;
  const futuresMonths = months.filter(m => m.hasFutures).map(m => m.label);

  const front = months[0];
  const ivHistory = front && front.history && front.history.length ? front.history : [];
  // 样本不足时不给百分位（ETF 靠归档攒数据，前几天只有个位数样本）
  const pctReady = ivHistory.length >= MIN_PCT_SAMPLES;
  const percentile = pctReady && front && Number.isFinite(front.atmIv) ? percentileOf(front.atmIv, ivHistory) : null;
  const skewPercentile = pctReady && front && Number.isFinite(front.skew) ? percentileOf(front.skew, ivHistory, 'skew') : null;
  const bfPercentile = pctReady && front && Number.isFinite(front.bf25) ? percentileOf(front.bf25, ivHistory, 'bf25') : null;

  const data = {
    product: productCode,
    productLabel: product.label,
    productType: product.type,
    productGroup: product.group,
    exchangeName: product.exName,
    underlying: {
      name: product.name,
      symbol: underlyingSymbol(product),
      price: spot,
      prevClose: spotPrev,
      changePct: Number.isFinite(spot) && Number.isFinite(spotPrev) && spotPrev > 0 ? (spot / spotPrev - 1) * 100 : null,
      date: underlying.date || null,
      time: underlying.time || null,
    },
    rv22,
    rvSeries,
    percentile,
    skewPercentile,
    bfPercentile,
    months,
    futuresMonths,
    updatedAt: new Date().toISOString(),
    meta: { riskFree: RISK_FREE, dataSource: '新浪财经', historyDays: ivHistory.length, rvSource: mainRows.length ? product.future + '0 主力连续' : underlyingSymbol(product) },
  };
  snapshotCache.set(productCode, { at: Date.now(), data });
  return { ...data, cached: false };
}

// ---------- 行情图表（价格 + 波动率叠加） ----------
const quoteCache = new Map();

async function getFuturesKLine(symbol, period) {
  const key = `${symbol}:${period}`;
  const cached = quoteCache.get(key);
  if (cached && Date.now() - cached.at < SNAPSHOT_TTL) return cached.data;
  const base = 'https://stock2.finance.sina.com.cn/futures/api/json.php/InnerFuturesNewService.';
  const url = period === 'daily'
    ? `${base}getDailyKLine?symbol=${symbol}`
    : `${base}getFewMinLine?symbol=${symbol}&type=${period}`;
  const rows = await fetchJson(url);
  const data = (rows || []).map(r => ({
    date: r.d,
    open: num(r.o),
    high: num(r.h),
    low: num(r.l),
    close: num(r.c),
    volume: num(r.v),
    oi: num(r.p),
    settlement: num(r.s),
  })).filter(r => Number.isFinite(r.close));
  quoteCache.set(key, { at: Date.now(), data });
  return data;
}

// 期货实时行情：用于把「当天」补进日线（新浪日K只返回已收盘交易日）
async function getFuturesRealtime(symbol) {
  try {
    const text = await fetchText(`https://hq.sinajs.cn/list=${futSymbol(symbol)}`, 'gb18030');
    const m = text.match(/="([^"]*)"/);
    if (!m || !m[1]) return null;
    const f = parseFuturesQuote(m[1].split(','));
    if (!f || !(f.last > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return null;
    return {
      date: f.date,
      open: f.open,
      high: f.high,
      low: f.low,
      close: f.last,
      volume: f.volume,
      oi: f.oi,
      prevClose: f.prev,
    };
  } catch (e) {
    return null;
  }
}

// 股票/ETF 的 K 线（ETF 期权没有对应期货，行情图用标的价格）
async function getStockKLine(symbol, period) {
  const key = `${symbol}:${period}:stock`;
  const cached = quoteCache.get(key);
  if (cached && Date.now() - cached.at < SNAPSHOT_TTL) return cached.data;
  const scale = period === 'daily' ? 240 : 5;
  const datalen = period === 'daily' ? 300 : (period === '5m' ? 60 : 260);
  const url = `https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=${symbol}&scale=${scale}&ma=5&datalen=${datalen}`;
  const rows = await fetchJson(url);
  const data = (rows || []).map(r => ({
    date: String(r.day || ''),
    open: num(r.open),
    high: num(r.high),
    low: num(r.low),
    close: num(r.close),
    volume: num(r.volume),
    oi: null,
  })).filter(r => Number.isFinite(r.close));
  quoteCache.set(key, { at: Date.now(), data });
  return data;
}

// 股票/ETF 实时行情（补当日日线用）：[1]今开 [2]昨收 [3]现价 [4]最高 [5]最低 [30]日期
async function getStockRealtime(symbol) {
  try {
    const raw = await fetchText(`https://hq.sinajs.cn/list=${symbol}`, 'gb18030');
    const arr = parseQuotes(raw)[symbol] || [];
    const last = num(arr[3]);
    const date = String(arr[30] || '').trim();
    if (!(last > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return { date, open: num(arr[1]), high: num(arr[4]), low: num(arr[5]), close: last, prevClose: num(arr[2]), volume: null, oi: null };
  } catch (e) {
    return null;
  }
}

async function getQuoteData(productCode, monthLabel, period) {
  const snap = await getSnapshot(productCode);
  const product = PRODUCTS[productCode];
  const month = snap.months.find(m => m.label === monthLabel) || snap.months[0];
  if (!month) throw new Error('未找到合约月份');
  // 远月历史不在快照里预构建，选中时才按需补，避免每次刷新都拉上百个合约日线
  await ensureMonthHistory(productCode, month);
  const isEtf = product.type === 'etf';
  let klines = isEtf
    ? await getStockKLine(product.index, period)
    : await getFuturesKLine(product.future + month.label, period);
  const intraday = period !== 'daily';
  let todayStr = '';
  if (intraday) {
    // 分时只取最后一个交易日，5日取最后五个交易日
    const days = [...new Set(klines.map(k => k.date.slice(0, 10)))];
    const keep = period === '5m' ? (days.slice(-1)) : days.slice(-5);
    klines = klines.filter(k => keep.includes(k.date.slice(0, 10)));
  } else {
    // 日线补当天：新浪日K不含未收盘的当日，用实时行情补一根/更新最后一根
    const rt = isEtf
      ? await getStockRealtime(product.index)
      : await getFuturesRealtime(product.future + month.label);
    if (rt) {
      todayStr = rt.date;
      const lastBar = klines.length ? klines[klines.length - 1] : null;
      const lastDate = lastBar ? lastBar.date.slice(0, 10) : '';
      if (lastDate < rt.date) {
        klines.push({
          date: rt.date, open: rt.open, high: rt.high, low: rt.low, close: rt.close,
          volume: rt.volume, oi: rt.oi, settlement: null, realtime: true,
        });
      } else if (lastDate === rt.date && lastBar) {
        // 日线已含今天但盘中会持续变化，用实时值刷新
        lastBar.close = rt.close;
        if (Number.isFinite(rt.high)) lastBar.high = Math.max(lastBar.high || 0, rt.high);
        if (Number.isFinite(rt.low)) lastBar.low = Math.min(lastBar.low || Infinity, rt.low);
        lastBar.volume = rt.volume;
        lastBar.oi = rt.oi;
        lastBar.realtime = true;
      }
    }
  }
  const history = month.history || [];
  const rvMap = new Map(snap.rvSeries.map(r => [r.date, r.rv22]));
  const ivMap = new Map(history.map(h => [h.date, h]));
  const overlays = {
    atmIv: [], rv22: [], skew: [], bf25: [], em: [], oi: [],
  };
  // 隐波类指标需要逐日序列：分时图天生没有，ETF 期权要等归档攒够 2 天。
  // 这两种情况退化成「当前值参考线」（前端画虚线），rv22 仍走真实逐日序列。
  const flatIv = intraday || history.length < 2;
  for (const k of klines) {
    const d = k.date.slice(0, 10);
    const h = ivMap.get(d);
    // 当天尚未生成期权日线，叠加指标用当前实时值，避免最后一段断开
    const isToday = !!todayStr && d === todayStr && !h;
    overlays.atmIv.push(flatIv ? (month.atmIv === null ? null : +(month.atmIv * 100).toFixed(2))
      : (h && Number.isFinite(h.iv) ? +(h.iv * 100).toFixed(2)
        : (isToday && month.atmIv != null ? +(month.atmIv * 100).toFixed(2) : null)));
    overlays.rv22.push(intraday ? (Number.isFinite(snap.rv22) ? +snap.rv22.toFixed(2) : null)
      : (rvMap.has(d) ? +rvMap.get(d).toFixed(2)
        : (isToday && Number.isFinite(snap.rv22) ? +snap.rv22.toFixed(2) : null)));
    overlays.skew.push(flatIv ? (month.skew === null ? null : +(month.skew * 100).toFixed(2))
      : (h && Number.isFinite(h.skew) ? +(h.skew * 100).toFixed(2)
        : (isToday && month.skew != null ? +(month.skew * 100).toFixed(2) : null)));
    overlays.bf25.push(flatIv ? (month.bf25 == null ? null : +(month.bf25 * 100).toFixed(2))
      : (h && Number.isFinite(h.bf25) ? +(h.bf25 * 100).toFixed(2)
        : (isToday && month.bf25 != null ? +(month.bf25 * 100).toFixed(2) : null)));
    overlays.em.push(flatIv ? month.expectedMove
      : (h && Number.isFinite(h.em) ? h.em : (isToday ? month.expectedMove : null)));
    overlays.oi.push(k.oi);
  }
  // 百分位按「选中月份」自己的历史计算，避免表头显示主力月的分位数；
  // 样本太少（如刚挂牌的远月只有几个点）时百分位没有统计意义，直接留空
  const hist = month.history || [];
  const pct = (v, key) => {
    if (!Number.isFinite(v) || hist.length < MIN_PCT_SAMPLES) return null;
    const p = percentileOf(v, hist, key);
    return p === null ? null : +p.toFixed(1);
  };
  return {
    product: productCode,
    productLabel: snap.productLabel,
    month: month.label,
    expiry: month.expiry,
    period,
    intraday,
    // 退化为止（常数参考线）的叠加序列，前端据此画虚线，避免误读成真实历史
    flatKeys: intraday ? ['atmIv', 'rv22', 'skew', 'bf25', 'em'] : (flatIv ? ['atmIv', 'skew', 'bf25', 'em'] : []),
    klines,
    overlays,
    current: {
      futures: month.futuresPrice,
      changePct: month.futuresChangePct,
      atmIv: month.atmIv === null ? null : +(month.atmIv * 100).toFixed(2),
      rv22: Number.isFinite(snap.rv22) ? +snap.rv22.toFixed(2) : null,
      skew: month.skew === null ? null : +(month.skew * 100).toFixed(2),
      bf25: month.bf25 === null || month.bf25 === undefined ? null : +(month.bf25 * 100).toFixed(2),
      ivPercentile: pct(month.atmIv, 'iv'),
      skewPercentile: pct(month.skew, 'skew'),
      bfPercentile: pct(month.bf25, 'bf25'),
      historyDays: hist.length,
      expectedMove: month.expectedMove,
      oi: month.futuresOi,
    },
    updatedAt: snap.updatedAt,
  };
}

// ---------- 静态服务 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(PUBLIC_DIR, rel.replace(/^\/+/, ''));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found: ' + rel); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (u.pathname === '/api/snapshot') {
    const product = (u.searchParams.get('product') || 'mo').toLowerCase();
    try {
      const data = await getSnapshot(product);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  if (u.pathname === '/api/quote') {
    const product = (u.searchParams.get('product') || 'mo').toLowerCase();
    const month = u.searchParams.get('month') || '';
    const period = u.searchParams.get('period') || 'daily';
    try {
      const data = await getQuoteData(product, month, period);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  if (u.pathname === '/api/products') {
    const list = Object.entries(PRODUCTS).map(([code, p]) => ({
      code, label: p.label, short: p.short, name: p.name,
      type: p.type, group: p.group, exchange: p.exName,
      // 拼音/首字母检索用：中文名、代码、英文品种码
      keywords: [code, p.short, p.name, p.label, p.py || '', p.future || '', p.cate || ''].filter(Boolean).join(' ').toLowerCase(),
    }));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ products: list }));
    return;
  }
  if (u.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, time: new Date().toISOString() }));
    return;
  }
  serveStatic(req, res, u.pathname);
});

try {
  if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
} catch (e) {
  console.warn('无法创建数据目录，ETF 历史归档将不可用：' + e.message);
}

// 双击运行时自动打开浏览器；设 NO_OPEN=1 可关闭，服务器/容器环境建议关掉
function openBrowser(url) {
  if (process.env.NO_OPEN === '1') return;
  const { exec } = require('child_process');
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"`
      : `xdg-open "${url}"`;
  try { exec(cmd, () => {}); } catch (e) { /* 打不开就手动访问 */ }
}

let listenPort = PORT;
server.on('error', err => {
  if (err.code === 'EADDRINUSE' && listenPort < PORT + 10) {
    listenPort += 1;
    server.listen(listenPort, '127.0.0.1');
    return;
  }
  console.error('启动失败：' + err.message);
  process.exit(1);
});
server.listen(listenPort, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${listenPort}`;
  console.log('');
  console.log('  OptionLab 期权波动率分析');
  console.log(`  已启动：${url}`);
  console.log('  关闭这个窗口即可停止服务');
  console.log('');
  openBrowser(url);
});
