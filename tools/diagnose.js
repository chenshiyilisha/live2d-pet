'use strict';
/*
 * 一键脱敏诊断包（OpenAmika §31.2 ④ 借鉴，思想层；代码一行未抄）。
 *
 * 不启动应用、不联网、不上传。只收集排障所需的最小集合：
 *   启动检查 / 几条台账尾部 / 脱敏后的 config / 版本 / 磁盘 / GPU。
 * 明确不收：chat-history.json、memory-facts.json 等用户原文（里面可能有随手贴的 key）。
 *
 * 🔴 脱敏是硬要求，不是"尽量"：所有疑似密钥字段递归替换成 [REDACTED]，
 *    字符串里形如 sk-xxxxxxxx 的片段也一并遮掉；台账里可能装着用户对话原文的
 *    字段（如 proactive-topics.jsonl 的 text，来自 topicsFromHistory）替换成
 *    [WORDS_OMITTED]，只留时间 / 来源 / 事件结构（OpenAmika §31.6 的
 *    words_left_out 纪律）。写完 zip 会再扫一遍产物，发现疑似密钥直接判失败、
 *    不返回 zip（宁可不给包，也不能泄密）。
 *
 * 用法：
 *   node tools/diagnose.js [--out <zip>] [--user-data <dir>]
 *   node tools/diagnose.js --self-test
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { buildZip } = require('./make-models-zip');

const ROOT = path.join(__dirname, '..');
const PKG = require('../package.json');

/* 密钥字段识别（大小写不敏感，兼容 apiKey / api_key / ACCESS_TOKEN）。
 * 只按名字遮，不按值猜业务含义；漏掉新字段的风险由"产物再扫一遍"兜底。 */
const SECRET_KEY = /api[-_]?key|secret|password|token|authorization|credential|cookie/i;
/* 已知形态的裸 key：DeepSeek 等 OpenAI 兼容服务常用 sk- 前缀。
 * 这是**启发式防护**，不是"所有 key 都长这样"的事实断言。 */
const SECRET_VALUE = /\b(?:sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~-]{8,})/g;

/* 台账里会写「用户说过的话」的字段名（一手核对：topic-stream.js:94-100 的
 * topicsFromHistory 把对话原文塞进 text，最多 40 字）。按**字段名**遮，不按值猜：
 * 保留 reason / head / status / source / at 这些排障真正需要的结构信息。 */
const WORDS_KEY = /^(?:text|utterance|reply|message|content|sentence)$/i;

const stats = { redacted: 0, masked: 0, words: 0 };

function wordsOut(value) {
  if (Array.isArray(value)) return value.map(wordsOut);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (WORDS_KEY.test(k)) { out[k] = '[WORDS_OMITTED]'; stats.words++; continue; }
      out[k] = wordsOut(v);
    }
    return out;
  }
  return value;
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) { out[k] = '[REDACTED]'; stats.redacted++; continue; }
      out[k] = redact(v);
    }
    return out;
  }
  if (typeof value === 'string') {
    return value.replace(SECRET_VALUE, () => { stats.masked++; return '[REDACTED]'; });
  }
  return value;
}

function tailLines(file, n) {
  if (!fs.existsSync(file)) return [];
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    return lines.slice(-n);
  } catch { return []; }
}

function resolveUserData(explicit) {
  const candidates = [
    explicit,
    process.env.LIVE2D_PET_USER_DATA,
    process.env.APPDATA && path.join(process.env.APPDATA, 'live2d-pet'),
    path.join(os.homedir(), '.config', 'live2d-pet')
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'config.json'))) return { dir, found: true };
  }
  return { dir: candidates[0] || '(未找到)', found: false };
}

function gpuLine() {
  /* 项目口径：独显（nvidia-smi），没有就不画。查不到就写"证据不足"，不猜。 */
  const r = spawnSync('nvidia-smi',
    ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader'],
    { encoding: 'utf8', timeout: 4000, windowsHide: true });
  if (r.error || r.status !== 0) return 'nvidia-smi 不可用 / 无 N 卡（证据不足，不猜）';
  return (r.stdout || '').trim() || 'nvidia-smi 无输出（证据不足，不猜）';
}

function diskLine() {
  try {
    const s = fs.statfsSync(ROOT);
    const free = (s.bavail * s.bsize / 1048576).toFixed(0);
    const total = (s.blocks * s.bsize / 1048576).toFixed(0);
    return `项目所在盘剩余 ${free} MB / 共 ${total} MB`;
  } catch { return '磁盘信息不可用（证据不足，不猜）'; }
}

