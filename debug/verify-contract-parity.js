'use strict';
/*
 * 契约副本 parity 断言（OpenAmika §31.2 ② 借鉴，思想层；代码一行未抄）。
 *
 * OpenAmika 的 brain/po_contract.py 在两个包里各存一份，靠 test_shipped_copies.py
 * 断言字节相等；我们这里同题：项目里有几处**注释写着"必须同步"却没有断言守着**的
 * 副本。本脚本把"重复定义必须一致"变成可执行检查，而不是靠人记得改。
 *
 * 已锁定的契约：
 *   [A] config.js LIMITS.scale  == pet.js SCALE_MIN / SCALE_MAX
 *       —— 两处注释都写了"必须一致"，之前没有任何断言（2026-12-18 补）。
 *   [B] config.js DEFAULT_CONFIG.llm 超时 == llm.js LLM_TIMEOUT
 *       —— verify-llm 已有；这里独立再验一次，防那条断言本身被改坏。
 *   [C] EMOTION_TAGS == EMOTION_TAG_CRITERIA 键集，且逐条拼进默认表情协议
 *       —— verify-rename [H] 只抽验 calm，这里全量验八个。
 *   [D] 所有从 config.js 切 EMOTION_TAGS 进 vm 沙箱的脚本，必须同时切 criteria
 *       —— 漏切会像 skinLabel 那样全红；以前靠人记，现在靠断言。
 *   [E] 名字区间不许再有第二份定义（旧的 pet.js NAME_MIN/MAX 已删）。
 *
 * 跑法：node debug/verify-contract-parity.js
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let fails = 0;
const ok = (cond, msg) => {
  if (cond) { console.log('  PASS', msg); return; }
  console.log('  FAIL', msg);
  fails++;
};
const numConst = (src, name) => {
  const m = src.match(new RegExp(`\\bconst\\s+${name}\\s*=\\s*([0-9.]+)`));
  return m ? Number(m[1]) : NaN;
};

/* config.js / config-ledger.js 在顶层 require electron；只在读取期间打桩，
 * 读完立刻还原，避免污染同进程里的其它模块（verify-llm 同款做法）。 */
const loadConfig = () => {
  const orig = Module.prototype.require;
  Module.prototype.require = function (id) {
    if (id === 'electron') {
      return { app: { getPath: () => path.join(ROOT, 'debug', '.tmp-parity') } };
    }
    return orig.apply(this, arguments);
  };
  try { return require('../src/main/config'); }
  finally { Module.prototype.require = orig; }
};

const cfgSrc = read('src/main/config.js');
const petSrc = read('src/renderer/pet.js');
const cfg = loadConfig();
const { LLM_TIMEOUT } = require('../src/main/llm');

console.log('=== [A] 缩放区间副本（config.js ↔ pet.js）===');
ok(cfg.LIMITS.scale.min === numConst(petSrc, 'SCALE_MIN'),
  `SCALE_MIN = LIMITS.scale.min (${cfg.LIMITS.scale.min})`);
ok(cfg.LIMITS.scale.max === numConst(petSrc, 'SCALE_MAX'),
  `SCALE_MAX = LIMITS.scale.max (${cfg.LIMITS.scale.max})`);
ok(!Number.isNaN(numConst(petSrc, 'SCALE_MIN')) && !Number.isNaN(numConst(petSrc, 'SCALE_MAX')),
  '两个常量都真的存在（正则没匹配到 NaN 会红）');

console.log('=== [B] LLM 超时副本（config.js ↔ llm.js）===');
const llm = cfg.DEFAULT_CONFIG.llm;
ok(llm.stallMs === LLM_TIMEOUT.stallMs && llm.totalMs === LLM_TIMEOUT.totalMs,
  `默认值一致 (${llm.stallMs}/${llm.totalMs})`);
ok(LLM_TIMEOUT.stallMin <= llm.stallMs && llm.stallMs <= LLM_TIMEOUT.stallMax &&
   LLM_TIMEOUT.totalMin <= llm.totalMs && llm.totalMs <= LLM_TIMEOUT.totalMax,
  '默认值落在各自上下限内');

console.log('=== [C] 情绪标签协议副本（标签 ↔ 判据 ↔ prompt）===');
const tags = cfg.EMOTION_TAGS;
const cri = cfg.EMOTION_TAG_CRITERIA;
ok([...tags].sort().join(',') === Object.keys(cri).sort().join(','),
  'criteria 键集 = EMOTION_TAGS');
const emoBlock = cfg.personaPartDefaults({}).emotion || '';
ok(tags.every((t) => emoBlock.includes(`${t}：${cri[t]}`)),
  '八条判据逐条进默认表情协议（不是只抽验一条）');
ok(!emoBlock.includes('undefined'), '协议里没有 undefined（缺键会拼出来）');
const emoDef = cfgSrc.slice(cfgSrc.indexOf("key: 'emotion'"));
ok(/EMOTION_TAG_CRITERIA/.test(emoDef.slice(0, 1200)),
  'emotion.def 真的引用了 criteria（防止只定义不接线）');

console.log('=== [D] vm 沙箱切片 parity ===');
const debugDir = path.join(ROOT, 'debug');
const slicers = fs.readdirSync(debugDir)
  .filter((f) => f.endsWith('.js'))
  .filter((f) => /slice(?:LineConst)?\([^)]*'EMOTION_TAGS'|sliceLine\('EMOTION_TAGS'\)/.test(
    fs.readFileSync(path.join(debugDir, f), 'utf8')));
ok(slicers.length >= 2, `找到全部切 EMOTION_TAGS 的脚本（${slicers.join('、') || '无'}）`);
for (const f of slicers) {
  const src = fs.readFileSync(path.join(debugDir, f), 'utf8');
  ok(/slice(?:Obj|ObjConst)\([^)]*'EMOTION_TAG_CRITERIA'/.test(src),
    `${f} 同时切了 EMOTION_TAG_CRITERIA（漏切 = vm ReferenceError）`);
}

console.log('=== [E] 名字区间单一真相 ===');
const rendererFiles = fs.readdirSync(path.join(ROOT, 'src', 'renderer'))
  .filter((f) => f.endsWith('.js'));
const stale = rendererFiles.filter((f) =>
  /\b(?:const|let|var)\s+NAME_(?:MIN|MAX)\b/.test(
    fs.readFileSync(path.join(ROOT, 'src', 'renderer', f), 'utf8')));
ok(stale.length === 0, `渲染层没有第二份名字区间${stale.length ? '（' + stale.join('、') + '）' : ''}`);
ok(/唯一真相就在这里/.test(cfgSrc.slice(cfgSrc.indexOf('const NAME_LIMITS') - 600, cfgSrc.indexOf('const NAME_LIMITS'))),
  'config.js 注释与真实实现一致（规矩 30）');

console.log('\n' + '='.repeat(44));
console.log(`契约 parity：${fails ? fails + ' 处漂移' : '全部一致'}`);
process.exit(fails ? 1 : 0);
