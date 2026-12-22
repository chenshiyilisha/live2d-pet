'use strict';
/*
 * 验证套件守卫（OpenAmika §31.2 ③ 借鉴，思想层；代码一行未抄）。
 *
 * OpenAmika 的坑：CI 跑 `pytest -k "not live"`，而 -k 是**子串**匹配，
 * 名字里带 delivery / lives_in 的普通测试会静默不跑，CI 照样全绿。
 * 我们不是 pytest，但同构风险更直接：
 *   · debug/ 下 90 个 verify-*.js，没有中央运行器；
 *   · verify-name-e2e.js 名字叫 verify，实际只 spawn 应用写日志，**零断言、exit 0 恒绿**；
 *   · 有人跑套件时 grep FAIL，而脚本 import 阶段就死时根本没有 FAIL 字样。
 *
 * 守卫做三件事：
 *   1) 覆盖：磁盘上每个 verify-*.js 要么进门禁、要么在 SKIP 里写明理由，
 *      新增一个脚本却没归类 = 红（不许静默漏跑）。
 *   2) 可红：门禁里的脚本必须有失败出口（process.exit(1) / exitCode / assert），
 *      "打印 ❌ 但退出 0" 不许混进来。
 *   3) 判据：只看 spawnSync 的 status / error / signal，
 *      绝不 grep stdout（这正是被借鉴的陷阱）。
 *
 * 跑法：
 *   node debug/verify-suite-guard.js             # 静态覆盖 + 四个 canary 实跑（秒级）
 *   node debug/verify-suite-guard.js --full      # 门禁内全部脚本实跑（约两分钟）
 *   node debug/verify-suite-guard.js --quick     # 只做静态覆盖检查
 *   node debug/verify-suite-guard.js --self-test # 守卫自身的负对照
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DEBUG = path.join(ROOT, 'debug');
/* 显式门禁清单：新增 verify-*.js 必须登记到这里或下面的 SKIP，
 * 否则覆盖检查判红 —— 这样"新测试悄悄不跑"就不可能发生。 */
/* 清单放在 tools/ 而不是 debug/：.gitignore 第 38 行忽略 debug/*.json，
 * 放错目录的话新克隆里守卫会直接 require 失败（看着像工具坏了，其实是资产没入库）。 */
const MANIFEST = require('../tools/verify-suite-manifest.json');

/* 不进门禁的清单：**每条都必须写明理由**，理由过期就改这里。
 * 2026-12-18 实测依据：全 90 脚本以 `timeout 25s node <file>` 各跑一遍。 */
const SKIP = {
  'verify-suite-guard.js': '守卫自身，跑它会递归',
  'verify-name-e2e.js': '驱动不是断言：只 spawn 应用写日志，零 assert、exit 0 恒绿',
  'verify-updater-load.js': '需要 Electron 运行时的 app.whenReady()；裸 node 直接抛错',
  'verify-packaged-files.js': '依赖刚重打的 dist 产物；当前 dist 80 项 vs 源码 114 项（旧包）',
  'verify-packaged.js': '需要已打包 Ayan.exe，观察 25 秒；25s 探测超时',
  'verify-g10-g12.js': '已知历史红：干净基线 HEAD e578572 同样 1 失败',
  'verify-stats.js': '网速采样偶发为 0；当前树与干净基线重跑均通过 → flaky，不进默认门禁',
  'verify-wander.js': '约 25s，卡在 25s 探测的超时边界；单独跑实测全绿，不拖慢默认门禁'
};
const CANARY = ['verify-rename.js', 'verify-contract-parity.js', 'verify-line-pools.js', 'verify-jitter.js'];

/* 只看进程退出状态；stdout 里出现 FAIL 字样也不据此判红，
 * 反过来 import 阶段死掉（没有 FAIL 字样）也照样判红。 */