function build(staging, userDataInfo) {
  fs.mkdirSync(path.join(staging, 'logs'), { recursive: true });
  const userData = userDataInfo.dir;

  let redactedConfig;
  try {
    redactedConfig = fs.existsSync(path.join(userData, 'config.json'))
      ? redact(JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8')))
      : { _note: '未找到 config.json（证据不足，不猜）' };
  } catch {
    /* 坏配置也要能出包：原文不落盘，只遮掉裸 key 后留一行说明。 */
    redactedConfig = {
      _note: 'config.json 解析失败（坏档），原文未收录；裸 key 已遮',
      _rawMasked: fs.readFileSync(path.join(userData, 'config.json'), 'utf8')
        .replace(SECRET_VALUE, '[REDACTED]')
    };
  }
  fs.writeFileSync(path.join(staging, 'config.redacted.json'),
    JSON.stringify(redactedConfig, null, 2) + '\n');

  for (const name of ['config-changes.jsonl', 'proactive-log.jsonl', 'proactive-topics.jsonl']) {
    const src = path.join(userData, name);
    const lines = tailLines(src, 30).map((line) => {
      try { return JSON.stringify(wordsOut(redact(JSON.parse(line)))); }
      /* 坏行无法结构化，连字段名都不可信 → 只留「这行坏了」的事实，正文整行不收。 */
      catch { return JSON.stringify({ _note: 'unparsable line omitted' }); }
    });
    fs.writeFileSync(path.join(staging, 'logs', name.replace(/\.jsonl$/, '.redacted.jsonl')),
      lines.length ? lines.join('\n') + '\n' : '');
  }

  const checks = [];
  const has = (p, label) => {
    const e = fs.existsSync(p);
    checks.push(`${e ? 'OK  ' : 'MISS'} ${label}: ${p}`);
  };
  checks.push(`userData: ${userData}`);
  checks.push(`config.json: ${userDataInfo.found ? '找到' : '未找到（证据不足）'}`);
  has(path.join(ROOT, 'src', 'assets', 'models', 'hiyori', 'Hiyori.moc3'), 'hiyori moc3');
  has(path.join(ROOT, 'src', 'assets', 'live2dcubismcore.min.js'), '本地 Cubism Core');
  has(path.join(userData, 'cache', 'live2dcubismcore.min.js'), '缓存 Cubism Core');
  has(path.join(ROOT, 'dist', 'models.zip'), 'models.zip');
  const modelsDir = path.join(ROOT, 'src', 'assets', 'models');
  const present = fs.existsSync(modelsDir)
    ? fs.readdirSync(modelsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    : [];
  checks.push(`本地模型目录（存在 ≠ 可再分发）: ${present.join('、') || '无'}`);
  fs.writeFileSync(path.join(staging, 'checks.txt'), checks.join('\n') + '\n');

  fs.writeFileSync(path.join(staging, 'system.txt'), [
    `version: ${PKG.version}`,
    `node: ${process.version}`,
    `platform: ${process.platform} ${process.arch}`,
    diskLine(),
    `GPU: ${gpuLine()}`,
    `redactions: 字段 ${stats.redacted} 处 / 裸 key ${stats.masked} 处 / 对话原文 ${stats.words} 处`
  ].join('\n') + '\n');

  fs.writeFileSync(path.join(staging, 'README.txt'), [
    'Ayan 脱敏诊断包',
    '',
    '- 本包不启动应用、不联网、不自动上传；由用户决定是否交给谁。',
    '- config.redacted.json 已把疑似密钥字段替换为 [REDACTED]。',
    '- 不含 chat-history.json / memory-facts.json 等用户原文（可能含随手贴的 key）。',
    '- 台账里的对话原文已替换为 [WORDS_OMITTED]，只保留时间 / 来源 / 事件等结构信息。',
    '- 任何字段被改动都要重新跑本脚本，不要手改包内文件后外发。'
  ].join('\n') + '\n');

  fs.writeFileSync(path.join(staging, 'meta.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    version: PKG.version,
    userData: userData,
    configFound: userDataInfo.found,
    redacted: stats.redacted,
    masked: stats.masked,
    wordsOmitted: stats.words
  }, null, 2) + '\n');
}

function scanLeaks(dir) {
  const hits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      const txt = fs.readFileSync(p, 'utf8');
      if (SECRET_VALUE.test(txt)) hits.push(p);
      SECRET_VALUE.lastIndex = 0;
    }
  };
  walk(dir);
  return hits;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ayan-diag-selftest-'));
    let fail = 0;
    const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fail++; };
    try {
      const ud = path.join(tmp, 'userData');
      fs.mkdirSync(ud, { recursive: true });
      fs.writeFileSync(path.join(ud, 'config.json'), JSON.stringify({
        llm: { apiKey: 'sk-TESTSECRET1234567890', model: 'deepseek-chat',
               profiles: { home: { apiKey: 'sk-ANOTHERSECRET123456' } } },
        notes: 'key was sk-INLINESECRET123456 in a free text field'
      }));
      fs.writeFileSync(path.join(ud, 'config-changes.jsonl'),
        JSON.stringify({ note: 'pasted sk-LEDGERSECRET123456 here' }) + '\n');
      /* 对话原文样例：topic-stream.js 的 topicsFromHistory 确实把话语写进 text。 */
      const SAMPLE_WORDS = '明天下午三点带猫去看兽医 Miso';
      fs.writeFileSync(path.join(ud, 'proactive-topics.jsonl'),
        JSON.stringify({ text: SAMPLE_WORDS, source: 'history', at: 1793415678814 }) + '\n'
        + '{坏行: 不收正文\n');
      fs.writeFileSync(path.join(ud, 'proactive-log.jsonl'),
        JSON.stringify({ reason: 'cue-mood', head: 'cue-mood', status: 'delivered' }) + '\n');
      build(path.join(tmp, 'stage'), { dir: ud, found: true });
      const leaks = scanLeaks(path.join(tmp, 'stage'));
      ok(leaks.length === 0, `产物无裸 key 泄漏${leaks.length ? '（' + leaks.join('、') + '）' : ''}`);
      const cfg = JSON.parse(fs.readFileSync(path.join(tmp, 'stage', 'config.redacted.json'), 'utf8'));
      ok(cfg.llm.apiKey === '[REDACTED]', '顶层 apiKey 已替换');
      ok(cfg.llm.profiles.home.apiKey === '[REDACTED]', '嵌套 profiles apiKey 已替换');
      ok(cfg.llm.model === 'deepseek-chat', '非密钥字段保持不变');
      ok(cfg.notes.includes('[REDACTED]'), '自由文本里的裸 key 已遮');
      ok(stats.redacted >= 2 && stats.masked >= 1, '脱敏计数真的记到了');
      const topics = fs.readFileSync(path.join(tmp, 'stage', 'logs', 'proactive-topics.redacted.jsonl'), 'utf8');
      ok(!topics.includes(SAMPLE_WORDS), '台账里的对话原文没有进包');
      ok(topics.includes('[WORDS_OMITTED]'), '对话原文替换为 [WORDS_OMITTED]');
      ok(topics.includes('"source":"history"') && topics.includes('1793415678814'), '时间/来源结构保留');
      ok(topics.includes('unparsable line omitted'), '坏行只留事实、正文整行不收');
      const plog = fs.readFileSync(path.join(tmp, 'stage', 'logs', 'proactive-log.redacted.jsonl'), 'utf8');
      ok(plog.includes('"reason":"cue-mood"') && plog.includes('"status":"delivered"'), '事件枚举字段不误伤');
      ok(stats.words === 1, '对话原文脱敏计数真的记到了');
      const entries = fs.readdirSync(path.join(tmp, 'stage'), { withFileTypes: true })
        .flatMap((e) => e.isDirectory()
          ? fs.readdirSync(path.join(tmp, 'stage', e.name)).map((n) => e.name + '/' + n)
          : [e.name]);
      const zipped = buildZip(entries.map((name) => ({ full: path.join(tmp, 'stage', name), name: 'diagnose/' + name })));
      ok(zipped.buf.subarray(0, 2).toString() === 'PK', 'ZIP 签名正确');
      ok(zipped.entries.length === entries.length, `条目数 ${entries.length} 全在包内`);
      /* 负对照：检测器必须对真泄漏报警，不能是恒绿摆设。
       * 这里放的是一次性假串，不是任何真实凭据。 */
      const leakDir = path.join(tmp, 'leak');
      fs.mkdirSync(leakDir, { recursive: true });
      fs.writeFileSync(path.join(leakDir, 'bad.txt'), 'note: sk-NEGATIVECONTROL123456\n');
      ok(scanLeaks(leakDir).length === 1, '负对照：故意留一把裸 key 会被拦下');
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    console.log(fail ? `\nSELF-TEST 失败：${fail}` : '\nSELF-TEST 全过');
    process.exit(fail ? 1 : 0);
  }

  const arg = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const userData = resolveUserData(arg('--user-data'));
  const out = arg('--out') || path.join(ROOT, 'dist',
    `diagnose-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ayan-diag-'));
  try {
    build(path.join(tmp, 'stage'), userData);
    const leaks = scanLeaks(path.join(tmp, 'stage'));
    if (leaks.length) {
      console.error('产物里仍有疑似裸 key，拒绝出包：' + leaks.join('、'));
      process.exit(1);
    }
    const entries = fs.readdirSync(path.join(tmp, 'stage'), { withFileTypes: true })
      .flatMap((e) => e.isDirectory()
        ? fs.readdirSync(path.join(tmp, 'stage', e.name)).map((n) => e.name + '/' + n)
        : [e.name]);
    const { buf } = buildZip(entries.map((name) => ({
      full: path.join(tmp, 'stage', name), name: 'diagnose/' + name
    })));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    console.log(`诊断包：${out}`);
    console.log(`  ${entries.length} 个条目；脱敏 字段 ${stats.redacted} 处 / 裸 key ${stats.masked} 处`);
    console.log('  未启动应用、未联网；是否外发由用户决定。');
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main();