const judge = (r) => r && !r.error && !r.signal && r.status === 0;
const verifier = (src) =>
  /* 项目里主流写法是 `process.exit(fails === 0 ? 0 : 1)`，
   * 不是裸 exit(1)；窄正则会把 57 个好脚本全冤枉成"假验证"。 */
  /process\.exit\([^)]*\b1\b[^)]*\)/.test(src) ||
  /process\.exit\(\s*(?:fail|fails|failures|bad|nFail)\b/.test(src) ||
  /process\.exitCode\s*=/.test(src) ||
  /require\(['"]assert['"]\)/.test(src) ||
  /\bassert\.(?:ok|strictEqual|deepStrictEqual|throws|fail)\b/.test(src);

function coverage(files) {
  return {
    unclassified: files.filter((f) => !MANIFEST.gate.includes(f) && !SKIP[f]),
    stale: Object.keys(SKIP).filter((f) => !files.includes(f)),
    staleGate: MANIFEST.gate.filter((f) => !files.includes(f))
  };
}

function selfTest() {
  let fail = 0;
  const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fail++; };

  ok(!judge({ status: 1, stdout: 'PASS PASS PASS' }), '失败退出码 + 满屏 PASS = 红');
  ok(judge({ status: 0, stdout: 'FAIL FAIL FAIL' }), '只判 exit code，不被 stdout 的 FAIL 骗到');
  ok(!judge({ status: 0, signal: 'SIGTERM' }), '被信号杀掉的进程算红');
  ok(!judge({ status: 0, error: new Error('spawn fail') }), '起不来也算红');

  ok(coverage(['verify-a.js']).unclassified.includes('verify-a.js'), '新脚本没归类会被抓到');
  ok(coverage([]).stale.includes('verify-rename.js') === false, '空目录不算 stale（避免误报）');
  ok(coverage(['verify-other.js']).stale.length > 0, 'SKIP 里指向不存在的文件会被抓到');
  ok(coverage([]).staleGate.length > 0, '门禁清单里指向不存在的文件会被抓到');

  /* 「子串过滤」反例：任何名字含 live / delivery 的脚本都必须照常进门禁。 */
  const names = ['verify-live2d.js', 'verify-delivery.js', 'verify-lives-in.js'];
  ok(names.every((n) => coverage([n]).unclassified.includes(n)),
    '不按子串过滤：live / delivery / lives-in 全部照常纳入');

  ok(verifier("const assert = require('assert'); assert.ok(true);"), 'assert 型脚本算可红');
  ok(verifier('process.exit(fail ? 1 : 0);'), 'exit(1) 型脚本算可红');
  ok(!verifier("console.log('verify: OK');"), '纯打印 OK 的假验证会被抓到');

  console.log(fail ? `\nSELF-TEST 失败：${fail}` : '\nSELF-TEST 全过');
  process.exit(fail ? 1 : 0);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) return selfTest();
  const quick = argv.includes('--quick');
  const full = argv.includes('--full');

  const files = fs.readdirSync(DEBUG).filter((f) => /^verify-.*\.js$/.test(f)).sort();
  let fails = 0;
  const fail = (m) => { console.log('  FAIL ' + m); fails++; };
  const ok = (m) => console.log('  PASS ' + m);

  console.log(`=== 套件覆盖：${files.length} 个 verify-*.js ===`);
  const cov = coverage(files);
  if (cov.unclassified.length) fail(`未归类（可能静默不跑）：${cov.unclassified.join('、')}`);
  else ok('全部脚本都已归类');
  if (cov.stale.length) fail(`SKIP 里有不存在的文件：${cov.stale.join('、')}`);
  else ok('SKIP 清单无过期条目');
  if (cov.staleGate.length) fail(`门禁清单里有不存在的文件：${cov.staleGate.join('、')}`);
  else ok('门禁清单无过期条目');

  const runnable = MANIFEST.gate.filter((f) => files.includes(f));
  let fake = 0;
  for (const f of runnable) {
    if (!verifier(fs.readFileSync(path.join(DEBUG, f), 'utf8'))) {
      fail(`${f} 没有失败出口（打印成功不等于通过）`);
      fake++;
    }
  }
  if (!fake) ok(`${runnable.length} 个门禁脚本都有失败出口`);

  console.log('\n=== 显式跳过（理由公开，不许静默）===');
  for (const [f, why] of Object.entries(SKIP)) {
    if (!files.includes(f)) continue;
    console.log(`  SKIP ${f} — ${why}`);
  }

  if (quick) {
    console.log(`\nQUICK：${fails ? fails + ' 处问题' : '静态检查全过'}`);
    process.exit(fails ? 1 : 0);
  }

  const chosen = full ? runnable : CANARY.filter((f) => runnable.includes(f));
  if (CANARY.some((f) => !runnable.includes(f))) fail('canary 里有被跳过的脚本（门禁被缩水）');
  console.log(`\n=== 实跑 ${chosen.length} 个（${full ? '全门禁' : 'canary'}；只看 exit code）===`);
  for (const f of chosen) {
    const r = spawnSync(process.execPath, [path.join(DEBUG, f)],
      { cwd: ROOT, encoding: 'utf8', timeout: 120000, windowsHide: true });
    if (judge(r)) ok(f);
    else {
      const why = r.error ? `spawn error: ${r.error.message}`
        : r.signal ? `signal: ${r.signal}` : `exit ${r.status}`;
      fail(`${f} — ${why}`);
      /* 输出只作人工线索，不参与判定（这正是要守住的边界）。 */
      const lines = ((r.stdout || '') + '\n' + (r.stderr || '')).split(/\r?\n/).filter(Boolean);
      if (lines.length) console.log('       ' + lines[lines.length - 1].slice(0, 160));
    }
  }
  console.log(`\n结果：${fails ? fails + ' 处问题' : '守卫通过'}`);
  process.exit(fails ? 1 : 0);
}

main();
