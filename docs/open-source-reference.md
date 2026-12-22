# 开源参考调研（第 6–10 轮）· 逐项对照与可借鉴清单

> 第 6 轮（Nexus / Desktop-pet / chatgpt-desktopPet / Live2d-TTS-Audio-LipSync）见下；
>   
> 第 7 轮（AI 伴侣生态：Open-LLM-VTuber / astrbot 主动聊天插件 / awesome-ai-companion）见文末；
>   
> 第 8 轮（参数级情绪插值：Cubism SDK / VTube Studio / Picard 衰减）紧随其后；
>   
> 第 9 轮（Cyrene-Agent 主动搭话策略 / Live2DPet 窗口停留）在文档最后；
>   
> 第 10 轮（自家 3D 版 ayan-3d 的四块积木对照）收尾。

> 时间：2026-10-14 · 动机：本项目 VAD / 表情抖动 / 纹理 LOD / 真口型 / 媒体感知 / 主动搭话
>   
> 六项均为自研，**没有一行参考过现成实现**。这一轮专门去找同类开源工程，回答两个问题：
>   
> ① 我们的做法有没有别人独立走通（= 靠不靠谱）② 别人有什么我们没想到的（= 抄什么）。

## 0. 方法

- **只走 GitHub 官方 API**（`api.github.com/search/repositories`）。上一轮的教训：搜索引擎
    
  命中的 `ghub.com` / `github.me` / `reporank.net` 这类聚合站会**凭空生成仓库名**（8 个候选 6 个
    
  `git ls-remote` 不通）。官方 API 拿到的 `full_name` 才是真的。
- 源码用 `codeload.github.com/<owner>/<repo>/tar.gz/refs/heads/<branch>` 下载（`git clone` 被代理 502 挡）。
- 单个超大仓库（`Voine/ChatWaifu_Mobile`，624MB C++ 移动端）跳过；`git2968/Desktop-pet` 41MB 下载两次
    
  都超时，改用 `git/trees?recursive=1` 拿文件树 + `raw.githubusercontent.com` 定点抓需要的文件。

## 1. 找到的对口项目

| 项目                                         | ★   | 语言 | 更新      | 与本项目的重合面                                             |
| ------------------------------------------ | --- | -- | ------- | ---------------------------------------------------- |
| **FanyinLiu/Nexus**                        | 20  | TS | 2026-10 | **最重合**：Electron + Live2D 桌宠 + LLM + TTS/STT + 自主性引擎 |
| **git2968/Desktop-pet**                    | 18  | TS | 2026-08 | Live2D + AI 对话 + 人设 + 语音输入 + MCP                     |
| **zhao896632126/Live2d-TTS-Audio-LipSync** | 13  | JS | 2024-02 | **真口型**（讯飞 TTS + AnalyserNode）                       |
| **kirbystudy/chatgpt-desktopPet**          | 90  | JS | 2023-09 | Electron + Live2D 桌宠（实现较原始）                          |
| kdavis-mozilla/vad.js                      | 153 | JS | 老       | VAD（能量法 + 机器学习两路）                                    |
| cprosche/mulberry32                        | 55  | JS | —       | 我们的 seeded PRNG 就是它                                  |
| shaedy180/obs-overlay-nowplaying 等         | ≤3  | 多  | —       | 读 Windows GSMTC 做「正在播放」                              |
| travisvn/edge-tts-universal                | 81  | TS | —       | Edge 在线 TTS（音色升级路线）                                  |

**Nexus 是本轮的主要对照对象**——它是唯一一个有完整分层架构、328 个测试、架构边界自动审查、
  
设计文档（`ARCHITECTURE.md` / `BEHAVIOR_MAP.md`）的同类项目，且已迭代到 v0.4.7。

## 2. 交叉验证：我们的做法被别人独立印证

这一节回答「我的代码靠谱吗」。以下都是**独立实现、相同结论**，不是抄来的：

### 2.1 真口型（`tts.js` / `pet.js`）—— `Nexus/src/features/voice/lipSync.ts` 几乎逐行同构

| 参数                 | 我们                             | Nexus                                                       | 说明            |
| ------------------ | ------------------------------ | ----------------------------------------------------------- | ------------- |
| 取包络方式              | **时域** RMS                     | **时域** RMS（`getByteTimeDomainData` → `(v-128)/128` → 平方和开方） | 一致            |
| `analyser.fftSize` | **512**（32ms ≈ 一个音节）           | **512**                                                     | 独立取到同一个数      |
| 噪声底                | 常量 0.011 量级（VAD 的 `peakFloor`） | **0.011**                                                   | 一致            |
| 映射                 | 增益 + 快攻慢放（40/12）               | `clamp((rms - 0.011) * 7.5, 0, 1)`                          | 同思想（减底噪再线性放大） |
| 驱动                 | pixi ticker 每帧                 | `requestAnimationFrame`                                     | 等价            |
| 收尾                 | 闭嘴干净（实测 0 偏差）                  | `setMouthOpenY(0)`                                          | 一致            |

→ **两个独立实现落在同一组参数上，说明这组值是物理合理的**（不是我们碰巧调出来的）。

### 2.2 WAV 编码（`audio.js`）—— `Nexus: encodeVadAudioToWavBlob` 逐行相同

`RIFF`/`WAVE`/`fmt `/`data` 四段、`blockAlign=2`、`byteRate = sampleRate*blockSize`、
  
`clamped < 0 ? *0x8000 : *0x7fff`、16kHz —— 连写法都几乎一样。

### 2.3 参数注入时机

`Live2d-TTS-Audio-LipSync` 的口型写参数用的是**覆盖 `motionManager.update`，在原 update 之后
  
再写 `ParamMouthOpenY`**。我们是在自己的 ticker 里靠**调用顺序**保证（`updateGaze` → 表情 → 口型）。
  
两种做法解决的是同一个问题：**参数写入必须晚于动作/表情系统**。我们的做法更简单（不用打补丁到第三方对象上）。

### 2.4 阈值数量级

我们的 VAD `peakFloor = 0.010`（≈ −40dBFS）与 Nexus 口型的噪声底 `0.011` 几乎相同 ——
  
**两个不同用途的独立标定收敛到同一个数**。

### 2.5 我们的「参数级情绪」比同类的「表情名映射」稳

`Desktop-pet/app/shared/emotion-map.ts` 用**模型自带的 expression / motion 名字**做映射，
  
它自己的注释承认了这个路线的痛点：

> 不同 Live2D 模型的 designer 自定义参数 / 表情命名差异极大，全局关键词匹配很容易误中
>   
> （比如魔女的 "x" / "xx" 是道具开关而非情绪）

我们的做法（`PARAM` 参数 ID + `EMOTION` 16 字段数值 + `EMO_SPEED` 错峰插值）**不依赖命名**，
  
跨模型可移植。这是本项目明显更优的一处，**不要动摇**。

## 3. 可以借鉴的「思路」（按价值排序）

### ① 🔴 防复读护栏（`Nexus/v2/repetitionGuard.ts`）

**正对症我们记忆里那条「说话变短/复读 = 删 `chat-history.json`」。**

它是**纯后分析器**：扫最近几条回复的结构相似性，产出「避免 X」提示注入下一条 prompt。
  
不做 LLM 调用、不膨胀历史。四个检测维度：

| 维度                 | 判据                                         |
| ------------------ | ------------------------------------------ |
| `avoidOpenings`    | 出现 ≥2 次的**开头两个字**（最近 ≥3 条才判）               |
| `avoidEndings`     | 标点后重复的**末尾四字**                             |
| `lengthMonotone`   | 所有回复长度都在均值 **±20%** 内（说的话总一样长，很假）          |
| `avoidPunctuation` | `! ！ ? ？ … ~ ～` 里，带 ≥2 个该标点的回复占比 ≥ **50%** |

关键设计哲学（原文）：

> Layered on top of personaGuardrail (which checks fidelity to the character).
>   
> This module checks fidelity to *variety*.

**护栏分两层：人设护栏管「像不像她」，重复护栏管「像不像人」。**
  
我们的 `createOpenerStripper` 是**删除**填充词（清理），它是**提示避免重复**（引导）—— 两者互补。
  
落地位置：`llm.js`，纯函数，可单测，零依赖。

### ② 🔴 安静时段 + 三档专注状态（`Nexus/focusAwareness.ts`）

```ts
classifyFocusState(idleSeconds) → 'active' | 'idle'(≥300s) | 'away'(≥1800s)
                                  + 'locked'（由电源事件外部设置）
shouldSuppressAutonomy(focusState, hour, quietHours) → boolean
```

**我们目前完全不看时间** —— 凌晨三点她照样会开口搭话。这是真实的产品缺口。
  
而且我们**已经有** `powerMonitor.getSystemIdleTime()`（`motion.js`，硬规矩 25），
  
所以加「`away` 抑制 + 安静时段」是**零新依赖**的小改动。
  
注意它的 `quietHours` **正确处理了跨午夜**（`start > end` 时用 `hour >= start || hour < end`）——
  
我们要抄就抄这个分支，别写错。

### ③ 输出侧人设护栏（`Nexus/v2/personaGuardrail.ts`）

我们的「人设禁令」写在 **system prompt 里（输入侧）** —— 模型说了「作为一个 AI 助手」我们照发。
  
Nexus 多一层**输出侧**，三档（`loose` / `med` / `strict`）：

- `med`（纯确定性、零成本）：① `forbiddenPhrases` **硬失败**（例：「作为 AI」）② 长回复的
    
  **签名短语密度下限**（`SIGNATURE_DENSITY_MIN_LENGTH = 40` 字形素以上才检查，因为「嗯」「在」
    
  这种短回复本身就是那个风格）
- `strict`：再加一次 **LLM-as-judge**（拿人设 + 候选文本判 yes/no）

两条细节值得抄：

- **它是纯过滤器**，返回 `{pass, reason}`，**不修改文本**；重试还是沉默由调用方决定。
- 🔴 **`silent` 结果在所有档位直通** ——「我们绝不从沉默的决策里造出话来」。

它把失败模式命名得很准：**persona drift（人设漂移）是用户最优先的失败模式**。

### ④ 作息学习（`Nexus/rhythmLearner.ts`）

24 个小时槽记录交互次数 → **每周 ×0.85 衰减**（适应习惯变化）→ **主动搭话只在高活跃窗口**。
  
实现极简（24 个数字 + 一次衰减），效果是「她学会了你的作息」。

与 ② 的关系：**② 是用户显式配的安静时段，④ 是自动学出来的活跃窗口**，两者互补。

### ⑤ 上下文注入的「从属信号」哲学 + 防注入（`Nexus/activityTone.ts` / `desktopContext.ts`）

我们的媒体感知是「拿到歌名 → 描述一句 → 拼进 prompt」。Nexus 的做法多了三道保险：

**a. 刻意不做硬映射**（原文）：

> Deliberately NOT a scripted activity→tone map (gaming≠"relaxed"). We just make the already-classified
>   
> activity legible to the model and tell it the signal is subordinate: defer to how the conversation
>   
> actually feels, and **never mention or hint that you can tell what the user is doing**.

→ 同时给两个约束：① 这个信号是**从属的**，以对话实际感觉为准 ② **永远不要露出来你能看出他在干什么**。
  
我们的 `PROACTIVE_MOOD_HINT` 已经是「只给方向、不写死台词」，方向一致，但**缺「不许说破」这条**。

**b. 按活动调回复密度**（`ACTIVITY_DENSITY`）：
  
`coding` → 更短更直接（"they are in flow"）；`gaming` → 简短轻快；`documents` → 可以稍微详尽。
  
**我们完全没有这个维度。**

**c. 🔴 防 prompt injection**：观察到的文本**每行加 `> ` 前缀**再进 prompt —— 明确标记成「引用」，
  
防止模型把用户屏幕上的文字当成指令。我们目前把歌名**原样拼进 prompt**，理论上歌名里塞指令就能注入。
  
另外它有独立的**脱敏模块**（`sanitizeDesktopContextSnapshotForPrompt`）+ **每个字段独立的长度上限**
  
（180 / 80 / 220 / 1600 / 1800 / 800 / 900）+ 分项开关（前台窗口 / 剪贴板 / 截图，截图默认 false）。

### ⑥ 事件驱动的主动搭话（`Desktop-pet/electron/proactive-aware.ts`）

**触发源完全不同**：

|     | 我们                     | Desktop-pet           |
| --- | ---------------------- | --------------------- |
| 触发源 | **时间**（闲置 8 分钟 + 情绪安定） | **事件**（前台应用切换 / 长停留）  |
| 话头  | 泛泛的（"主动开个话头"）          | 自带上下文（"你在写代码写了 1 小时"） |
| 冷却  | 2s 重试（闸门）              | 切换冷却 **5 分钟**         |

它的细节做得很稳：每 8 秒轮询前台窗口；启动后 **8 秒宽限**（避开冷启动抖动）；
  
「长停留」**本次会话只触发一次**（切走再回来才重置）；**排除桌宠自己的窗口**（否则切回桌宠
  
会被当成"应用切换"）；有一张 `FRIENDLY_NAMES` 映射表（`code`→VS Code、`cloudmusic`→网易云音乐…）。

**可以叠加而不是替换**：我们的「闲置 + 安定」闸门（防打扰）保留，
  
**把触发源从「时间到」换成「事件发生 + 闸门放行」** —— 话头就从"随便说点什么"变成有由头的。
  
它区分了 `reason: 'switch' | 'long-stay'`，渲染端可以对不同原因给不同话头 ——
  
与我们的「话头按情绪分」是**两个正交维度**，可以叠。

### ⑦ 内在状态机多一个「困倦」相（`Nexus/tickLoop.ts`）

```
awake → drowsy（闲置 > 睡眠阈值/2）→ sleeping（闲置 > 睡眠阈值）→ dreaming（外部触发）
任何状态 → awake（用户交互）
```

- 安静时段 / 锁屏 → sleeping
- `consecutiveIdleTicks` / `lastWakeAt` / `lastSleepAt` / `dailyTickCount`

我们只有 `IDLE / SLEEP / SPEAKING`。**`drowsy` 是「快睡了」的过渡相** —— 可以驱动
  
打哈欠 / 揉眼睛这类微动作，成本极低但很讨喜。`dreaming` 是夜间记忆巩固的载体。

### ⑧ 情绪模型：4 维连续 vs 我们的 8 个离散标签（`Nexus/emotionModel.ts`）

|    | 我们                                                           | Nexus                                              |
| -- | ------------------------------------------------------------ | -------------------------------------------------- |
| 表示 | 8 个离散情绪（calm/happy/smile/think/shy/serious/surprised/sleepy） | 4 维连续 0–1（energy / warmth / curiosity / concern）   |
| 驱动 | 事件 → 设目标 → 逐帧插值                                              | 事件 → `SIGNAL_DELTAS` 表累加增量 → `driftToward()` 向基线漂移 |
| 用途 | **当下的表情**（16 参数）                                             | **跨会话的基调**（驱动 prompt 语气 + mood 映射）                 |

**不是二选一**：我们的 8 标签适合「此刻的脸」，4 维适合「她记得你这几天心情不太好」这种长期基调。
  
我们目前**没有「长时间没人理 → 慢慢回到 calm」的漂移机制**（Nexus 有 `driftToward`）——
  
这是个小而实用的补充。

🔴 它的信号表里有一条深刻的注释，**做「共情」时必读**：

> Companion-side empathy/awareness signals ... **must never be projected back into the user-affect
>   
> timeline**（that would be a feedback loop: the observation was derived from that very timeline）

→ 她的「共情信号」不能回流到自己情绪模型的输入里，否则是**自激反馈**。任何"她感知到用户情绪
  
→ 改变自己 → 再被当成用户情绪"的闭环都是这个坑。

### ⑨ 架构约束做成可执行的自动审查（`Nexus/scripts/architecture-boundary-audit.mjs` + `tests/`）

Nexus 的 `autonomy/README.md` 把分层规则写得很硬：

> `features/autonomy/` 是**纯的** —— 无 React、无 IPC、无 window。**任何 import 进来的东西应该能
>   
> 在普通 Node 测试里跑、不需要 mock**。
>   
> 违反这个分层通常就是自主性难以导航的原因。如果你发现自己在从 `features/autonomy/*`
>   
> import `useRef`，**停下来**。

而**这条规则由一个脚本扫 import 路径自动检查**（还有配套的 fixture 测试，328 个测试文件之一）。

→ 我们的硬规矩是**文字约定**（`main.js → 各模块`，模块间不互相 require）+ 若干 `verify-*.js` 里的
  
**源码级正则断言**。我们的断言是「某段代码长这样」，它的审查是「**依赖方向对不对**」——
  
后者更本质、更耐重构。值得单独做一个 `debug/verify-arch.js`：扫 `src/` 所有 `require/import`，
  
断言「模块间不互相 require」「渲染层不 require 主进程」「`features/` 不碰 Electron」。

### ⑩ 口型的降级路径：文字模拟 > 正弦波（`Nexus/lipSync.ts: simulateText`）

我们拿不到波形时（`system` 引擎 / 合成失败）退回**正弦波** —— 与文本完全无关的固定波形。
  
Nexus 的降级是**按文本驱动**：

```ts
// 每 88ms（再按语速缩放）推进一个字符
const isSoftPause = /[\s,，。.!！？、:：;；~]/u.test(char)
const targetLevel = isSoftPause ? 0.08 + Math.random() * 0.08    // 标点处闭嘴
                                : 0.32 + Math.random() * 0.46    // 字与字之间有起伏
```

**标点处降幅**是最关键的一点 —— 它让"念句子"有换气感。我们调 `speak(text)` 时**手里就有文本**，
  
改成按文本驱动是纯收益（观感明显更像在说话），而且不依赖任何新能力。

## 4. 可以借鉴的「代码」（可直接搬）

| 目标        | 来源                                              | 搬法                                        |
| --------- | ----------------------------------------------- | ----------------------------------------- |
| 防复读       | `Nexus/v2/repetitionGuard.ts`                   | 整份搬（纯函数，98 行，零依赖）                         |
| 安静时段/专注分档 | `Nexus/focusAwareness.ts`                       | 整份搬（61 行，纯函数）；接到已有的 `getSystemIdleTime()` |
| 口型文字模拟    | `Nexus/lipSync.ts: simulateText`                | 取那 15 行，替掉我们的正弦波降级                        |
| 引用前缀防注入   | `Nexus/desktopContext.ts: quoteObservedText`    | 三行（每行加 `> `），用到 `injectMediaContext`      |
| 作息学习      | `Nexus/rhythmLearner.ts`                        | 24 槽 + 周衰减，约 60 行                         |
| 架构边界审查    | `Nexus/scripts/architecture-boundary-audit.mjs` | 思路照搬，写成 `debug/verify-arch.js`            |

## 5. 明确**不该**抄的

| 候选                                                             | 为什么不抄                                                                                                                                                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Silero VAD**（Nexus 的 VAD 后端）                                 | 它是**语义级**语音检测（ONNX 模型 + WASM runtime + AudioWorklet→ScriptProcessor 两级回退，`browserVad.ts` 300 行里一多半在处理回退）。适合「常开免按键唤醒」；我们是**按住说话**（用户已明确表达"我要说"），能量判据足够。我们的 30 行纯函数是对的。 |
| **表情名映射**（Desktop-pet `emotion-map.ts`）                        | 依赖模型 designer 的命名，它自己都承认会误中。我们的参数级更稳。                                                                                                                                 |
| **Chromium TTS + 可见窗口**（chatgpt-desktopPet）                    | 它为一个合成开 1024×768 的窗口，还会闪。我们的常驻合成进程 + WebAudio 播放好得多。                                                                                                                  |
| **频域跳采口型**（Live2d-TTS-Audio-LipSync）                           | `getByteFrequencyData` + 每 80 格取 1 + `(avg-20)/60` 硬编码常数 —— 对音量不敏感（不同音源 20/60 会飘）。我们和 Nexus 的**时域 RMS** 更直接。                                                          |
| **`setTimeout` 驱动口型**（同上，30fps）                                | 我们有 pixi ticker，天然按帧。                                                                                                                                                 |
| **每帧重建闭包写参数**（同上，`setMouthOpenY` 每次都重赋 `motionManager.update`） | 每帧新建函数。                                                                                                                                                               |
| **Nexus 的整体架构规模**                                              | 328 测试 / 17 个功能域 / 多 provider / MCP / 插件 / 游戏集成 —— 那是产品化项目。我们照搬会失控。**只借具体思路，别借体量。**                                                                                   |


## 6. 本轮的空白（想找但没找到）

- **纹理 LOD**：Nexus 只有 `antialias: true` + 一个纯布局的 `layout.ts`（scale/anchor），
    
  **没有任何纹理降采样**；GitHub 搜「pixi texture lod / mipmap」返回 0 条。我们的
    
  `level = clamp(round(log2(1/effScale)), 0, maxLevel)` + 换 `TextureSource.resource` 是**独创**。
- **GSMTC 的 Node 实现**：Nexus **没有**媒体感知（它走的是前台窗口标题 + 剪贴板 + OCR + VLM）；
    
  找到的 GSMTC 工具都是 C#/Go/Rust 独立小工具，**没有可用的 Node 绑定**——
    
  印证了我们「常驻 PowerShell 读 WinRT」的路线是当前唯一可行解。

---

## 附：可查证的路径

本轮下载的源码在 `.research-tmp/refs/`（已 gitignore，清理前可随时复看）：

```
Nexus-main/src/features/voice/lipSync.ts            真口型（对照）
Nexus-main/src/features/hearing/browserVad.ts       VAD（Silero 路线）
Nexus-main/src/features/autonomy/README.md          自主性分层规则 ★
Nexus-main/src/features/autonomy/focusAwareness.ts  安静时段/专注分档 ★
Nexus-main/src/features/autonomy/rhythmLearner.ts   作息学习
Nexus-main/src/features/autonomy/tickLoop.ts        内在状态机
Nexus-main/src/features/autonomy/emotionModel.ts    4 维情绪 + SIGNAL_DELTAS
Nexus-main/src/features/autonomy/activityTone.ts    从属信号哲学 ★
Nexus-main/src/features/autonomy/v2/repetitionGuard.ts     防复读 ★
Nexus-main/src/features/autonomy/v2/personaGuardrail.ts    输出侧护栏 ★
Nexus-main/src/features/context/desktopContext.ts   引用前缀防注入
Desktop-pet(app/shared/emotion-map.ts)              表情名映射（反面教材）
Desktop-pet(app/electron/proactive-aware.ts)        事件驱动主动搭话 ★
Live2d-TTS-Audio-LipSync/src/views/ModelViewer.vue  频域口型（反面教材）
```

---

# 第 7 轮 · AI 伴侣生态（2026-10-14）

## 7.0 方法

- **走 GitHub 官方 API**（`search/repositories?sort=stars`，免 token），命中后 `git/trees?recursive=1`
    
  取文件树，再用 `raw.githubusercontent.com` / `git/blobs/<sha>`（base64）取单文件。
    
  **不用搜索引擎**——第 5 轮的教训是聚合/镜像站会把仓库名拼错。
- 额外拿 **`DasterProkio/awesome-ai-companion`**（971★，「人机恋开源项目大全」，作者声明逐项目读过代码）
    
  当索引入口，避免只看 star 榜漏掉垂直项目。
- 抓下的证据在 `.research-tmp/refs/{olv,astrbot}/`（已 gitignore）。

## 7.1 候选地图

| 项目                                                                        | ★              | 语言       | 对口的位置                              | 结论                           |
| ------------------------------------------------------------------------- | -------------- | -------- | ---------------------------------- | ---------------------------- |
| `Open-LLM-VTuber/Open-LLM-VTuber`                                         | 14095          | Python   | 全链路：ASR / TTS / 口型 / **打断** / 主动搭话 | ★ 本轮最大参照系，**只借单点代码**（整体架构不搬） |
| `Open-LLM-VTuber/Open-LLM-VTuber-Web`                                     | —              | TS       | 前端口型与打断                            | 借「打断必须复位口型」                  |
| `DBJD-CR/astrbot_plugin_proactive_chat`                                   | —              | Python   | **主动搭话的调度与准入**                     | ★ 判据分层 + 退避（本轮最实用）           |
| `DasterProkio/awesome-ai-companion`                                       | 971            | HTML     | 索引                                 | 拿到 200+ 项目地图                 |
| `kiyotakali/Miru`                                                         | 175            | Python   | 桌宠 + 记忆                            | macOS 优先，思路级                 |
| `x380kkm/Live2DPet`                                                       | 87             | JS       | Live2D + VOICEVOX TTS              | TTS 引擎选型参考                   |
| `gameswu/NyaDeskPet`                                                      | 18             | TS       | Live2D + Agent（同为 Electron 系）      | 小项目，看布局                      |
| `pixelomer/Shijima-Qt` · `gil/shimeji-ee` · `DalekCraft2/Shimeji-Desktop` | 200/60/52      | C++/Java | 桌宠行为物理（抛掷 / 重力 / 爬窗口）              | 行为库参照                        |
| `ChanceYu/CoPet` · `Shellishack/vibebud`                                  | 36/63          | Rust/TS  | 响应「AI 编程助手在跑任务」                    | 事件源思路                        |
| `DonkeyKing01/BriefyPet`                                                  | 46             | Rust     | RSS 摘要 + 提醒                        | 与我们的 `reminder.js` 同方向       |
| `KoljaB/RealtimeSTT` · `dscripka/openWakeWord` · `arcosoph/nanowakeword`  | 10188/2844/130 | Python   | 唤醒词 + 流式 VAD                       | 免手方案（偏重，列为备选）                |
| `myths-labs/prometheus-avatar`                                            | 17             | TS       | LLM 输出驱动 Live2D 的 SDK              | 对照我们的参数级方案                   |

## 7.2 代码级可借鉴（4 条，均有文件证据）

### ① 并行合成 + 序号重排投递 —— `olv/tts_manager.py:16-113` ★

问题：我们是「合成一句 → 播 → 再合下一句」，N 句回复的延迟是**串行叠加**的。

他们的做法：所有句子**并发**合成，每个 payload 带一个 `sequence_number`，由单独的
  
`_process_payload_queue()` 按序投递（`buffered_payloads` 字典 + `_next_sequence_to_send` 游标）：

```python
buffered_payloads[sequence_number] = payload
while self._next_sequence_to_send in buffered_payloads:
    next_payload = buffered_payloads.pop(self._next_sequence_to_send)
    await websocket_send(json.dumps(next_payload))
    self._next_sequence_to_send += 1
```

可搬处：`src/renderer/tts.js` 把「合成」与「播放」解耦——首句延迟不变，后续句子**零等待**。
  
注意两件事：常驻 PS 合成进程要限并发（我们目前是串行请求队列，建议上限 2）；
  
`clear()` 的语义是 `task_list.clear()` + 取消 sender + **重建 queue**，正好对应我们的 `interrupt()`。

### ② 🔴 被打断时「记忆里只记听到的部分」—— `olv/basic_memory_agent.py:195-220`

我们**真实存在**这个缺口：用户打断 TTS 后，`chat-history.json` 仍记着完整回复，
  
下一轮模型以为自己全说完了 → 出现「我刚说到哪了」的错位。

他们的 `handle_interrupt(heard_response)` 是三段式：

```python
if self._interrupt_handled:            # ① 幂等：打断只处理一次
    return
self._interrupt_handled = True
if self._memory and self._memory[-1]["role"] == "assistant":
    self._memory[-1]["content"] = heard_response + "..."   # ② 只记听到的 + 省略号
...
self._memory.append({"role": interrupt_role, "content": "[Interrupted by user]", ...})  # ③ 显式标注
```

③ 的 role 还是**可配的**（`interrupt_method`：`system` / `user`）——让模型明确知道自己被打断。
  
落地：渲染层 `interrupt()` 回传「已播出字数」，主进程落历史时截断 + 省略号 + 插一条标注。
  
我们的 `createStreamFilter` 本来就是分片吐字，回传成本很低。

### ③ 主动搭话的准入判据：把「重排」和「停」分开 —— `astrbot/gating_feature.py:24-92` ★

```python
if block_reason == "quiet_hours":      return StageResult.RESCHEDULE   # 重新调度
...
if unanswered_count >= max_unanswered: return StageResult.STOP         # 暂停，等用户开口
```

判据只有三类：**免打扰时段 / 会话禁用 / 未回复次数超限**，但返回值分两种语义
  
（`RESCHEDULE` = 换个时间再来，`STOP` = 闭嘴直到用户说话）。参数默认值可直接借
  
（`astrbot/_conf_schema.json`）：

- `quiet_hours` = `"1-7"` —— 字符串「开始-结束」（私聊默认 1:00–7:00；群聊 `"2-6"`），
    
  跨零点用一个串就能表达
- `min_interval_minutes` 30 / `max_interval_minutes` 600 —— **区间随机**（`random.randint`），不是固定值
- `max_unanswered_times` 4（私聊）/ 2（群聊），填 0 不限
- `group_idle_trigger_minutes` 30 —— 沉默多久才考虑触发
- 分条发送间隔：`interval_method` = `random`（`1.5, 3.5` 秒）或 **`log`（按字数 y=log_base(x)）**

我们的现状：`proactiveSpeak` 三闸门被拦是**固定 2s 重试**（只等于 `RESCHEDULE`，且间隔不随机）；
  
**没有**免打扰时段，也**没有**「用户一直不理就闭嘴」的退避。
  
改法很小：闸门返回改成枚举 `{OK, RETRY, STOP}`，`RETRY` 用随机退避，`STOP` 记 `unanswered` 计数、
  
用户说话清零。

### ④ 🔴 打断必须**显式复位口型** —— `olv/web-audio-manager.ts:20-58`

```ts
model._wavFileHandler.releasePcmData();
model._wavFileHandler._lastRms = 0.0;      // 兜底复位
model._wavFileHandler._sampleOffset = 0;
```

他们注释写得很直白：`Release PCM data to stop lip sync calculation in update()`，还要**再手动把
  
`_lastRms` 归零作为 fallback**；配合我们 `pet.js` 里 `lipEnv` 无波形时**回退正弦波**的语义——
  
如果打断后 `speaking` 没在同一次状态变更里清掉，嘴会继续动。
  
动作项：核对 `tts.js interrupt()` → `pet.js` 的 `speaking` / `lipEnv` 是否原子归零，
  
并在 `verify-lip.js` 加一条「打断后 1s 内 `ParamMouthOpenY` 全 0」的断言。

## 7.3 思路级（按性价比排序）

1. **免打扰时段** —— 零新依赖（本机时间即可），配置就一个 `"1-7"` 字符串。凌晨三点别搭话。
2. **未回复退避** —— 连续 N 次没人理自动静默，用户开口清零。（1、2 都是用户**真能感知**的）
3. **媒体播放中不插话** —— 我们已有 `media.js` 的 `Playing` 状态，判据只差一行。
4. **前台疑似专注时收敛** —— `fullscreen.js` 已经在看前台，可扩成「写代码 / 全屏」一类。
5. **分条回复的条间停顿按字数取对数** —— 借 `interval_method=log`；我们已有分句，只差间隔曲线。
6. **抛掷 / 重力 / 爬窗口** —— Shimeji 系；`motion.js` 已有拖拽与贴边，抛掷是自然的下一步。
7. **用户音量基线** —— `ears` 把音高 / 能量 / 停顿与用户自己的基线比，产出「今天比平时小声」这种
     
   相对线索；我们的 RMS / VAD 基建已经够用。
8. **唤醒词** —— `openWakeWord` / `nanowakeword` 作可选免手入口；现阶段按住说话更省事，备选。
9. **语音 3D 耳畔感** —— `binaural-voice`（KU100 HRIR），有趣但优先级低。
10. **反应「AI 编程助手在跑任务」** —— `CoPet` / `vibebud`：Claude Code / Codex 跑任务时桌宠有反应；
      
    与第 4 条同源，事件源要自己找。

## 7.4 明确**不抄**

- **Open-LLM-VTuber 整体**：Python 服务端 + WebSocket + 浏览器前端，我们是单进程 Electron，
    
  照搬等于换项目（单点代码照抄，架构不抄）。
- **Silero VAD / RealtimeSTT**：神经 VAD 与常驻 STT；我们是按住说话 + 双条件能量判据，够用且零依赖。
- **重型本地 TTS**（GPT-SoVITS / CosyVoice / fish-speech）：体积与显存都不合适，我们已有 WinRT + 系统音色。
- **porcupine**：唤醒词要 access key + 商业授权。
- **长期记忆 / 向量库**（Ombre-Brain、kiwi-mem、Serein…）：我们场景是桌宠闲聊，6 条历史够用；
    
  真要做也该是「Markdown + 遗忘曲线」的极简版，不是这些工程。
- **只抄 star 数的项目**：`NyaDeskPet`（18★）看布局即可，代码质量未验证。

## 7.5 本轮的空白（想找但没找到）

- **Electron / Node 侧读 Windows GSMTC 的现成实现**：仍然没有（第 6 轮结论不变；
    
  `awesome-ai-companion` 的 Perception 一节全是 Python / MCP 侧）。
- **桌面宠物的「参数级情绪插值」**：仍无同类。别人的路线是 expression 名映射、
    
  4 维连续模型（Nexus）或让 LLM 直接给表情标签（Desktop-pet）。
- **纹理 LOD**：本轮再搜仍无命中，依然是我们独创。

## 附：本轮抓下的证据

```
olv/tts_manager.py              并行合成 + 序号重排投递          ★
olv/single_conversation.py      对话回合编排（打断 / 历史写入）
olv/basic_memory_agent.py       记忆：被打断只记听到的部分        ★
olv/sentence_divider.py         pysbd + 缩写表 + 多语言分句（608 行）
olv/web-audio-manager.ts        打断时释放 WavFileHandler        ★
olv/proactive_speak_prompt.txt  主动搭话提示词（全文一句话）
astrbot/gating_feature.py       准入判据 + RESCHEDULE / STOP      ★
astrbot/scheduler_service.py    随机间隔调度 + 未回复上限（792 行）
astrbot/_conf_schema.json       免打扰 / 间隔 / 上限的默认参数     ★
```

# 第 8 轮 · 参数级情绪插值定向调研（2026-10-15）

背景：第 6/7 轮把这个主题列为空白（同类桌宠工程里没有参数级情绪插值的实现）。本轮按用户要求
  
扩大到搜索引擎（谷歌/必应通用检索）+ 官方 SDK 源码 + 学术文献，专门挖这一个主题。
  
**结论：找到了参照物——但不是"同类实现"（逐字段错峰插值依然是我们独创），而是三个层面的外围证据：
  
官方 SDK 的表情淡变体系、VTube Studio 的参数仲裁原则、学术上的情绪衰减模型。其中「情绪衰减回中性」
  
是我们真正缺的东西。**

⚠️ 本轮再次踩到伪造镜像站：搜索结果里出现 `github.es` / `github.org` / `forge.dotclear.watch`
  
（与 `github.com` 一字之差的假站，内容是抄的）。核实一律以 `api.github.com` / 官方域名为准。
  
另有两个中文站（live2d.net.cn、gitcode 博客）和 johal.in 是 **AI 内容农场**：文风整齐、
  
编造统计（"2025 itch.io analytics"）、假专家引言。它们描述的 `setFadeInTime` / 混合模式确实与
  
SDK 一致（抄官方文档），但**引用只引官方源码与文档本体，不引农场**。

## 8.1 官方 Cubism SDK 的表情体系（真实源码，已抓下）

证据：`Live2D/CubismWebFramework`（develop 分支）`src/motion/cubismexpressionmotion.ts`
  
（已存 `.research-tmp/refs/cubism-expression-motion.ts`，366 行）。

- 表情 = `exp3.json` 里的一组 `(参数ID, 值, 混合模式)`；三种混合模式 **Add / Multiply / Overwrite**，
    
  非法值回落 Add（官方注释原话："以加算模式复原"）。
- `FadeInTime` / `FadeOutTime` 默认 **1.0s**；🔴 **每个表情只有一个 fade 权重**——表情内所有参数
    
  **同速率**淡变。对照我们：16 字段**逐字段错峰速度**（眉9→眼7→呆毛5→嘴4.5→脸红2.8→头3.2→肩2.6→身2.2，
    
  见 params.js）官方没有这个粒度，"错峰"依然是我们独创。
- Cubism 5 起**多表情并发**（Cubism 5 R1 把权重从 Motion 挪进 `CubismExpressionMotionManager`）：
    
  逐参数维护 additive / multiply / overwrite 三个累积值，新表情加入时按 fadeWeight 线性插值
    
  （`source*(1-w) + dest*w`，`calculateValue()`，源码 316-322 行）。
- **官方的"回落"做在混合层**：当前表情没引用到的参数，也按 fadeWeight 渐变回默认值
    
  （Add 回 0、Multiply 回 1、Overwrite 回当前值；源码 153-179 行）。
- 与我们的关系：我们**没用** SDK 表情系统——`applyEmotion()` 每帧独占直写 16 字段（规矩 31），
    
  两层互不干扰。**混合模式（Add 相对中性值）不建议学**：规矩 31 决定了 motion 与情绪不同通道，
    
  绝对写法更简单、verify 更好断言。

## 8.2 VTube Studio 的参数仲裁（DenchiSoft 官方 wiki）

证据：`DenchiSoft/VTubeStudio` wiki「Interaction between Animations, Tracking, Physics, etc.」。

- 每个 Live2D 参数同一时刻只能归一个"值提供者"，六个优先级：
    
  **P0 默认值 → P1 待机动画 → P2 面捕 → P3 一次性动画 → P4 表情 → P5 物理**，高者赢；
    
  高优先级结束后控制权交还次高者。
- 🔴 原则性的一条（wiki 原话）："当参数的控制权在提供者之间交接时，**永远平滑淡变，绝不瞬间设置**，
    
  防止难看的跳变。"——与我们规矩 28③（`updateGaze` 在前 `applyEmotion` 在后）和规矩 31
    
  （applyEmotion 每帧独占，motion 不得同通道）是同款原则。工业级实现也是这么做的，交叉验证成立。
- 表情参数的 Add/Multiply 可叠加：两个 0.5 倍率 → 复合 0.25；**乘法先算、加法后算**。
- `vtube-studio-controller`（npm）有 `resetToNeutral(fadeTime)`——**带淡变时间的归零**，
    
  又一个"表情要回落、且回落要插值"的工程佐证。

## 8.3 学术侧：情绪衰减模型（本轮真正值钱的发现）

证据：Picard《Affective Computing》(1997)；TRIPLE ECA（ResearchGate）；EMIA（J. Intelligent Systems, 2015）；
  
SAGE 多智能体风险行为仿真；CSDN Fay × Live2D 集成实践。


- **Picard 衰减函数**：`Intensity(em, t) = Intensity(em, t₀) · e^(−b·t)`——情绪**不会**因为触发事件
    
  消失就消失，而是随时间**指数衰减**；b 为衰减率。TRIPLE、EMIA、多智能体论文全部引用它。
    
  EMIA 的离散形式：`EIₜ = EIₜ₋₁ · exp(−0.1 · d(e) · t)`。
- **正负情绪谁衰减快，学界有分歧**（EMIA 原文明说 unresolved）：多数观点 + Velasquez 调查
    
  = **正面情绪衰减快、负面情绪衰减慢**（忧伤挂脸比高兴挂脸更常见、也更容易读成"她在闹情绪"）。
    
  我们若做，取多数观点即可，但别当科学定论写死。
- 衰减率可挂人格（OCEAN 大五）：外向者正面情绪衰减更慢；神经质者负面情绪更缠——两篇论文方向
    
  还不一致，这一层只适合当**可调风味**。
- EMIA 还区分**情绪（秒~分钟级，指数衰减）与心境 mood（缓慢线性回归中性）**，情绪以约 10% 的
    
  势能喂给心境——两层结构，心境决定后续情绪的触发阈值（心情差时更容易不开心）。
- **我们现状的缺口**：`[emo:xxx]` 设定后目标**永远保持**，直到下一个标签进来——高兴会高兴一整晚。
    
  缺的正是衰减层。
- 工程侧同款佐证：Fay 集成文的「回落机制」——情绪表情保留 3~5s 后逐步回中性，**回中性同样要
    
  插值，不能硬切**（与我们插值层无缝衔接）。

## 8.4 落地建议

| 优先级  | 条目                   | 判断                                                                                                                                                                     |
| ---- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ⭐ 主推 | **情绪衰减回中性**          | 安定（`emoSteadyMs` 达标）后开始按 Picard 曲线向 calm 衰减，逐字段走既有插值；衰减率按情绪效价查表（正快负慢）。改动集中 params.js/pet.js，`emotion.decay` 开关 + verify 喂假时钟。同时让 proactive 的按情绪挑话术更可信（不会永远基于 8 小时前的情绪） |
| 备选 A | mood 心境层             | 情绪喂心境、心境影响触发阈值。等衰减层跑稳看效果，**先不做**                                                                                                                                       |
| 备选 B | 复合情绪混合（happy+sad 并存） | 官方 Cubism 5 / VTS 都支持，但我们 8 情绪是单选语义、LLM 打标签也只打一个，**不建议**                                                                                                               |

## 附：本轮证据路径

```
.research-tmp/refs/cubism-expression-motion.ts   官方表情运动源码（366 行，API 抓取）★
Live2D/CubismWebFramework@develop               src/motion/cubismexpressionmotion(.manager).ts
DenchiSoft/VTubeStudio wiki                      Interaction-between-Animations...（P0-P5 仲裁）
npm: vtube-studio-controller                     resetToNeutral(fadeTime) / smoothParameterTransitionBatch
Picard 1997 / TRIPLE ECA / EMIA 2015             情绪指数衰减 + 正负衰减率 + mood 两层
CSDN blog.csdn.net/weixin_29274969/164590413     Fay×Live2D：表情回落机制 + lerp 平滑（0.2-0.3 系数）
```

# 第 9 轮 · 主动搭话策略（2026-10-15）

背景：第 6/7 轮的防复读、免打扰时段、未回复退避、媒体播放中不插话，到 v0.2.0 都已落地。
  
本轮不再重复 Nexus / Desktop-pet / Open-LLM-VTuber，专门找**还没写进闸门的「什么时候值得开口」**。
  
**结论：值得搬的是 Cyrene-Agent 的主动搭话策略（纯函数闸门 + 四个由头 + 模型可以保持沉默）。
  
Live2DPet 的窗口停留记录可以看，先不搬；它的情绪槽和第二轮选表情与我们的参数级方案冲突。**

## 9.0 方法

- 仍走 **GitHub 官方 API**（`search/repositories` + `git/trees` + `contents` base64）。
    
  `raw.githubusercontent.com` 本机多次超时（情绪系统那份 300s 超时），改走 contents API 才拿到全文。
- ⚠️ `Playa-0v0/Cyrene-Agent` 已改名，API 回 **301**，真实仓库是 **`Playa-Cyrene/Cyrene-Agent`**
    
  （705★，2026-10-14 仍在推）。搜索引擎上的旧地址会指到改名前的链接。
- 证据在 `.research-tmp/refs/round9/`（已 gitignore）。

## 9.1 候选

| 项目                          | ★   | 推送         | 对口的位置                                                                                     | 结论                                                                  |
| --------------------------- | --- | ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Playa-Cyrene/Cyrene-Agent` | 705 | 2026-10-14 | `src/main/proactive/proactive-policy.ts` + `proactive-trigger.ts` + `proactive-prompt.ts` | ★ 本轮主参照。Electron + pixi-live2d-display，体量是整套 Agent，**只借主动搭话这三份纯函数** |
| `x380kkm/Live2DPet`         | 87  | 2026-06-22 | `emotion-system.js` / `audio-state-machine.js` / `enhance/memory-tracker.js`              | 窗口停留可参考；情绪槽与预制音频不搬                                                  |
| `Tacky7788/Project-elino`   | 8   | 2026-03    | `memory-vector.cjs` 等                                                                     | 向量记忆，第 7 轮已判定过重                                                     |
| `gameswu/NyaDeskPet`        | 18  | 2026-02    | Agent 插件                                                                                  | 第 7 轮已看过布局，本轮无新的可搬单点                                                |

同一次 `live2d desktop pet electron` 搜索（按更新排序，33 条）里其余仓库 star 为 0–9，未逐份读源码。

## 9.2 代码级可借鉴：Cyrene 主动搭话 ★

我们现在的搭话（`pet.js` `proactiveBlockedBy`）：闲置够久 + 情绪安定 + `quietHours` **23–8 整段闭嘴**

- 连续不理就停 + 媒体在播就延后。Cyrene 把「值不值得开口」拆成闸门和由头两层，都是纯函数。

### ① 闸门 `canStartProactiveGeneration`（`proactive-policy.ts`）

返回 `{ allowed, reason }`，调用方决定重试还是丢掉。我们缺、且**零新依赖**的几条：

| reason                                                                 | 判据                                                                    | 和我们的差别                                          |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------- |
| `screen_locked`                                                        | 锁屏                                                                    | 我们没有。Electron `powerMonitor` 的 `lock-screen` 即可 |
| `normal_quiet_period`                                                  | 正常对话结束后 **30 分钟**内不再主动开口（`NORMAL_QUIET_MS`）                           | 我们聊完仍按闲置分钟计，可能刚说完又来一句                           |
| `global_cooldown`                                                      | 两次主动之间至少 **2 小时**                                                     | 我们被闸门拦住是 2 秒重试；开口成功后主要靠闲置周期和未回复上限               |
| `night_inactive`                                                       | 22 点–8 点 **且** 闲置 ≥ 60 秒才闭嘴                                           | 我们是整段硬闭嘴。人还在键盘前时，他们允许一句轻声关心                     |
| `unanswered_limit`                                                     | 连续未回复 ≥ 2 直接停                                                         | 我们已有同类上限                                        |
| `followup_cooldown` / `followup_same_scene` / `followup_score_too_low` | 第一次没人理：再等 **6 小时**、必须换由头、评分 ≥ 85，才允许最后一次                              | 我们是「到上限就停」，没有「换个由头再试一次」                         |
| `stale_epoch`                                                          | 生成途中用户开口 → `proactiveEpoch += 1`，晚到的那句丢掉（`canCommitProactiveMessage`） | 我们没有「在途主动句作废」                                   |

`markUserActivity` 会把 `unansweredCount` 清零并推进 epoch，对得上我们的 `noteUserResponse()`。

### ② 由头 `proactive-trigger.ts`（60 秒扫一次，启动后先等 90 秒）

四个场景，各有冷却，评分低于 60 直接扔掉：

| sceneId            | 窗口 / 事件                                   | 基础分 | 冷却    |
| ------------------ | ----------------------------------------- | --- | ----- |
| `morning_greeting` | 7:00–10:30，离窗心越近分越高（`timeWindowFit` 0–15） | 52  | 23 小时 |
| `evening_checkin`  | 18:00–22:00                               | 44  | 8 小时  |
| `back_from_away`   | 上一拍闲置 ≥ 30 分钟，这一拍闲置 < 60 秒（人回来了）          | 68  | 4 小时  |
| `work_break`       | 连续活跃 ≥ 90 分钟（闲置 ≥ 60 秒就清掉这段计时）            | 56  | 3 小时  |

评分：`基础分 + 时间窗贴合 + 事件紧迫 + 沉默奖励(0–12) + 未回复惩罚(0 / −18 / −100)`，夹到 0–100。
  
`back_from_away` 的紧迫度 = 离开分钟数（封顶 20）；`work_break` 从 90 分钟起每多 30 分钟 +4（封顶 20）。
  
同优先级时按定义顺序稳定排序，`back_from_away` 的 priority 最高。

天气三个 sceneId（`weather_rain` / `weather_temperature_drop` / `weather_sunny`）只是占位，`getWeatherContext` 为空就不生成。**先不要接天气。**

`work_break` 只看「连续活跃多久」，不读窗口标题。这比 Live2DPet 的标题累计更适合我们的打扰尺度，
  
也能接到已有的 `powerMonitor.getSystemIdleTime()`。

### ③ 模型可以闭嘴（`proactive-prompt.ts`）

系统提示写死：没有自然的话就返回 silent；不要声称看过屏幕、检测过键鼠、调用过工具。
  
深夜仍在使用时另加一段：可以轻轻关心休息，不要说教，不要每次都提睡觉。
  
第一次未回复的跟进另加一段：不要责怪、催促、卖惨，也不要重复「在吗」。

模型只能返回两种 JSON（无 markdown）：

```json
{"decision":"send","text":"一句自然的话"}
{"decision":"silent","text":""}
```

`parseProactiveDecision`：非法 JSON、形状不对、空文本、超过 500 字 → `{ kind: "invalid" }`，调用方丢掉。
  
主动话和普通聊天**分两段历史**写进提示（各最多 16 条，带时间戳），避免自说自话污染主会话。

落地时闸门仍放 `proactiveBlockedBy()`，由头与评分做成纯函数，verify 喂假时钟（同 `verify-quiet-hours` / `verify-emotion-decay`）。
  
提示词里的「不许说破」补到现有 `PROACTIVE_MOOD_HINT`。

## 9.3 Live2DPet：可看、先不搬

证据：`x380kkm/Live2DPet` `main` 分支，contents API 抓下。

- **`enhance/memory-tracker.js`**：前台窗口标题按秒累计，5 分钟刷一次；每个标题留 `totalSec / lastSeen / dayCount / recentDays`，`recentDays` 只留 7 天，30 天没见过的标题整份删掉。这是「你在某个窗口停了多久」的轻量记法。窗口标题经常带文档名和聊天对象，**默认不该进提示词**。要做「写代码写了很久」优先用上一节的 `work_break`（不看标题）。
- **`emotion-system.js`**：情绪值每秒往上涨，悬停再加一半速率，满 100 才播一次表情/动作，时长 3–5 秒后回落；回复文本会再打**一次**模型，从模型自带的表情名里挑。和我们的 `[emo:]`、16 字段错峰、Picard 衰减回 calm 是两条路，换过去会拆掉规矩 28/31。
- **`audio-state-machine.js`**：偏好模式 `tts → default-audio → silent`，合成不可用就播预制短音频。我们 WinRT 失败已经逐句退回系统语音（规矩 33），中间不必再加一套素材。
- **`prompt-builder.js`**：`{{petName}}` / `{{userIdentity}}` 模板替换。我们的名字和人设已经走 `resolveName` / `resolvePersona`。
- 同仓库还有定时截屏 + VLM 关键帧（`screen-capture.js` / `vlm-extractor.js`）。和「桌宠闲聊」的范围不合，**不搬**。

## 9.4 明确不搬

- **Cyrene 整体**（2765 个文件：DMAE 记忆、QQ/微信/飞书投递、工具沙箱、Obsidian 同步）。只借 `src/main/proactive/` 这三份。
- **向量记忆**（elino 的 `memory-vector.cjs`，Cyrene 的 memory 目录）。第 7 轮结论不变。
- **第二轮 LLM 选表情名**、**情绪槽涨满再播 5 秒**、**预制语音片段**、**截屏 / VLM**。
- **天气主动搭话**：Cyrene 自己也还是空函数。

## 9.5 本轮空白

- Electron / Node 侧读 Windows GSMTC 的现成实现：本轮没再找到，第 6/7 轮结论不变。
- 参数级错峰插值：本轮对照的两家仍是表情名 / 动作名，第 8 轮结论不变。

## 附：本轮证据路径

```
.research-tmp/refs/round9/cyrene-proactive-policy.ts    闸门 + epoch + 未回复跟进   ★
.research-tmp/refs/round9/cyrene-proactive-trigger.ts   四场景评分与冷却            ★
.research-tmp/refs/round9/cyrene-proactive-prompt.ts    send/silent JSON + 不许说破 ★
.research-tmp/refs/round9/live2d-emotion.js             情绪槽 + 第二轮选表情（反面）
.research-tmp/refs/round9/live2d-audio-sm.js            tts → 预制音频 → 静音
.research-tmp/refs/round9/live2d-memory.js              窗口标题停留秒数
.research-tmp/refs/round9/live2d-prompt-builder.js      模板变量人设
Playa-Cyrene/Cyrene-Agent@master  src/main/proactive/{proactive-policy,proactive-trigger,proactive-prompt}.ts
x380kkm/Live2DPet@main            src/core/{emotion-system,audio-state-machine,prompt-builder}.js
                                  src/core/enhance/memory-tracker.js
```

# 第 10 轮 · 自家 3D 版对照（2026-10-15）

背景：用户问 `E:/UnityProjects` 里有什么可借鉴的。那里是**同一产品的 3D 版**
  
（`ayan-3d`，Unity 2022.3 + VRM）及其 M1–M6 构建验证基建 —— 不是第三方项目，
  
是自家的另一半，而且它把 2D 版下一步要走的路提前趟了一截。

## 10.1 四块积木（`Assets/Scripts/Runtime/`，全部 2026-10-15 新写）

| 文件                   | 行数   | 内容                                                                                                                                        | 与 2D 版的关系                                                                                                                             |
| -------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `PetMood.cs`         | 890  | **四条漂移轴**（能量 / 社交渴望 / 效价 / 困倦），每分钟速率表，越阈值才触发表情；只调制呼吸/摇摆幅度，**绝不写姿势通道、永不碰 blink 键**                                                         | 就是 2D 第 8 轮「备选 A mood 心境层」的完整设计+实现。量纲坑已标：参考实现是 0–100 尺度，归一到 [0,1] 后常数**不能照抄**（差 100 倍）                                                |
| `PetRelationship.cs` | ~400 | 好感轴：边际递减 + 最小可见增量 + 日涨幅上限 + 慢衰减 + MaxTierReached 永不回退                                                                                     | 2D 完全没有。设计出处四份真实源码（VPet `Likability` / Nexus `relationshipTracker` / dg-man / Mochi），取舍逐条注明                                           |
| `PetRhythm.cs`       | ~300 | 24 小时活跃槽学习（学作息，接替静态 quietHours）                                                                                                           | 🔴 参考实现（Nexus `rhythmLearner.ts`）逮到**真 bug**：周衰减分支写在 `elapsed < 7 天` 早退之后几乎不可达，实际是"隔周整份重置"；照抄前必须修。陈旧重置还把 Total 一起清零（Nexus 保留 → 全天假活跃） |
| `PetFocusSensor.cs`  | ~300 | 全屏/游戏静默：**SHQueryUserNotificationState 先问系统**（QUNS_BUSY=2 / D3D=3 / PRESENTATION_MODE=4 / NOT_PRESENT=1）、矩形兜底、rcMonitor 口径、进入零延迟/退出 4s 迟滞 | 直接回答 2D 的「Win11 XAML 岛误判全屏」待观察项（见 10.3）                                                                                               |

共同戒律（对 2D 移植友好）：**纯逻辑、零时钟（时间由调用方注入）、自带持久化清洗** ——
  
意味着从 C# 移植到 2D 版的 JS 几乎是直译，不碰 Unity API。

## 10.2 状态与验证方法论

- **PetMood 已接入** 3D 主循环（AyanRuntime 调制点）；其余三块是"积木"，等 M6-C 验证落地再接线。
- M6-C 验证当前 **INCOMPLETE**（19 条声明全部"证据不足"，多臂探针未跑完）——3D 版自己也还没验收。
- 值得偷师：**验证侧独立写解析解**（`merge_m6c.py` 的 `offline_integrate` 与生产代码不是同一份实现），
    
  生产代码悄悄改了漂移常量而没人动设计文档时会立刻炸出来。
- 好感轴设计共识（四个参考同时指向）：**永不惩罚性状态**（Petz 1997 式"离家出走"被
    
  2026 年的三个项目同时否定）；解锁过的表现力不收回（Mochi）；衰减要慢（Nexus 形状 × 1/5）。

## 10.3 已落地到 2D 版：fullscreen.js 的 QUNS + explorer 排除

照 PetFocusSensor 的论证给 `live2d-pet/src/main/fullscreen.js` 补了两道矩形之外的证据：

- **采样**：常驻 PS 脚本加 `SHQueryUserNotificationState`（sample 新增 `q`）+ 前台进程名（`n`）。
- **判定**：`q∈{2,3,4}` → 直接全屏（矩形量不到的演示模式/DPI 错位也兜得住）；`q==1`（锁屏/屏保）
    
  → 明确不算（why 标 `quns:not-present`，将来锁屏闸门可吃）；其余态度矩形才有发言权
    
  （无边框窗口游戏和全屏 UWP 的 QUNS 不保证 BUSY，**矩形兜底不能撤**）。
- **explorer.exe 宿主一票否决**：Win11 的任务栏/小组件/开始菜单宿主都是 explorer 里的
    
  XAML 岛窗口，矩形能盖满整屏（实测误判过全屏）；但 explorer 进程永远不可能是全屏应用 ——
    
  按进程名排除比猜类名稳。类名排除表同时补了 `XamlExplorerHostIslandWindow`。
- 排除顺序锁死：self / shell 类 在 QUNS 与 explorer 判定**之前**（输入自相矛盾时宁可漏判，
    
  死锁豁口不许重开）。回归 `debug/verify-quiet.js` 新增 1b 节（18 项断言）。

## 10.4 对 2D 版的移植路线（未做，按优先级）

1. **mood 层落地时直接拿 PetMood 当蓝本**：速率表、阈值、三条边界（只调制不写姿势通道 /
     
   永不碰 blink / 开关语义不变）+ 量纲换算的教训。等 3D 的 M6-C 验证报告出来再动手。
2. **第 9 轮第一档的「锁屏闸门」**：`quns:not-present` 已在样本里，接 `proactiveBlockedBy` 即可。
3. **PetRhythm 学习作息**：先在 3D 版验证周衰减修复后的行为，2D 版照抄修过的版本。
4. **PetRelationship 好感轴**：2D 版要不要做是新决策；设计文档已现成（含四份出处的取舍理由）。

## 10.5 不搬的

- TransparentWindow / WindowHitTest / NativeContextMenu 等 Unity 侧窗口功夫 ——
    
  2D 版 Electron 自己的方案已验证过，且两边窗口体系不同（D3D vs Chromium 合成器）。
- 3D 版的验证基建（m6-tools 探针群）—— 思路可学（独立解析解），工具本身绑 Unity 工程。

## 附：本轮证据路径

```
E:/UnityProjects/ayan-3d/Assets/Scripts/Runtime/{PetMood,PetRelationship,PetRhythm,PetFocusSensor}.cs ★
E:/UnityProjects/m6-run/_dryrun/M6-C-验证汇总.md                      19 条声明全 INCOMPLETE 的现场
E:/UnityProjects/ayan-3d/README.md                                   Library 死锁坑（工程不能搬回工作区）
2D 版同日落地：src/main/fullscreen.js（QUNS + explorer 排除）+ debug/verify-quiet.js 1b 节
```


---

# 第 11 轮：sjmsltx/deepseek-desktop-pet + dsh-pet 族（2026-10-22）

四个候选来源逐一实测（GitHub 走官方 API 拉 README/文档原文，文章抓正文）：
  
sjmsltx/deepseek-desktop-pet（高价值）· CSDN dsh-whale-pet（一个点子）·
  
nanonocturne-altago/DeepSeek-Pet（低）· 知乎 dsh-pet 介绍文（低）。

## 11.1 sjmsltx/deepseek-desktop-pet（PySide6 + DeepSeek，MIT，活跃）

定位：Windows 桌面 AI 陪伴助手——双角色（Flash/Pro）、长期记忆、工具调用、
  
主动关心、好感度进度、15 个小游戏、86 设计令牌主题系统、双语 UI。
  
**与本项目的功能重叠度是历轮最高的**，值得逐块对照。

### A. `docs/live2d_pipeline.md` —— 直接命中自制模型计划（docs/custom-model-plan.md）

他们"画图 → Live2D"的完整流程，与我们方案交叉验证出四个判断：

1. **绑定无法全自动**：他们纯手工在 Cubism Editor 绑一个简单半身模型 1~2 小时；
     
   我们走 psd2live 自动绑定 + 人工精修，路线互补互证。
2. **Seedream 生图提示词模板可抄**：赛璐璐风格 / 纯白背景 / 边缘干净利落 /
     
   正脸微侧 / "close-up portrait, upper body" 兜底话术 —— 比我们委托书里的
     
   描述更具体，直接进自制模型的生图/委托环节。
3. 🔴 **反向警告：脸占比 ≥40% 才适合 Live2D** —— 他们明确写"全身 Q 版不适合，
     
   脸太小绑定后动画效果差"。与桌宠"全身+走路"需求天然冲突。
     
   解法 = hiyori/Miara 式**真人比例全身**（脸小但有腿）。
     
   → 委托书必须写"真人比例、不要二头身"，否则情绪系统的脸没得做。
4. **廉价兜底路线**：多帧表情立绘（闭眼/张嘴/侧脸各一张）+ 程序化局部替换轮播，
     
   零建模成本 —— 自制模型的降级方案，候选记录。

### B. 长期记忆架构（我们真实的功能缺口）

BM25 检索 + 自动事实抽取 + LLM 重排序三段式。现状：我们只有
  
chat-history.json 平铺，量大了迟早塞不下上下文。**列为 mood 层之后的排期候选**。

### C. 好感度系统 + 双角色不同人格

对应我们 Miara 第二角色 + 3D 版 PetRelationship 积木，实现细节可对照
  
（好感进度面板、随好感递减的重聚增幅——3D 版 M6-D 已有同款）。

### D. 工具调用（天气/待办/PowerShell/MCP/插件系统）

方向参考，**暂不跟进**——范围爆炸，且与本产品"陪伴优先"的定位有张力。

## 11.2 dsh-whale-pet（CSDN 文，DSH 插件）—— 一个点子

**事件驱动的工作状态感知**：监听宿主 turn/start / tool/call / todo/write /
  
approval/asked 事件，任务完成 → 跳跃+纸屑+琶音+语音庆祝；出错 → 安慰；
  
等审批 → 提示。我们有媒体感知（在放视频闭嘴）但**没有正向工作事件反应**。
  
"你跑测试全绿了她替你高兴"—— 与 mood 层很配的交互层，候选记录。
  
技术点：edge-tts 构建期预合成 49 条台词内嵌（离线播放、不怕沙箱 TTS 哑）。

## 11.3 dsh-pet 族（GitHub 两个 + 知乎文）—— 不采用

路线是**预渲染 webm 动画链**（AI 生成绿幕视频 → 抠像 → 透明 webm →
  
概率切换播放），不是程序化参数驱动。漫游/贴边/拖拽/打断保护我们全有且更细
  
（代际令牌/摸头 A-B-C/错峰插值）。余额记账/汉堡菜单/Safari HEVC 兼容是
  
DSH 宿主特有。97 套动画的 AI 提示词库开源是其真正亮点，但路线不同不搬。

## 11.4 结论与排期影响

- 追加到排期候选：**长期记忆三段式**（mood 层之后）、**工作事件正向反应**（配 mood 层）。
- 委托书补一条：**真人比例、不要二头身**（教训源见 11.1-A3）。
- 工具调用/小游戏/主题系统：不跟进。

## 11.5 worm128/AI-YinMei（1027★，Python，BSD-2）—— 低，一个设计点

定位是一站式 AI 直播平台（弹幕聚合/抽奖/积分/NSFW），桌宠只是九个输入渠道之一；
  
Live2D 走 VTube Studio 外部应用，非内嵌 runtime。**完整版闭源**（意图分析/声纹/
  
扩散思维都在 3.0-Pre 闭源版，开源版 1.8.1 无后台），私域运营型项目，代码不搬。

宣称卖点逐个验证：

- **AEC+VAD+声纹防自触发** → 查证：我们已覆盖（recorder.js:88 `echoCancellation:
  true, noiseSuppression: true`；VAD 只在松手判底噪、无连续监听，自触发面小）。无需动。
- 关键字触发表情 → 我们 [emo:] 标签直控 16 参数，更深，不搬。
- 意图+情感本地 10ms 分类（多头注意力自训）→ 对我们过度设计，不搬。
- LLM 工具控制人物移动/旋转 → 范围爆炸，不跟进。

**唯一记走的点**：长期记忆的「时间代词唤醒」——根据"上次/昨天/上周"等时间
  
代词选择唤醒哪个时间范围的记忆，且选择性唤醒（不每次全量召回、不拖慢主流程）。
  
并入 11.4 的长期记忆候选项（BM25 三段式 + 时间代词路由）。

## 11.6 PC2005-cloud/dsh-pet 原版（3339★，TypeScript，MIT，日更）—— 🟡 中高，一个功能候选 + 两个小点

之前 11.3 从知乎文判它"预渲染动画链、路线不同"，看了原版 README 全貌后**上调**：
  
它是三件套（提示词配方 → 素材生成链 → 插件），工程完成度和活跃度远超同族整合版。
  
动画链路线依然不搬（我们程序化参数驱动更深），但有几样真东西：

### A. 甩抛物理（throw physics）—— 我们的真实功能空白 🔴

拖拽过阻尼弹簧跟手 → 甩出即抛物线飞行 → 屏幕边缘反弹 → 落地摩擦停稳 + Q 弹。
  
**我们现状**：拖→松手→贴边（motion.js onUserDragEnd 只做状态收尾，无速度概念）。
  
已查证：代码里没有 throw/velocity/bounce/spring 任何一处。
  
他们的实现是**纯函数物理与挤压曲线**（`src/shared/physics.ts`，MIT），两端
  
（浏览器/桌面）共用——与我们"纯逻辑可单测"的戒律同款，**可移植**。
  
⚠️ 移植时要过的关：① 规矩 6（自动移动不许落盘窗口位置/须 cancelMoveAnim）；
  
② 与贴边 snapGuard 的先后关系；③ 全屏静默期间甩抛要不要拦。
  
列为功能候选（排在 mood 层之后的交互层）。

### B. 两个小点

- **点击 Q 弹挤压（squash & stretch）**：点击回应 + 落地 Q 弹共用一条挤压曲线。
    
  Live2D 侧可用模型 scale 变换做，是廉价的"juice"。候选记录。
- **`prefers-reduced-motion` 无障碍**：减少动效时跳过 Q 弹与淡入。一行开关的事，
    
  值得抄。候选记录。

### C. 看过但不搬的

- **对外 HTTP/Cordis API**（别的插件驱动桌宠/读状态）：扩展性模式好看，但我们
    
  是单机应用没有插件生态，无消费方。
- **多开同屏 + pet pack 换种类**：与"单角色陪伴"产品定位相反。
- **档位候选数组轮换避免连播同段**：聊天侧已有复读护栏（规矩 29），动画侧
    
  keepLoopGroups 已覆盖核心场景。
- **素材生成链**（豆包生成绿幕视频 → HSV/PR 抠像 → 透明 webm）：自制模型
    
  计划的"多帧立绘廉价兜底"对应物，已在 11.1-A4 记录，路线一致不重复记。

## 11.7 LYiHub/pub-local-jarvis（518★，Python+C+++Electron，MIT）—— 🟡 低-中，方向标记

定位：**本地多模态持续感知**桌宠——MiniCPM-o 4.5 GGUF（LLM+视觉+音频），
  
约每秒一帧画面 + 最近一秒系统音频，模型持续在 `LISTEN`（继续观察）与
  
`SPEAK`（输出一句**有画面/声音依据**的短评）之间做选择。Electron 前端 +
  
FastAPI 后端 + C++20 原生采集（DXGI/WASAPI）。

代码不搬（本地 VLM 持续推理与我们的轻量理念相反，栈差三个语言），但作为
  
**环境感知型主动搭话的方向标记**，四条纪律值得记：

1. **「有证据才开口」**：主动文本必须有当前画面或声音依据，不说没话找话的
     
   话——我们的 proactive 已注入媒体状态，可在人设里补这条纪律（不说
     
   "需要我帮你……"这类超出能力边界的话术，他们明文禁了）。
2. **时机由模型/证据决定，不是定时器**：我们现在是 idle 定时器 + 四闸门 +
     
   媒体感知；他们是无定时器、模型自己等"真正需要介入"的时刻。若未来加
     
   屏幕感知，这是成熟范式。
3. **去重 + 场景稳定判定**：不因短暂画面变化反复切换模式、频繁弹出——
     
   对照我们的复读护栏（规矩 29）：聊天侧已有，"环境状态抖动"维度暂无感知源。
4. **双上下文隔离**：结构化感知（场景/课程/记忆）与全双工对话各自独立上下文，
     
   主动气泡与用户对话框不混流——与我们 proactive hint 注入位置的设计可对照。

另：隐私模式（双击暂停感知）符合我们规矩 24 的精神，将来若加感知类功能照此办理。

## 11.8 SlimeBoyOwO/LingChat（2384★，Rust，日更）—— 🟡 中，点子多但 🔴 AGPL 不能碰代码

定位：AI-Galgame 沉浸式聊天软件（带桌宠/日程/剧情模块）。功能密度很高，
  
与我们愿景重叠面大：永久记忆独立存档、情绪识别、视觉感受主动关心、
  
服装切换、摸摸互动、表情随情绪、多角色羁绊、番茄钟提醒。

**🔴 License = AGPL-3.0（传染）**：一行代码都不能搬进我们项目（MIT 不兼容
  
AGPL），只能记设计点。他们自训的 18 种短句情绪模型（Emotion-Model-Trainer）
  
也是独立仓库，同样先查 license 再看。

值得记的四个点：

1. **「主动窥屏」走云 VLM 而非本地**：通义千问视觉 API（默认赠额对本项目
     
   够用），聊天里说"看桌面"触发；配了主动对话后 AI 有主动观察能力。
     
   与 11.7 jarvis（本地 MiniCPM 持续感知）构成同一方向的两条实现路径：
     
   **云 VLM 按需看（便宜、省资源）vs 本地 VLM 持续看（隐私、零成本）**。
     
   若我们做环境感知，按需云 VLM 与轻量理念更合。
2. **情绪识别用独立小模型**（18 类短句分类，自训）：对照我们的 [emo:] 标签
     
   方案——LLM 顺带出标签零成本，独立模型更快更稳但要维护。**不换**，
     
   但"LLM 标签失灵时的兜底分类器"是备选思路。
3. **每个存档独立永久记忆**：不同对话风格各自一套记忆——对应我们未来
     
   多角色（hiyori/Miara）各自的 chat-history，**存档按角色分文件**这点
     
   做多角色时要照办。
4. **服装切换**：对应 PartOpacity 换贴图/部件显隐，自制模型的增值功能点
     
   （咱们自有模型无授权限制，可以做换装 DLC —— Steam 付费点）。

## 11.9 Zao-chen/ZcChat（566★，C++/Qt，GPL-3.0）—— 🟡 低-中，多帧立绘路线的产品级实证

定位：**类 Galgame 立绘**AI 桌宠（多帧 PNG 立绘切换，非 Live2D），LLM + Letta 长期
  
记忆 + VITS 语音 + 能量阈值 VAD。GPL-3.0 传染，**代码不碰**，只记点子。

### A. 「多帧立绘」降级路线的完整产品实证（交叉验证 11.1-A4）

作者在 FAQ「为什么不使用 Live2d」里明说立绘路线的动机：**表情动作可以更多 +
  
角色制作成本更低**。配套有角色制作文档（wiki）+ 讨论区现成角色数据生态。
  
这正是 sjmsltx 11.1-A4「多帧表情立绘 + 程序化局部替换」和 dsh-pet 素材链的
  
同一方向——现在有了三份独立证据：**廉价角色路线是真实可行的产品形态**。
  
对咱们的意义不变：自制模型的降级兜底（真人比例 Live2D 为主、立绘轮播为备）。

### B. Letta（MemGPT）长期记忆 —— 第三条路径入池

长期记忆候选至此三条路径：

1. 自研三段式（BM25 检索 + 事实抽取 + LLM 重排，sjmsltx 11.1-B）
2. 时间代词路由（AI-YinMei 11.5）
3. **外挂 Letta/MemGPT**（ZcChat：开箱即用、支持纯本地部署，但引入常驻
     
   Python 服务，与轻量单机理念有张力——若选它需评估体积与延迟）

ZcChat 还宣称记忆能「发展拓展性格和个性」= 记忆回写人设，与 3D 版
  
PetRelationship 的思路同族。

### C. 其余看过不搬的

- **能量阈值 VAD + 语音唤醒/打断**：README 自述「VAD 算法较为简单、对环境
    
  要求较高」——咱们 audio.js 的 VAD + 打断链路（规矩 32）更深，不搬。
- **电脑操控接口**（提示词给 LLM 开系统权限）：范围爆炸，同 11.1-D 不跟进。
- **LLM 格式漂移 FAQ**（「对话不久后出现格式错误」）：他们靠提示词 + 命令语气
    
  硬扛；咱们 llm.js 三级清洗（规矩 29）是工程化解法，互证咱路线更稳。

## 11.10 THE-abeedoo/virtual_maid（31★，Python，2025-08 停更，自定义 license）—— ⚪ 低，无新点子

小体量个人项目：多帧图片动画（`pr/` 文件夹逐场景配置缩放/速度/循环）+ LLM 对话

- TTS + Flask Web 设置页（localhost:5000）。逐项对照后无值得记走的设计：
- 动画 = 多帧立绘路线的又一例（第四份证据，但 11.9 ZcChat 的产品级实证已足够，
    
  不重复展开）。
- **LLM 自动生成并执行 Python 代码**：范围爆炸，同 11.1-D 不跟进；且这是
    
  安全雷区（提示词注入 = 任意代码执行）。
- Flask 设置页 / Alt+D 全局快捷键 / 背景故事 JSON：咱们分别有托盘原生菜单、
    
  右键+直接输入、persona/personaParts（规矩 10），都更深。
- 停更一年多、非标准 license、无测试 —— 工程质量无可借鉴。

## 11.11 lokicorvus/crosspet（275★，C#，日更，代码 MIT/立绘 CC BY-NC-SA）—— 🟡 中-高，工作状态感知的产品级范本

定位：「跨 AI 桌宠」——跟着你正在用的 AI 换形象（Claude/GPT/DeepSeek/Gemini/GLM/Qwen
  
五角色），**AI 干什么活她就做什么动作**（多帧立绘路线）。产品完成度和细节密度
  
是本轮桌宠类里最高的，且**昨天还在提交**。

### A. 🔴 WorkBuddy 钩子情报（对本项目直接可用）

CrossPet 给 WorkBuddy 做了接入，我们拿到了**宿主自己的钩子事件全表**
  
（`integrations/workbuddy/hooks.json`，Claude Code 同款格式，写进
  
`~/.workbuddy` 的 settings.json，完全退出重启生效）：

```
UserPromptSubmit / PreToolUse / PostToolUse / PostToolUseFailure /
Notification(matcher: permission_prompt|elicitation_dialog|agent_needs_input) /
Stop / SubagentStart / SubagentStop / PreCompact
```

含义：11.2 记的「工作事件正向反应」候选**技术上零障碍**——Ayan 可以挂同款
  
钩子，把事件写本地文件/管道，主进程读到后触发表情+台词。事件表连
  
「等你回答」（Notification 三 matcher）都有，鲸鱼娘的点子在这有了完整落地路径。
  
⚠️ 注意与 CrossPet 共存问题：同一钩子事件可挂多个 hook，但装了它会多一份
  
python3 调用，文档明说钩子有 5s timeout。

### B. 状态→动作映射表（产品级完整分类学）

思考/读文件/写代码/跑命令/上网查资料/画图/派子任务/出错/完成/**等你回答**/
  
压缩上下文（往小箱子硬塞）/大活完成（一轮 ≥8 次工具 → 戴皇冠得意）。
  
外加**多对话并行**（每对话一张小卡片，干完打勾、出错变红、等回答会跳，三个
  
以上崩溃）。这张表就是工作事件反应功能的现成设计蓝图。

### C. 甩-红温状态机（与 11.6 甩抛物理互补）

按住快速左右甩 → 被甩晕 → 累进愤怒（不耐烦→鼓脸→红温冒蒸汽→背过身赌气）
  
→ 摸摸头才哄好；干活时被甩会晕着抱怨接着干，干完不庆祝直接算账。
  
dsh-pet 给的是**物理**（抛物线/反弹），这个给的是**情绪反馈**（甩的语义），
  
两者可叠加成一个完整交互。

### D. 其余记走的小件

- **六时段打招呼**（早/午/下午/晚/深夜/凌晨各一套动作台词）+ **节日换装**
    
  （8 个节日当天换装）——廉价 juice，配 mood 层。
- 全屏自动隐藏**分屏判定**（只看它所在那块屏）、**透明区域点击穿透**、
    
  显示层级「跟着 AI」（只在用 AI 时浮顶）、新版头顶「多了 N 个新功能」提示、
    
  反馈附运行状态+接入诊断（不含对话密钥）——产品细节都可对照学习。
- 双 AI 同框彩蛋（DeepSeek/GLM 互相上门捣乱）——多角色（hiyori/Miara）时代
    
  的交互灵感。
- 授权结构值得学：**代码 MIT / 立绘 CC BY-NC-SA 分离**，角色生态（讨论区
    
  现成角色数据）+ 换装皮肤做差异化。

### E. 不搬的

- 多帧立绘路线本身（38~45 张/皮肤的手绘成本，咱们 Live2D 程序化更深）。
- 「跟着 AI 换角色」产品定位（咱们是单角色陪伴，反向）。
- 额度/余额显示（碰凭据，明确不碰是对的）。

## 11.12 Zao-chen/ZcChat2（120★，C++，GPL-3.0，2026-08 更新）—— 🟡 低-中，11.9 的续作动态

ZcChat 重制版（早期开发阶段）。GPL-3.0 传染不碰代码，只记两条对候选池的更新：

### A. 长期记忆路线变化：Letta → 自研记忆压缩

1.8.1 用 Letta（11.9-B 路径③），2.0 改为**自研「记忆存储 + 压缩」**（开发进度
  
表里"长期记忆压缩机制"还是未勾选项）。作者用脚投票弃 Letta 是个信号——
  
外挂常驻服务的体积/复杂度成本在轻量桌宠场景不划算，**路径①自研轻量方案
  
的优先级可以上调**。压缩式记忆（旧对话摘要归档）与 sjmsltx 的 BM25 检索
  
可组合：近期原文 + 远期摘要双层。

### B. 轻量化成绩单：后台内存 40MB → 8MB

多帧立绘路线的内存下限证明（无 runtime、无 WebGL）。咱们 Live2D 常驻 ~657MB
  
（纹理 1024 后），是路线本质差异；对照价值：如果上 Steam，配置下限用户
  
（核显办公本）的内存占用是可以宣传的指标。

### C. 其余看过不记的

- **动画/粒子插件化 + 统一资产格式**（为手机端准备）：扩展性模式好看，
    
  但咱们模型=数据档案（profiles/）已覆盖，无插件生态需求。
- 系统级操作（给桌宠操作电脑）：同 11.1-D/11.10 安全雷区，不跟进。
- 多模态（开发中）：等它落地再说，方向与 11.7/11.8 环境感知候选重合。

## 11.13 JianguSheng/yuns-desktop-pet（141★，JS/Electron，MIT，2025-12 停更）—— 🟡 低-中，一个工程细节

同技术栈同 license（理论上能搬代码），但桌宠本体是**一张静态柴犬图片** +
  
独立对话窗——无动画、无 Live2D、无情绪系统，架构无可借鉴。多模型 10+
  
提供商接入与 MCP 工具调用是它的主体（后者同 11.1-D 不跟进）。

**记走一个工程细节**：视觉分析（一键截屏发给 VLM）功能里写了
  
「**自动隐藏窗口后截屏，确保截图干净**」——截屏前把桌宠自己的窗口藏掉，
  
否则截到的画面里带着自己的气泡/立绘。对咱们环境感知候选（11.7/11.8 记的
  
按需云 VLM 看桌面）是必做的坑位：截屏自隐藏 + 截完恢复，且期间要暂停
  
渲染层动画（或用 hide 而非 move，避免窗口位置状态被污染——规矩 6）。

## 11.14 bleeeet/TermiPet（85★，Swift/macOS，Apache-2.0，月更）—— 🟡 低-中，钩子传输架构的第三方案

macOS 终端桌宠（面向 Claude Code/终端用户）：状态卡片 + 快捷命令面板 + AI 用量
  
统计 + 宠物聊天。工作状态感知的**第三个产品级实现**（鲸鱼娘 11.2 → crosspet
  
11.11 → TermiPet），状态集与 crosspet 高度重合（思考/工具调用/等授权/压缩
  
上下文/完成）。

**记走一个架构决策**：它的 Claude Code Hook 传输走 **hook 脚本 POST 到
  
`127.0.0.1` 本地 HTTP 服务**（TermiPet 自己监听），「不需要外部服务器参与」。
  
对照 crosspet 的方案（每事件 spawn 一次 python3）。对 Ayan（Electron 主进程
  
天然能起 http.Server 或 net.Server）**回环 HTTP/管道是更合适的传输**：

- 比每事件冷启动 python 少一个进程开销与超时窗口；
- hook 侧脚本可以退化成一行 `curl -s 127.0.0.1:port -d @-`（Windows 有
    
  curl.exe，10/11 自带）——安装器只需往 settings.json 追加一条。


**安装纪律再证**：改 `~/.claude/settings.json` 前先备份 `.bak`、卸载恢复、
  
装完提示重启 claude 进程——与 crosspet「只添加不改原有配置」同款纪律，
  
咱们将来挂 WorkBuddy 钩子照此办理（11.11-A）。

其余不搬：终端识别/快捷命令面板/番茄钟（功能定位是「工作流入口」非陪伴）、
  
AI 用量统计（同 11.11-E 不碰凭据）、多语言皮肤。

## 11.15 WINDGAND/Bailin（61★，TypeScript/Electron，MIT，月更）—— 🟡 中，安全与造人两条记走

「60 秒造人，请上桌面」：完全本地开源 Windows AI 角色伴侣——**深度蒸馏造角色**
  
（6 Agent 调研 + 心智框架提炼 + 质量自检，5~8 分钟）+ 像素桌宠 + 视角型对话 +
  
本地 SQLite 记忆。产品定位「用 ta 的视角看你的问题」，非 cosplay。

### A. 🔴 DPAPI 加密 API Key —— 咱们的真实改进项（已查证）

Bailin：Key 用 **Windows DPAPI 加密、渲染进程不接触明文**。已查证咱们现状：
  
`apiKey` **明文存在 config.json**（`config.js:62`，IPC 出去才打码 `***`，
  
`main.js:2006`）——任何能读 `%APPDATA%/live2d-pet/` 的进程都能偷走。
  
修法现成：Electron `safeStorage` API（底层就是 DPAPI），落盘存
  
`encryptedString`，读时 `decryptString`，主进程解密后只在内存传给 llm.js。
  
兼容坑：换机器/重装后 DPAPI 解不开 → 需「解密失败回退明文并提示重填」路径。
  
**列入排期候选（低工作量、高价值）**。

### B. 「视角蒸馏」造人法 —— 人设工程的上层范式

不塞常用台词（「越聊越像劣质 cosplay」），蒸馏**思维骨架**：心智模型（看世界
  
的尺子）/ 决策启发式（岔路口习惯）/ 表达 DNA（节奏、标志性短语、回避话题）/
  
内在张力（矛盾与未解处）。对咱们的意义：persona/personaParts（规矩 10）之上
  
如果做「角色工坊」或 Miara 御姐人设调校，这是比台词堆砌高级的模板结构；
  
受 nuwa-skill「造人术」启发、已产品化，可对照其 starter 结构。

### C. 其余看过不记的

- 智能截图 whisper + 独立气泡窗（环境感知变体，候选池已够多：11.7/11.8/11.13）
- 本地 SQLite 记忆 + 用户画像自动学习（长期记忆候选池已三路径）
- 透明区点击穿透（11.11-D 已记）、更新引导手动下载（咱们有自动更新，更优）

## 11.16 X-T-E-R/OpenPet（57★，TypeScript/Tauri，GPL-3.0，2026-05 停更）—— 🟡 低-中，事件 API 设计第四案

定位反转的桌宠：不是「宠物+AI」，而是「**给 Agent 用的桌宠运行时**」——透明
  
置顶窗 + 可导入宠物包 + 本地控制 API，让 Codex/OpenClaw 等 agent 通过
  
CLI/MCP/HTTP 显示工作状态。GPL-3.0 不碰代码。

**记走两条**：

### A. 六事件模型 + TTL —— 工作事件反应的最精简设计

事件集：`thinking / tool-running / reviewing / success / failure / attention`
  
（attention = 等用户回应，reviewing 是四案里独有的）。**每事件带 `ttlMs`**
  
（默认 4s 自动过期）——比状态机更简单的健壮设计：agent 崩了没发"结束"事件，
  
状态也不会卡死，TTL 到了自己回 idle。对咱们将来挂钩子的事件层直接可抄
  
（hook 侧失败 = 状态卡死的兜底，对应规矩 16 的代际令牌思路的轻量版）。

### B. 传输路线三案对照完整（工作事件候选的技术选型定稿参考）

| 方案              | 实现                  | 代表             | 特点                                                      |
| --------------- | ------------------- | -------------- | ------------------------------------------------------- |
| 每事件 spawn 进程    | hook 配 python3 脚本   | crosspet 11.11 | 无常驻服务但有冷启动开销+超时窗口                                       |
| hook → 回环 HTTP  | hook POST 127.0.0.1 | TermiPet 11.14 | 零依赖 hook 侧，需桌宠常驻监听                                      |
| **直接 HTTP API** | agent/CLI 主动 POST   | **OpenPet**    | 端口 17321，`/api/event /api/say /api/action`；桌宠是被动 server |

对 Ayan：**B/C 合流**——Electron 主进程起 http.Server，hook（一行 curl）和
  
agent 直调共用同一 API；TTL 当事件语义的一部分。

其余不搬：宠物包生态（pet.json + spritesheet.webp 精灵图集 + Petdex 网站导入，
  
多帧立绘路线的标准化尝试，咱们 Live2D + profiles/ 已覆盖）、MCP bridge
  
（无插件生态需求）。

## 11.17 TopSea/Alive（94★，Tauri+Vue，已闭源，2026-04 停更）—— ⚪ 低，两条对照记录

跨平台 AI 桌宠（Tauri+Vue），**代码已闭源**（README 自述"项目代码不再开源，
  
已开源的代码不再维护"，仓库只剩 README/assets/models/docs）。无 license 声明，
  
无可搬内容。两条对照记录：

1. **「切换桌宠模型时有概率闪退」修复（v1.2.0）**——同类产品也踩过模型切换
     
   竞态（咱们的双模型 bug 嫌疑同族：底座/首启竞态）。可惜修复代码已闭源，
     
   无法对照修法；但证实**模型加载竞态是同类产品共通 bug**，不是咱们独有的
     
   实现缺陷。v1.2.0 还有"文本情绪反馈（表情动作更丰富）"，与咱们 [emo:]
     
   标签同思路。
2. **路线变化的反面印证**：v0.0.3（最后一个 Live2D 版）之后放弃 Live2D，转向
     
   原神模型（models/ 目录全是玩家提取的角色模型 zip，版权灰色），最后闭源。
     
   Live2D 生态的贫乏（商用全身模型难找）把小项目推向灰色素材 → 合规压力 →
     
   闭源，这条路径反面印证咱们**官方授权模型（hiyori/Miara）+ 合规发布**路线
     
   的稳健；也说明"自制模型计划"（custom-model-plan.md）瞄准的正是这个空档。

免责声明结构（模型不属于软件/展示效果用户自担）= 灰色路线的标准自我保护，
  
咱们不需要学。

## 11.18 MARK42IRPC/FlyingSnowVelvet-Aemeath（67★，Python/Qt，活跃，双许可）—— 🟡 低，分类存档

**离线优先**多功能 AI 桌宠（`LTS1.0.7pre7`，2026-10 活跃）：事件驱动对象系统
  
（音响/雪豹/沙发/摩托等可摆放对象）+ AI 伴聊 + 本地 ONNX TTS + Vosk 本地 STT +
  
QQ/网易云/酷狗多源音乐（Playwright 驱动系统 Edge 做登录授权）+ 单 EXE 离线安装器
  
（内置 Python/Node/CPU ONNX/DirectML overlay，无网络部署）。自定义双许可
  
（代码/素材分离），非标不碰。

**两条与本项目的呼应（不构成新候选）**：

- 「配置只存偏离默认值的键」+ config_tool check/compact/migrate/effective——
    
  与咱们「逐段逐键合并，默认值只影响没写过该键的配置」（规矩 1/24）同一设计，
    
  互证方向正确；他们的 CLI 工具化做得更彻底，可当参考形态。
- 离线安装器工程（4 路固态 LZMA2 分片 + 尾部 SHA-256 + 自适应并行解压）——
    
  咱们 NSIS + blockmap 已够用，无需跟进；但「密码学哈希必须校验后再落盘」
    
  与咱们 Cubism Core 的 MD5 兜底（规矩 11）精神一致。

其余（多源音乐/对象系统/Playwright 登录）都是它自己的产品面，与陪伴定位无关。
  
多源音乐+平台登录属版权灰区（作者也自认"仅学习研究"），不学。

## 11.19 Amo-Zeng/desk_cat（12★，语言未标，无 license 文件，2025-08 停更）—— ⚪ 低，一个点子

小体量猫咪桌宠（v1.0.0「即将发布」但从未发版）。功能清单全是咱们已有的基础项
  
（抚摸/喂食/玩耍/拖拽/点击穿透/置顶/托盘/性格系统）。

**记走一个点子**：**追逐鼠标**——小猫追着光标跑。对咱们是廉价 juice：motion.js
  
的漫步状态机上加一条「光标快速移动且停在窗外交互区附近 N 秒 → 走过去」的触发
  
即可，与自主漫步（规矩 25）同管线。配 mood 层的 Social 轴（渴望高时更容易来
  
找你）会是自然的组合。候选池排队，不单独做。

其余不记：双聊天界面/中英文切换/思考动画均已有对应物。

## 11.20 jnMetaCode/codepet（30★，Electron+PixiJS，Apache-2.0，活跃）—— 🟡 中，养成数值与隐私纪律

「码宠」：开发者养成桌宠——写代码/用 Claude Code 就涨经验、升级、换状态
  
（摸鱼😴→热身🌱→干劲十足💪→卷王🔥）。程序化生命感（呼吸/摇摆/眨眼/踩影子/
  
自蹦）+ 8 只宠物各有人设 + Claude Code hooks 实时联动。工作状态感知的**第五个
  
实现**（11.2→11.11→11.14→11.16→本例），且是唯一带**成长数值系统**的。

### A. 养成数值设计 —— mood 层的姊妹系统，公式可直接参考

```
经验 = 提交数×10 + 增删行数×0.1 + prompt数×4 + 完成任务数×8 + 工具调用×1
```

- 100 经验升 1 级；状态按**今日经验**分四档（不是累计值——防"躺功劳簿"）。
- **能量**随时间衰减（约 3 天满→空），靠当日活动补充——与 3D 版 PetMood 的
    
  Energy 轴同一设计，参数互相印证（他们 3 天、PetMood 清醒 3 小时耗尽——
    
  口径不同：他们按"天"给成长系统用，PetMood 按小时给行为偏置用）。
- 关键取舍：**经验来自有意义的事件，不用 token 数**（作者发现 `~/.claude`
    
  里 token 计数不可靠）——咱们若做工作事件反应，同样只认事件不认 token。

### B. 隐私纪律四条 —— 工作事件功能上线时的说明书模板

全本地不外传 / **只读聚合元数据（次数），从不读对话正文或代码内容** /
  
完全 opt-in 默认可关 / 开源可逐行验证。还主动对齐了 Anthropic 官方社区对
  
开发者宠物的隐私期待（claude-code #59081）。咱们将来挂 WorkBuddy 钩子
  
（11.11-A）时，这四条直接抄进设置页说明文案。

### C. v2 路线印证 Live2D 授权困境

他们 v1 用 AI 生成的 2D 立绘（gpt-image-1 透明背景原创小动物），v2 才上
  
Live2D 且**明确要求自备正版授权模型、项目不内置**——第五份独立证据表明
  
"内置 Live2D 模型分发"的授权门槛是行业共识（对照 11.17 Alive 的灰色路线
  
翻车、咱们的 hiyori 官方豁免 + 自制模型计划）。

## 11.21 KokoroMemo（CyrilPeng/KokoroMemo，73★，Python，MIT）—— 长期记忆专题最完整蓝图 ★

定位：**本地角色连续性引擎**——面向 AIRP / AI 游戏 / AI 桌宠 / OpenAI 兼容客户端的
  
长期记忆核心。架构是 OpenAI-compatible 代理：客户端照常请求聊天模型（只改 Base URL），
  
它在中间保存对话、维护会话状态、检索长期记忆、按需注入上下文。

产品目标的三句话框架很成熟，直接回答"记忆系统怕什么"：**不忘**（跨会话记住
  
称呼/偏好/边界/关系进展/约定/共同经历）、**不串**（角色/会话/世界观/记忆库之间
  
不互相污染）、**不乱记**（临时剧情、玩笑、误会、模型编造的内容不轻易变成长期记忆）。

### A. 对长期记忆候选池的五块设计蓝图（路径①自研方案直接可抄）

1. **记忆审核收件箱**——新提炼的记忆先进收件箱，可自动通过/人工审核/拒绝；
     
   候选按风险、类型、审核类别（边界规则/关系变化/角色连续性/剧情状态/可能误记）
     
   辅助筛选。这是"不乱记"的工程解——比 BM25 三段式（11.1-B）多了**写入侧闸门**。
2. **Retrieval Gate + 召回解释**——先判断本轮是否需要检索（不是每轮都召回），
     
   并记录：选中了哪些记忆、为什么选中、哪些因角色/会话/记忆库隔离被排除、
     
   注入了多少字符。**可解释的召回** = 漏召回/错召回/串库可排查。
3. **状态板与长期记忆分层**——表格化状态板记"当前正在发生什么"（场景/关系变化/
     
   扮演规则/承诺任务），长期记忆只存稳定事实；注入预览显示每张表是否进 prompt、
     
   字符预算截断情况。与咱们"近期原文+远期摘要"（11.12）同思路但结构化更彻底。
4. **按角色/会话/记忆库的隔离与挂载**——记忆卡片分全局/角色/会话三层作用域；
     
   与 LingChat 按角色分存档（11.8-③）互证：**做多角色前必须先定隔离边界**。
5. **记忆基准进 CI**——内置 AIRP benchmark（称呼/偏好/边界/多角色隔离/记忆库
     
   隔离/场景连续性），fake embedding 可重复跑，带阈值 smoke 门禁 + 发布前完整
     
   门禁 + quality_gate 报告。**记忆质量也有回归测试**——咱们的 verify 体系
     
   照此思路加记忆断言。

### B. 路线判定

- 它是常驻 Python 服务（与 Letta 同张力，11.12 已判自研轻量优先级上调），
    
  不整体引入；但 MIT 许可 + 设计完整度，是**自研路径①的头号参考实现**。
- 轻量细节同款：LanceDB 不可用回退 SQLite + numpy 向量检索（降级可用）；
    
  聊天/记忆判断/状态板填充/Embedding/Rerank 五种模型可分开配（低端配置
    
  用小模型跑记忆判断）。

### C. 长期记忆候选池现状小结（四路径）

① 自研轻量（BM25 三段式 + 时间代词路由 + 本节写入闸门/召回解释/分层/隔离）
  
② 外挂 Letta/MemGPT（ZcChat 弃用实证）③ 云记忆服务（未考察，不倾向）
  
④ 本地记忆代理 KokoroMemo（独立服务形态，用户自选接入——咱们的 llm.js
  
baseURL 可配，技术上零成本兼容，将来可作为高阶用户的可选外挂写进文档）。

## 附：本轮证据路径

```
https://github.com/sjmsltx/deepseek-desktop-pet                    README + docs/live2d_pipeline.md ★
https://blog.csdn.net/qq_45707187/article/details/163761507        鲸鱼娘功能与事件驱动架构
https://github.com/nanonocturne-altago/DeepSeek-Pet                README（dsh-pet 整合版）
https://zhuanlan.zhihu.com/p/2071656196034016066                   dsh-pet 介绍文
https://github.com/worm128/AI-YinMei                                README（11.5）
https://github.com/PC2005-cloud/dsh-pet                             README 全文（11.6）
https://github.com/LYiHub/pub-local-jarvis                          README + PROJECT_OVERVIEW（11.7）
https://github.com/SlimeBoyOwO/LingChat                             README（11.8，AGPL 不碰代码）
https://github.com/Zao-chen/ZcChat                                  README + FAQ（11.9，GPL 不碰代码）
https://github.com/THE-abeedoo/virtual_maid                         README（11.10，低）
https://github.com/lokicorvus/crosspet                              README + 接入教程 + workbuddy/hooks.json ★（11.11）
https://github.com/Zao-chen/ZcChat2                                 README + 开发进度（11.12，续作动态）
https://github.com/JianguSheng/yuns-desktop-pet                     README（11.13，截屏自隐藏细节）
https://github.com/bleeeet/TermiPet                                 README（11.14，回环 HTTP 传输）
https://github.com/WINDGAND/Bailin                                  README + 隐私设计（11.15，DPAPI/视角蒸馏）
https://github.com/X-T-E-R/OpenPet                                  README（11.16，六事件模型+TTL）
https://github.com/TopSea/Alive                                     README + ChangeLog（11.17，已闭源对照记录）
https://github.com/MARK42IRPC/FlyingSnowVelvet-Aemeath              README（11.18，离线工程对照）
https://github.com/Amo-Zeng/desk_cat                                README（11.19，追逐鼠标点子）
https://github.com/jnMetaCode/codepet                               README（11.20，养成数值+隐私纪律）
https://github.com/CyrilPeng/KokoroMemo                             README 全文（11.21，长期记忆蓝图 ★）
https://github.com/minghf85/AIFE                                        README（11.22，GPT-SoVITS 本地音色）
https://github.com/worm128/yinmei-desktop                               README + 源码（11.23，Spout2 外部渲染路线）
```

## 11.22 AIFE（minghf85/AIFE，17★，Python，GPL-3.0 不碰代码）—— 低

定位：全 Python 的 Live2D AI 桌宠（live2d-py + ollama/DeepSeek + GPT-SoVITS +
  
RealtimeSTT），2025-08 停更，功能（Live2D v3 / 流式语音 / 口型同步 / 打断播放）
  
咱们全有且更深（代际令牌打断、双引擎 TTS、VAD）。GPL-3.0 代码不碰。

**记走一条**：TTS 第三条路线入池——**GPT-SoVITS 本地自训音色**（api_v2 流式合成 +
  
替换 api_v2.py 加打断播放）。咱们 tts.js 现有 WinRT / 云端双引擎，声音都是"别人的"；
  
GPT-SoVITS 路线可让角色有**专属定制音色**，且完全本地零 API 费。代价：NVIDIA GPU
  
刚需、中文为主、部署门槛高（克隆权重管理）——列 Steam 商业化后再评估的远期候选，
  
不入近期排期。

**顺带的行业观察**：又一个直接拿官方 hiyori/Haru 做 AI 桌宠分发的小项目——
  
Live2D 样本数据对个人 AI 陪伴类用途的豁免在实践中被广泛默认使用，但**没有一个
  
项目像咱们这样先去信确认"可扩展性 APP"归类**。发确认邮件这件事的优先级可以
  
适当上调（免费、且决定上架路径）。

## 11.23 yinmei-desktop（worm128/yinmei-desktop，15★，C#/WPF，BSD-2）—— 低

11.5 AI-YinMei 的**桌宠皮肤组件**：WPF 透明窗 + LightjamsSpout（C++ spout2）
  
接收 `VTubeStudioSpout` 共享视频流 + DirectX9 绿幕 shader 抠像上桌。2024-12 停更。
  
（GitHub API 限流后走 codeload 直下源码验证：MainWindow.xaml.cs 确认 Spout
  
接收器 + GreenScreenShader 均在。）

**判定**：⚪ 低，技术路线反面参考——它是「**外部渲染**」路线（渲染在 VTube Studio
  
/主项目进程里，桌宠窗口只收 GPU 共享纹理再绿幕抠像）的完整实现。对照咱们内嵌
  
官方 runtime：零跨进程依赖（不用装 VTube Studio/Steam）、无绿幕抠像画质损失、
  
无双进程常驻内存。多模型改造时若有人建议"接 VTube Studio 省事"，这条路线的
  
三笔账（依赖/画质/内存）就是否决理由。绿幕抠像 HLSL 与预渲染视频链（11.3）
  
同款技术，不重复记。

---

# 第 12 轮：自主搜索（2026-10-22，GitHub 搜索 API + WebSearch + awesome 索引）

用户要求结合其链接自主找参考。三路搜索（GitHub API 关键词 / 网页 / awesome 索引）
  
命中一批量级远超第 11 轮的项目，其中两个直接命中咱们排期中的下两个功能。


## 12.1 awesome-ai-companion（DasterProkio，1041★）—— 同领域策展索引 ★

人机恋开源项目大全（中英双语），声称**每条都读过代码**、新条目自动扫恶意代码，
  
条目标注 ready/adapt/infra/verify 状态。分类即地图：客户端工作台 / 心跳与主动
  
搭话 / 记忆身份情绪状态 / 语音形象具身化 / 感知 / 现实集成 / 游戏世界 / 共享
  
活动 / 社区 / 数据所有权。**后续调研的入口**：先查它有没有收录，再决定深挖谁。

## 12.2 Project AIRI（moeru-ai/airi，46.8K★，MIT）—— 本赛道体量之王

复刻 Neuro-sama 的「AI 虚拟角色灵魂容器」。三形态一套代码：Stage Web（浏览器
  
PWA）/ **Stage Tamagotchi（桌面桌宠版，Electron）** / Stage Pocket（移动端）。
  
Web 技术优先（WebGPU/WASM/WebAudio/WebSocket），桌面版可选 CUDA/Metal 原生
  
加速（candle）。Live2D + VRM 双格式，动画自动眨眼/视线跟随/待机微动（咱们全
  
有）。30+ LLM 提供商（自家 xsAI 统一接口）。游戏代理（Minecraft 稳定/Factorio
  
WIP/KSP 演示）。记忆 Memory Alaya 开发中；浏览器内 DuckDB WASM/pglite 本地库。

**对我们的价值**：① 三端一体的产品架构（咱们单 Windows，暂不跟进，但上 Steam
  
前的多平台评估有现成参照）② 46.8K★ 验证「开源 AI 伴侣+桌宠形态」的市场体量
  
③ 它的 Similar Projects 清单 = 又一层索引（amica/Neuro/z-waif…）。MIT 可细读
  
它的 tamagotchi 桌宠端源码做对照（它也是 Electron）。

## 12.3 Open-LLM-VTuber（8.3K★，MIT，原 t41372）—— 功能重叠度最高的头部项目

跨平台语音交互 AI 伴侣：实时语音对话、**免耳机语音打断**（AI 听不到自己的声音）、
  
视觉感知（摄像头/录屏/截图）、Live2D 情绪映射（后端控表情）、**内心 OS 展示**
  
（不说的想法单独显示）、AI 主动说话、桌宠模式（透明+置顶+点击穿透）、聊天记录
  
持久化、TTS 翻译（中文聊日配音）。LLM/ASR/TTS 全模块可换配置。v2.0 重写讨论中。

**对我们的价值**：

1. 🔴 **Live2D 样本模型的授权处理与咱们完全同路**——随包带官方样本模型 + 单独
     
   许可声明 + 明确警告商用者自行获取授权。头部项目的行业实践印证咱们的 hiyori
     
   路线（README Third-Party Licenses 节可当咱们商店页声明的措辞参考）。
2. **内心 OS 展示**——咱们 llm.js drain 已剥 `[think:...]`，但只是丢弃；OLv 把
     
   它变成展示层（想但不说的念头单独显示）= 低成本高沉浸感的功能点，候选。
3. **免耳机语音打断**——与咱们的 AEC+VAD 路线对照参考（它宣称无耳机也不自听）。
4. 它的 proactive 与情绪映射实现细节值得后续深读源码（MIT）。

## 12.4 jiwen 积温（ClaraShafiq/jiwen，~500 行 JS，零依赖，MIT）—— mood 层 + 主动搭话的直接蓝图 ★★

「不靠概率骰子的 AI 角色主动意识引擎」——**正好同时命中咱们的 mood 层（下一个
  
功能）和主动搭话升级（proactive）两个排期项**。

- **五轴漂移**：连接需求 connection（想念累积）/ 骄傲 pride（端着还是放软）/
    
  愉悦度 valence + 唤醒度 arousal（Russell 1980 环状模型正交轴）/ 沉浸度
    
  immersion（正在做事的专注度，骄傲的缓冲垫）。
- **轴间制衡**（比 PetMood 四轴更丰富的一层）：想念到阈值但骄傲高 → 不开口、
    
  找事做；想念强烈 → 坏情绪回归减速（valence lock）；等待拉升 arousal；
    
  沉浸度线性衰减（借口会过期）；想念太重 → 骄傲被迫下降（pride erosion）。
- **阈值触发**（替代概率骰子）：connection≥0.20 → observation（内心念头不发
    
  出）；≥0.35 → 按骄傲分流 contact/find_activity；≥0.50 → 强制开口。
    
  **它对「概率骰子」的批评对咱们同样成立**——idle 定时器+概率跳过 = 她不是
    
  「想不想说话」而是「有没有被骰中」。
- **三层成本模型**：数学漂移（零模型，每 5 分钟）→ 对话分析（轻量模型只出
    
  delta 值）→ 行动生成（大模型，仅阈值触发时）。
- **getPromptContext() 把数值翻译成人话**——模型不需要知道 connection=0.47，
    
  只需要「你很别扭，想找她又拉不下脸」。
- 附 simulate.js（多参数 CSV 轨迹对比）+ 29 项测试。**与 PetMood 的关系**：
    
  PetMood 四轴+离线补漂+重聚；积温五轴+制衡+阈值触发+人话翻译。两者拼起来
    
  正好是咱们 mood 层的完整参考——PetMood 的工程纪律（纯逻辑零时钟）+ 积温的
    
  行为语义（轴怎么变成「她想你了」）。

## 12.5 revive-companion（pearthink123，MIT，Python）—— 主动搭话时机引擎

「让 AI 主动找你时像真人想你了，而不是该发消息了」。**三阶段决策**：
  
① 时机（泊松过程，像真人"突然想起你"的随机性）② 价值（信息增益：已知用户
  
状态就别打扰）③ 状态（贝叶斯推断用户在干嘛：聊天中 0.2 效用别打断 / 闲逛
  
0.7 好时机 / 忙碌 0.1 别打扰）。124 项测试，PyPI 可装。

**对我们的价值**：咱们的 proactive 四闸门（43eaa67）是**硬规则**（media/锁屏/
  
冷却/静默），revive 是**软推断**（用户状态概率 → 效用 → 决策）。两层可以叠加：
  
闸门拦硬性不该说话的场景，效用模型在闸门全过时决定"值不值得"。它的兄弟项目
  
affective-longing（ChromaDB + VAD 情绪）把情绪也接进了同一决策链。

## 12.6 Affect & Drives 生态（awesome 索引收录，逐个点名）

mood 层方向的先例生态，验证方向 + 提供参数化参考：

- **Eventide**（Python，非商用）：生理状态引擎——身体周期、7 内驱力、18 短期
    
  事件、梦境联动、交互结算 JSON 写回。**体量比 PetMood 更大的同方向实现**，
    
  NSFW-adjacent 只取工程结构不取内容。
- **Tidefall**：Eventide 的 Supabase 版（六阶段周期+七漂移值+18 短期事件）。
- **emotion-system**（JS）：情绪驻留自然衰减 + 触摸积累亲密 + 离开增长想念
    
  （与咱们 EMO_DECAY + 摸头 A-B-C + PetMood Social 轴三件事一一对应）。
- **Drivesoid**（JS）：HTTP sidecar 追踪疲劳/想念/焦虑/玩心/守护/亲密六驱力，
    
  从对话与作息事件更新。
- **Kin Mind**（Python）：记忆+情感+欲望三合一 OS，情绪自然衰减。
- **Xinchao·Nian 心潮念**：11 驱力 + 双层情绪 + 慢速气质 + 梦境（AGPL 非商用，
    
  记结构不碰代码）。

## 12.7 记忆生态（awesome 索引收录，补齐长期记忆路径①的参考面）

- **Paramecium**：**逐字聊天记录是唯一真相源，向量只做索引，检索返回原文而非
    
  摘要**——直接可抄的设计原则（防摘要幻觉污染记忆）。
- **kiwi-mem**：记忆热度排序 + 梦境/睡眠整理 + 日历分层摘要。
- **Memory Constellations 记忆星图**：事实 → 主题星座 → 叙事片段三层聚合检索。
- **Hindsight**：四路召回（向量/BM25/实体图/时间）+ 证据背书的观察值随时间精炼。
- **Serein**：聊天模型写场景、摘要模型写事件、都绑定逐字证据 + 重排门控召回。
- **DuduLove Memory**：拒绝过的记忆永远不再出现（recall ledger）。
    
  （至此长期记忆路径①的参考从 KokoroMemo 一家扩到 6+ 家；原则收敛：证据绑定 +
    
  分层 + 多路召回 + 写入闸门。）

## 12.8 本轮结论与排期影响

1. **mood 层蓝图升级**：PetMood（工程纪律）+ **积温**（五轴制衡+阈值触发+人话
     
   翻译）双蓝本；积温的「概率骰子批评」说明 mood 层做完后 proactive 的触发
     
   逻辑应该从「idle+概率」换成「轴漂移到阈值」。
2. **主动搭话两层架构候选**：硬闸门（已有）+ 软效用（revive 三阶段）。
3. **内心 OS 展示**：低成本候选（llm.js 已剥 [think:]，改为转发展示层即可）。
4. **Live2D 样本授权的行业实践**（OLv 同路）→ 商店页声明措辞参考。
5. **后续调研入口固定**：awesome-ai-companion 索引 → GitHub API 搜索 →
     
   raw.githubusercontent.com 拉 README（不占 API 配额；codeload 直下可拿源码）。

## 附：本轮证据路径

```
https://github.com/DasterProkio/awesome-ai-companion            索引全文（12.1）
https://github.com/moeru-ai/airi                                 README（12.2）
https://github.com/Open-LLM-VTuber/Open-LLM-VTuber              README（12.3）
https://github.com/ClaraShafiq/jiwen                             README（12.4 ★★）
https://github.com/pearthink123/revive-companion                 README（12.5）
GitHub 搜索 API：desktop pet LLM / live2d pet（各 12 条）
```

---

# 第 14 轮：「DeepSeek 鲸鱼娘」桌宠生态（2026-10-25）

> 起因：用户问「最近流行 DeepSeek 鲸鱼娘桌宠，能不能把 Ayan 也改造成鲸鱼娘桌宠」。
>   
> 本轮**只调研不执行**。结论前置：**技术上零障碍，素材法律上不可用**——
>   
> 现有开源鲸鱼娘素材对我们是三重障碍（NC 非商业 + SA 传染 + DeepSeek 商标）。

## 14.0 生态全貌：这不是「桌宠」，是 DSH 插件生态

市面上叫「DeepSeek 鲸鱼娘桌宠」的东西，绝大多数**不是独立桌宠软件**，
  
而是 **DSH（DeepSeek Harness）Web UI 的插件**——跑在浏览器/宿主界面右下角，
  
跟着 agent 状态（思考/调工具/报错/收工）换表情。我们 Ayan 是 Electron 独立桌面软件，
  
形态不同，但**状态驱动表情**这层逻辑可以直接搬（见 14.6）。

star 量级全部很小（1~56），是 DSH 插件小圈子，不是大众产品。

## 14.1 Andersen216/dsh-whale-girl-live2d —— 授权链最完整的一个 ★★★

56★ · 代码 MIT / 美术 CC BY-NC-SA 4.0 · 默认分支 main

**它做了什么**：DSH Web 界面里的 Live2D 鲸鱼娘，跟 agent 真实状态换表情动作，
  
点一下直接给 agent 发消息，右键是钱包，52 条动作逐条对照按键表。

**🔴 三重版权链（必须都署名）**：

| 版权人            | 贡献                         | 主页                |
| -------------- | -------------------------- | ----------------- |
| **上善无形**       | 鲸鱼娘角色形象原作，原创 OC「溟月」        | bilibili 4456176  |
| **ZipZipPipe** | 加入 DeepSeek 元素的「女仆鲸鱼娘」二次设计 | bilibili 4168597  |
| **氵六青**        | Live2D 化（绑定/动作/表情）         | bilibili 11272072 |

形象链：上善无形「溟月」→ ZipZipPipe 女仆鲸鱼娘 → 氵六青 Live2D 化。

**模型作者原《使用须知》**（氵六青，逐字照录）：

```
商用直播√   自印物料√
禁止任何形式的盗用以及出售，此模型为无偿分享
模型制作：B站@氵六青（11272072）
```

即：允许商用直播、自印物料、自定义桌宠改造；**禁止盗用与出售**。

**但**：氵六青同意转载/开源**不解除形象本身的许可条件**——形象由 上善无形 +
  
ZipZipPipe 以 **CC BY-NC-SA 4.0** 发布 → **NC（非商业）与 SA（相同方式共享）依然有效**。

**对我们的判定：不可用。** 三条独立理由，任一条单独成立即否决：

1. **NC**：Ayan 是要上架 Steam 的商业产品，与「非商业」直接冲突
2. **SA 传染**：用了它，我们的整个作品要按 NC-SA 开放
3. **商标**：女仆鲸鱼娘版带 DeepSeek 元素（鲸鱼标识 + 名称），项目自己声明
     
   「不授予任何商标或品牌使用许可」

**技术上可抄的部分**（与授权无关）：

- 模型是**标准 Cubism 4**（`c_0120.moc3` + 2048 贴图 + physics3 + cdi3 + 8 motion）
    
  → 我们 profiles 档案化架构可以直接吃
- 🔴 **`tools/build-model.mjs`：给 VTube Studio 模型包补 `model3.json`**。
    
  VTube Studio 模型包**按文件名加载动作，原包没有 model3.json**（标准 Cubism 运行时
    
  加载不了）。这个脚本把 8 个动作注册成标准 motion group + 抽表情参数清单。
    
  **将来我们要接任何 VTube Studio 来源的模型，这一步是必经的**，直接拿来改。

## 14.2 XT-nya/deepseek-dafeiyu-pet —— 独立桌宠 + 甩抛物理第二蓝本 ★★★

1★ · NOASSERTION（README 自称 MIT，作者在单文件里手写）· 默认分支 main

**它做了什么**：Windows 独立桌宠（不是插件），常驻右下角。形象是女仆鲸鱼娘，
  
18 张差分。功能核心是**读 DSH 会话日志 → 显示真实 token 花费**，并且告诉你现在是
  
「梁文峰」（高峰 ×2 价）还是「梁文谷」（空闲价）时段。

**技术（对我们有价值的）**：

- **`WS_EX_LAYERED` + `UpdateLayeredWindow`** 走 Win32 分层窗口，实现**真正的逐像素
    
  透明**+ 无边框置顶，避免颜色键抠图留下的彩色毛边。60fps 下单核占用约 **2%**，
    
  常驻内存 ~50MB。（我们是 Electron 透明窗口，已解决同问题，但**性能对照值**有意义：
    
  我们的 ~657MB 对它的 50MB）
- **`src/physics.py`（318 行）纯数值、不依赖任何界面库** → 可直接搬到我们 motion.js。
    
  详见 14.5 常量表。
- **112 项分层自检**（价格分档/日志解析/状态机/物理/素材比例/渲染冒烟/端到端）——
    
  和我们的 20 个 verify 是同一个思路，可对照补缺。
- 模块化信息条：右键逐项开关、自动重排。

**素材：不可用**（CC BY-NC-SA 4.0，来自 `Vast-Beyond-Space/pet-app`，同 14.1）。

## 14.3 Vast-Beyond-Space/pet-app —— 素材与物理的**共同源头** ★★

41★ · NOASSERTION · 默认分支 main · README 就一句「真正 README 在对应版本文件夹里」

两个身份：

1. **鲸鱼娘贴图整理发布者**（18 张差分女仆鲸鱼娘），是 14.1/14.2 两家素材的共同上游
2. **`float.js` 物理引擎作者** —— 14.2 的 `physics.py` 头注释明写
     
   「参考 Vast-Beyond-Space/pet-app 的 float.js」

→ 所以**甩抛物理这条线现在有三个互证来源**：`float.js`（源）→ `physics.py` →
  
以及我们 11.21 记过的 dsh-pet `physics.ts`。三个独立实现指向同一套参数量级。

## 14.4 luweiyabo/dsh-whale-pet —— 95 个 WebM 动画（序列帧路线）

22★ · MIT（代码）· 默认分支 main

**路线不同**：不是 Live2D，是 **95 个 640×360 透明 WebM** 序列动画，
  
按 agent 状态（思考/编码/工具调用/等待/错误）切换，支持点击移动、拖拽、屏幕漫游。

**对我们的判定**：**序列帧路线不接**。我们是 Cubism 2D 变形架构，
  
改成分帧视频播放器 = 换渲染层，且 95 个 WebM 体积巨大、无法做错峰插值
  
（规矩 28 的「活人感」主来源全部失效）。但**状态→动画的分类清单**有参考价值
  
（思考/编码/工具/等待/错误 + 空闲/饿/困/睡 + 早中晚问候），
  
将来做「工作事件正向反应」（钩子技术已就绪，见 11.11）时可照抄状态机分类。

## 14.5 甩抛物理：可直接照搬的常量表（physics.py）

单位：逻辑像素 / 秒。这是**三个独立来源互证**后的量级，比我们自己推靠谱。

```
G = 1700.0          重力加速度            MAX_THROW = 1900.0   抛出速度上限
EDGE_DAMP = 0.45    撞屏幕边缘能量保留     GROUND_DAMP = 0.42   落地弹跳能量保留
GROUND_FRICTION = 0.72  每次落地水平摩擦   ROLL_FRICTION = 0.985  贴地滚动每秒衰减
STOP_EPS = 26.0     速度低于此值就停住
ROAM_SPEED = 46.0   游荡速度              STROLL_SPEED = 34.0  底边散步速度
ROAM_WAIT = (2.0, 6.0)  到点后发呆时间
SWING_K = 90.0      单摆刚度              SWING_D = 7.0  阻尼   SWING_MAX = 13.0 度
```

四种活动模式：`still`（待着）/ `stroll`（沿底边散步，撞边反弹）/ `roam`（随机目标点，
  
到了等 2~6s）/ `gravity`（贴地走；被拎起松手 → 抛物线飞出 + 落地弹跳）。

**五个独立开关**（右键逐项开关）：`throw` 抛出 / `bounce` 落地弹跳 / `collide`
  
撞其它窗口反弹 / `swing` 拖拽时单摆摇晃 / `flip` 往左走时水平翻转。

⚠️ 对照我们的现状：motion.js 里**没有速度概念**（11.21 已查证），漫步是位置插值。
  
要接甩抛物理 = 给 motion.js 引入 (vx, vy) 状态 + dt 积分，**且必须过规矩 25/26**
  
（自动移动不落盘 window 位置、成对的开始/结束事件在同一 await 流程）。

## 14.6 kmjs1915/CeTaPet-AI-DeskTopPet-DeepSeek —— 交互形态参考

11★ · MIT · 默认分支 main · Python + PySide6

**值得抄的交互**：把文件**拖到角色图标上让它「吃下」**，不同文件类型有不同反应
  
（日记 / 复习资料），吃下去后可在对话框里基于内容互动（轻量 RAG）。
  
→ 这是我们「工作事件正向反应」「长期记忆」两条候选的**具体交互形态**。
  
素材在 `asset_library/` 可整体替换（他们自己就说「不喜欢鲸鱼娘形象可换」）。

## 14.7 lvyuchuiyi/dsh-funpack —— 无参考价值

5★ · MIT。单 index.js 零依赖，攒了 10 个功能（摸鱼/占卜/番茄钟/Live2D 桌宠…），
  
是功能堆叠不是设计。跳过。

## 14.8 🔴 结论：鲸鱼娘素材对我们不可用，三条独立理由

| 障碍              | 说明                                  | 能否绕开             |
| --------------- | ----------------------------------- | ---------------- |
| **NC 非商业**      | 形象以 CC BY-NC-SA 4.0 发布，我们是要上架的商业产品  | 否（除非拿到三位作者的书面授权） |
| **SA 传染**       | 用了它 → 整个作品要按同协议开放                   | 否                |
| **DeepSeek 商标** | 鲸鱼标识 + 名称属 DeepSeek，素材项目自己声明不授予商标许可 | 否                |

**「改个颜色/换个发型就说原创」是没用的** —— 版权看的是实质性相似，
  
且这个形象链有三位明确署名作者 + 公开主页，是社区里链最完整的那种，追溯成本极低。

## 14.9 能落地的三条路径（按推荐顺序）

### 路径 A：BOOTH 买 premade 海洋主题模型（最快，但有一个坑）

已核实存在的可商用海洋主题模型：

- **Marina**（人鱼，19 表情）¥5000 JPY ≈ ¥240 —— <https://booth.pm/en/items/6337204>
- **Oceana**（海女王，人鱼尾，9 表情）Cyblens 出品
- Cyblens 系列普遍 ¥3000~~6500 JPY（≈ ¥150~~320），含 7~30 个表情

**TOS 原文**（逐条看完了）：

> 2\. License: ... **personal and commercial purposes** ... in your own Vtuber persona,
>   
> including art, merch, streaming, videos and other online content.
>   
> 3\. Restrictions: You may not **resell or distribute** the Model.

🔴 **坑在这**：TOS 明确**禁止 resell or distribute**。我们 Ayan 现在是**把模型打进
  
安装包分发**（models.zip 随包走，规矩 13）—— 这极大概率踩到「distribute」。

- 对比：Live2D 官方样本（hiyori）的 Free Material License 明确**允许使用、修改、分发**
    
  （小规模企业/个人可商用）→ 我们现在的用法合规


- 对比：BOOTH premade 的授权意图是「买的人当自己的皮用」，不是「拿去做产品」
- → **买之前必须向作者发信问一句「能否随软件分发」**。不问就打包 = 埋雷。
- 另外：这些是**通用海洋角色（人鱼/海女王）不是鲸鱼娘**，角色形象得自己定


### 路径 B：VRoid 自制 → 进 **3D 版**（ayan-3d），可商用且最干净

VRoid Studio Guidelines（pixiv 官方）明确：

> 仅用 VRoid Studio 自带内容做出的模型，**个人或企业均可商用**——
>   
> 包括直播/收费演出/贩卖/model 数据本身/改成模型手办/用于**游戏、应用、软件**。
>   
> 你自建的贴图与发网格版权归你自己。

⚠️ 两个限制：

1. **VRoid 输出是 VRM（3D），不是 Live2D** → 接不进 2D 版（我们 Electron 是 Cubism
     
   2D 架构）→ 但**直接进 3D 版 ayan-3d**（Unity + VRM）完美对口
2. 用了第三方贴图/衣服/预设 → 按各自条款；有特殊条款的预设不算
3. 不能用 VRoid 输出去做「角色生成应用」（我们不是，不受影响）

→ **如果「鲸鱼娘」这个角色最终是要进 3D 版的，VRoid 自制是最干净可商用的路。**

### 路径 C：委托画师 + 我们自己绑定（最贵但完全自有）

走 `docs/custom-model-plan.md` 的半自动路线 B：设计+分层 PSD → psd2live → runtime 适配。
  
¥2000~~6000、2~~3 周。委托书里已有一条「真人比例、不要二头身 Q 版」。

## 14.10 交叉验证：我们对 Live2D 授权的判定站得住

第三方来源（theviewbot 2026）对 Live2D 官方样本的判定**与我们第 3 轮结论逐条一致**：

- hiyori / Miara：**禁改设计** ● Shizuku：必须保留名字与设定
- 小规模企业/个人（年销 <1000 万日元）可商用 ● 每个原创角色都要版权声明
- Jin Natori / Tsumiki Harugasa（联名角色）：**不可商用、不可修改、不可分发**

→ 说明我们之前给 hiyori「个人可商用、禁改设计、要版权声明」的判定是业界共识，
  
不是我们自己的乐观解读。**这条可以拿去支撑 14.9 路径 A 的「先发信问」判断。**

## 第 14 轮来源清单（全部经 api.github.com 核实存在）

```
https://github.com/Andersen216/dsh-whale-girl-live2d            56★ MIT/NC-SA（授权链最完整）
https://github.com/XT-nya/deepseek-dafeiyu-pet                  1★  （独立桌宠+物理引擎）
https://github.com/Vast-Beyond-Space/pet-app                    41★ （素材+float.js 共同源头）
https://github.com/luweiyabo/dsh-whale-pet                      22★ MIT（WebM 序列帧路线）
https://github.com/kmjs1915/CeTaPet-AI-DeskTopPet-DeepSeek      11★ MIT（拖文件喂食交互）
https://github.com/lvyuchuiyi/dsh-funpack                       5★  MIT（跳过）
```

---

# 第 15 轮：AI 伴侣 / 桌宠生态全面对标（2026-10-25）—— 集他人优点

**本轮目的变了**：前 14 轮找的是"素材和某个具体功能怎么做"，这一轮把整个 AI 伴侣生态的
  
能力维度摊开，逐项对照**我们缺什么**。

**方法边界**（照用户级记忆的硬规矩）：全部走 `api.github.com/search/repositories` +
  
`codeload` 拉一手源码，**不信搜索引擎聚合站**（它们会把仓库名拼错或凭空生成）。
  
每个引用的仓库都经 `api.github.com/repos/<o>/<r>` 核过存在，拉包前先查 `default_branch`。

## 15.0 生态地图：那份 awesome 的**目录本身**就是 checklist

`DasterProkio/awesome-ai-companion`（1063★）把 AI 伴侣拆成 10 个维度。
  
**它的价值不在收录了哪些项目，而在它的分类 —— 那是一份"伴侣该有什么"的 checklist。**

| 维度                  | 我们    | 说明                                        |
| ------------------- | ----- | ----------------------------------------- |
| 伴侣客户端与工作空间          | ✅     | Electron 桌宠 + 悬浮气泡                        |
| 后台心跳与主动消息           | 🟡 半个 | 有 proactive 搭话，但**没有"心跳"**（定时自检、时间线连续性）   |
| 记忆、身份与情绪状态          | 🟡 半个 | 有 mood 四轴（慢变底色）+ emotion（快变），**没有长期记忆**   |
| 语音与 TTS / 视觉载体      | ✅     | 双引擎 TTS + 口型；Live2D + 双档案                 |
| 感知：语音识别             | ✅     | `speech.js` ASR                           |
| 感知：**说话人身份与语气**     | ❌     | 完全空白                                      |
| 感知：**屏幕与环境上下文**     | 🟡 半个 | `fullscreen.js` 已能拿前台窗口，却**只用来决定"该不该闭嘴"** |
| 服务与现实世界接入           | 🟡    | 只有 reminder 提醒                            |
| 共同行动与媒体（共读/共听/关系仪式） | ❌     | 完全空白                                      |
| 关系延续与数据主权（导出/迁移）    | ❌     | 完全空白                                      |

🔴 **三个"半个"是最亏的** —— 传感器/能力已经在代码里了，只是没接成"她知道"：
  
① `fullscreen.js` 已在判前台应用 ② `sysinfo.js` 已有系统状态 ③ `[think:…]` 通道已通。

## 15.1 长期记忆：warashi 的三层架构（★★★ 最对口我们的待办）

`inni918/warashi`（120★，Live2D 桌宠 + 长期记忆 + 主动消息）—— 形态和我们最接近，
  
而且它有独立的 `MEMORY_SYSTEM_DESIGN.md`。核心一句话：


> **别把什么都塞进 context。全量历史留在磁盘，只把一份精选的 core memory 注入人设，
>   
> 每轮之后让 LLM 自己「整合」新事实进 core memory。**

| 层                     | 存什么                      | 怎么工作                                      |
| --------------------- | ------------------------ | ----------------------------------------- |
| **core memory（注入）**   | 少量精选事实：用户是谁、在做什么、偏好、关键节点 | `core_memory.md`，追加进 persona prompt       |
| **全历史（回退）**           | 每轮对话原文                   | 现有 chat_history；Phase 2 加 SQLite **FTS5** |
| **consolidation（整合）** | 决定什么值得记                  | 每轮后**后台非阻塞** LLM 调用，按 write-triggers 判断   |

**`CAP_CHARS = 1500` 硬上限**（`src/open_llm_vtuber/memory_core.py:20`）——
  
超了让 LLM 合并/提炼（保留关键、删过时）。因为全历史在磁盘，"删"不是真丢。

**四个能直接照搬的工程细节**（都在 `memory_core.py:138-199`）：

1. **prompt 里写死"什么不记"**：「绝不记这些：一次性闲聊、寒暄、问候、没有新资讯的对话、
     
   **AI 自己说的话**」。→ 我们有防复读护栏，但记忆层必须独立判一遍，否则助手腔会被记进来。
2. **让 LLM 输出"整份新记忆"而不是 diff**，并要求「没有任何值得记的新资讯，就原封不动输出，
     
   **一个字都不要改**」+「不要任何解释、前言或标题」。
3. 🔴 **1.5×cap 防呆守卫**（`:193`）：`if new_mem and new_mem != current and len(new_mem) < cap * 1.5`
     
   —— 三重条件（非空 / 有变化 / 不超 1.5 倍上限），防"LLM 一次吐超长内容把记忆撑爆"。
4. **cap 双重夹取 + fail-soft**：配置值传进来后函数内再 `_clamp_cap()` 夹一次
     
   （原文："确保坏设定值不会弄坏整理"），整个函数 try/except 包住，失败只 warning。
     
   → 和我们规矩 8（配置读失败分三种）、规矩 7（try 覆盖到资源建立完成）是同一套纪律。

**关于向量：它明确不用。** Phase 1 根本不需要检索（core memory 直接注入）；Phase 2 用
  
SQLite **FTS5**（本地、轻量、无 GPU）；"向量只在 FTS5 证明不够时才值得"。
  
→ 这条帮我们省掉一个大坑：**别一上来就上向量库**。

**同期其他记忆方案的一手差异**（同节收录，都值得扫一眼）：

- `OptMem`：笔记只追加不改，相邻两段压成摘要、**层层合并成二叉树**；每次读固定长度总览，
    
  要细节逐层展开到原文。单脚本无依赖。
- `DuduLove Memory`：🔴 **被否决的记忆不会再被写回来**；同一条记忆一段对话里**不反复冒出**。
- `Hindsight`：向量+关键词+实体关系+时间**四路检索**；后台合成带出处的「观察」，有新证据就修订。
- `moraine-home`：**身份与重大关系变动需双方确认，绝不擅自裁决**。
- `rolling-memory`：两层滚动（近期待办增量销项 + 远期骨架淘汰）。

## 15.2 情绪表现：soullink 的 FACS/AU + ModelProfile（★★★ 对口规矩 28 的档案化）

`nanlingyin/soullink-emotion-sdk`（168★，Apache-2.0，已发 npm）——
  
"为各类桌宠接入自然连贯的 Live2D 表情与动作"。它比我们多一层：

```
消息/事件/语音 → EmotionIntent → [VAD 情绪 | FACS/AU 表情 | Idle/Reaction 动作]
              → MotionMixer（各层独立混合）→ ModelProfile 参数映射 → 渲染器
```

**四条我们缺的、且能直接借鉴的**：

1. **FACS/AU 语义层**：它不直接写 Cubism 参数，而是先用**模型无关的语义**（微笑、皱眉、
     
   注视、姿态）描述，再经 **ModelProfile 映射**成具体参数。
     
   → 我们的 `profiles/<m>.js` 是"情绪名 → 参数值"**直接映射**，缺中间语义层。这正是鲸鱼娘
     
   "没有微笑眼/肩/手臂"时要靠"param 置空 + put 跳过"硬扛的原因。
2. 🔴 **能力覆盖率 + 自动降级**：`profile-generator` **自动扫描模型参数**，生成
     
   `soullink.profile.json` 和**能力覆盖率**，按模型能力自动降级。
     
   → 我们 whale.js 的 247 个参数是我**手工**读 cdi3.json 一个个数出来的，换第三个模型还要
     
   再来一遍。**对我们的"运行时切换模型"待办是刚需。**
3. **分层 MotionMixer + ownership**：情绪层 / Idle 层 / Reaction 层 / Speech Performance 层
     
   各自独立混合；🔴 其中 Speech 层「为说话生成头部、身体、视线和表情重音，但**不抢占
     
   LipSync 的嘴部控制权**」—— 这个"通道所有权"我们靠规矩 28 的调用顺序**隐式**保证，
     
   它是**显式声明**的。
4. **seed 可复现调试**：固定随机序列，复现同一段动作表现 → 我们的 `PET_SNAPSHOT` 可用。

**VAD 三轴**（Valence / Arousal / Dominance）代替离散情绪名 —— 连续的"方向 + 强度"。
  
我们的 mood 四轴（valence/social/energy/pride）与它**正交**：VAD 是"当下这一刻的情绪"，
  
mood 是"她近期的底子"。两者可以并存，不冲突。

## 15.3 主动时机：泊松 + 贝叶斯 + 信息增益

我们现在的 proactive 是三条硬规则：安静时长 / `maxUnanswered` 上限 / 免打扰时段。
  
`revive-companion`（MIT）专做这一件事：

> 结合**泊松过程**、**贝叶斯用户状态推断**与**信息增益**，判断伴侣何时该打扰。
>   
> 只负责时机决策，不含记忆或情感系统。

→ 它把"该不该开口"拆成三件：① 距离上次互动的时间分布（泊松，天然产出"越久越想找你"的
  
曲线）② 对用户当前状态的概率推断 ③ **这句话能带来多少信息增益**（没话找话就别开口）。
  
第③条最能治"搭话像客服" —— 我们的防复读护栏只管"说法重复"，**不管"内容有没有价值"**。

## 15.4 感知：三处"有传感器但没接"的缺口

| 项目                      | 做什么                                                   | 我们能怎么接                                                               |
| ----------------------- | ----------------------------------------------------- | -------------------------------------------------------------------- |
| `ears`（MIT）             | 音高/能量/停顿/语速/颤动 **与用户自身基线比较**，把"比平时更轻"等**相对线索**绑定到具体消息 | 我们**流式 ASR 只留文字**，副语言信息全丢。可在 `speech.js` 顺手算能量/语速，存每用户基线             |
| `SenseVoice` / `FunASR` | **ASR + 语种识别 + 语音情绪识别 + 音频事件检测**一体（50+ 语言）            | 比"先转文字再猜情绪"准 —— 语气不丢                                                 |
| `gaze`（MIT, Windows）    | **轻量连续屏幕感知**：前台窗口 → 低成本视觉旁白 + OCR → **滚动 JSON 上下文**   | 🔴 **`fullscreen.js` 已经在判前台应用了，却只拿来决定"该不该闭嘴"**。同一份信息可以直接变成"她知道你在忙什么" |
| `voice-familiarity`     | 说话人识别 → matched/likely/unknown/ambiguous 作**关系上下文**   | 有你 / 有别人 / 不确定，可直接喂 mood 的 social 轴                                  |

## 15.5 工具与行动：MCP（我们完全没有）

`JianguSheng/yuns-desktop-pet`（141★，MIT，Electron 桌宠）三件我们没有的：

- **MCP 工具调用**：文件系统 / 终端命令 / 网络请求三个预设，AI 可自主调用完成复杂任务，
    
  支持自定义 MCP 服务器（依赖 `@modelcontextprotocol/sdk`）。
- **视觉分析**：一键截屏发给 AI；🔴 有个细节值得抄 —— **自动隐藏窗口后截屏**，确保截图干净
    
  （我们有 `?snap=` 探针；而且记忆里"可见 dev 窗口 = 用户眼里凭空多一个人"正是同一个顾虑）。
- 对话导出 Markdown。

→ MCP 是"让她能做事"的标准答案，比自己造工具协议强（生态里有现成 server）。
  
对应我们的待办"工作事件钩子"：**钩子只能让她「感知」，MCP 才能让她「动手」**。

## 15.6 数据互通：Character Card 规范

`character-card-spec-v2` / `character-card-spec-v3`（社区通用 AI 角色卡规范）：

> "理解它意味着**伴侣人格可以跨前端携带**。"

→ 我们的 `resolvePersona()` 是自建三段式（整段 persona > personaParts > 全默认）。
  
支持导入角色卡 = 一键接入 SillyTavern / RisuAI 的海量现成人设，顺带解决"运行时切换角色"。

## 15.7 治理与工程细节（小而狠）

- 🔴 **`pilulier`（药盒，MIT）**：**用完即焚的一次性指令** —— 长按消息挑一颗"药丸"挂在前面，
    
  **只管下一次回复，不污染长期设定**，含 13 颗情绪行为药方。→ 治"越聊越像客服"的**手动**
    
  手段，比我们全自动的防复读 hint 更可控（用户自己决定什么时候下药）。
- `output-guard`：拦住 AI 自己伪造的"用户发言"，去会话文件核对那句到底在不在，不在才拦。
- `BongoCat`（24166★，Tauri 跨平台）：工程规范参考（AGENTS.md / CHANGELOG / justfile / deny.toml）。
- `OpenPetsHQ/openpets`（1330★）：插件 SDK + `.agents/` + `AGENTS.md` + `DESIGN.md` 分层仓库结构。

## 15.8 🔴 差距总表

| 能力        | 我们           | 生态里最好的做法                        | 差多少                         |
| --------- | ------------ | ------------------------------- | --------------------------- |
| 长期记忆      | ❌ 无          | warashi 三层 + 1500 字上限 + 1.5× 防呆 | **大，但有现成蓝图**                |
| 情绪语义层     | 🟡 直接映射参数    | FACS/AU 语义层 + 覆盖率自动降级           | 中（换模型时才痛）                   |
| 主动时机      | 🟡 三条硬规则     | 泊松 + 贝叶斯 + **信息增益**             | 中                           |
| 嘴部所有权     | 🟡 靠调用顺序隐式保证 | 显式 ownership 声明                 | 小                           |
| 语气/副语言感知  | ❌ 只留文字       | 与用户自身基线比较                       | 中                           |
| 屏幕上下文     | 🟡 有传感器没接    | gaze 滚动 JSON 上下文                | **小（纯接线）**                  |
| 说话人识别     | ❌            | matched/likely/unknown 关系上下文    | 小                           |
| 工具调用      | ❌            | MCP 标准                          | **大**                       |
| 人设互通      | ❌ 自建格式       | Character Card V2/V3            | 小（收益大）                      |
| 一次性纠偏     | 🟡 自动护栏      | 药盒：手动、用完即焚                      | 小                           |
| 导出/迁移     | ❌            | 导出 MD/JSON + 通用规范               | 小                           |
| **系统级集成** | ✅ **我们更强**   | —                               | GPU/内存/温度、全屏静默、媒体感知，多数项目没有  |
| **回归体系**  | ✅ **我们更强**   | —                               | 20 个 verify + 诊断环境变量，多数项目没有 |

## 15.9 可落地清单（按「性价比 = 收益 ÷ 改动量」排序）

1. **屏幕上下文接线**（🟢 小）：`fullscreen.js` 已拿到的前台应用名 → 变成 mood 输入 +
     
   搭话题材。"你又在改那个 bug 了？" 比"在忙吗"强一个量级。
2. **长期记忆 v1**（🟢 中）：照 warashi 三层，**先只做 core memory（1500 字）+ 后台整合**，
     
   Phase 2 再上 FTS5。**不要上向量库**。注入位置照规矩 29 的"最外层"，与 mood / 复读护栏并列。
3. **model profile 自动扫描**（🟢 小）：脚本从 cdi3.json + physics3.json 自动生成档案骨架 +
     
   **能力覆盖率**，替代手工数 247 个参数；顺带标出"哪些参数是物理输出"（规矩 35）。
4. **Character Card 导入**（🟢 小）：支持 V2/V3 → 解决运行时换角色 + 白拿生态人设。
5. **药盒式一次性指令**（🟢 小）：托盘加"对下一句下指令"，用完即焚。
6. **MCP 客户端**（🟡 大）：让她能动手。⚠️ 先想清权限边界（文件系统/终端是高风险），
     
   建议**默认关 + 逐 server 授权**，照规矩 24（打扰类/占资源类默认不勾选）。
7. **语气基线**（🟡 中）：`speech.js` 顺手存能量/语速，与用户自身基线比较。
8. **主动时机升级**（🟡 中）：引入信息增益判据（没话找话就别开口）。

## 第 15 轮来源清单（全部经 api.github.com 核实存在）

```
https://github.com/DasterProkio/awesome-ai-companion         1063★ （生态地图，目录=checklist）
https://github.com/inni918/warashi                            120★ （三层长期记忆，最对口）
https://github.com/nanlingyin/soullink-emotion-sdk            168★ Apache-2.0（FACS/AU+覆盖率）
https://github.com/JianguSheng/yuns-desktop-pet               141★ MIT（MCP + 视觉分析）
https://github.com/ayangweb/BongoCat                        24166★ （跨平台桌宠工程规范）
https://github.com/OpenPetsHQ/openpets                       1330★ （插件 SDK 分层仓库）
https://github.com/LorisYounger/VPet                         7030★ （已参考过 A-B-C 交互）
https://github.com/morettt/my-neuro                          1396★
https://github.com/SlimeBoyOwO/LingChat                      2395★
https://github.com/jofizcd/Soul-of-Waifu                     1421★
https://github.com/ChaozhongLiu/DyberPet                     1006★ （PySide6 桌宠框架）
https://github.com/ClaraShafiq/jiwen                                 （mood 蓝本之一，已落地）
```

（同节收录、值得单列：revive-companion 泊松时机 / ears 语气基线 / gaze 屏幕感知 /
  
voice-familiarity 说话人 / OptMem 二叉树 / DuduLove 防重复 / pilulier 药盒 /
  
character-card-spec-v3 角色卡 / Hindsight 四路检索 / moraine-home 双方确认）

---

# 第 16 轮：surfcore / dsh-pet-indesktop 定向复盘（2026-10-28）

> 起因：用户点名两个仓库「有值得借鉴的吗」。本轮**只调研不执行**。
>
> 方法：`api.github.com/repos/<o>/<r>` 核元数据与 `default_branch` → `git/trees/main?recursive=1`
> 列全量文件树 → `raw.githubusercontent.com` 拉 README 与指定 guide（**不 clone、不读第三方源码**，
> 只读文档与协议）。两个仓库均核过存在、非 fork、未归档。

## 16.1 先纠正两个预期

1. **surfcore 不是桌宠**。它是 QQ ↔ DeepSeek Harness 的桥（原 `Derpyu520/qq-bridge`，3104★，仍在更），
   另带 B站 与一个**桌宠子系统**——但那子系统是「给外部桌宠用的胶水」（`host.json` 发现 +
   `host-token` + 回环 pet-api + `since`/`bootId` 长轮询），不是形象与渲染。21★、38 commits、
   2026-10-26 见库。
2. **dsh-pet-indesktop 是 11.3「不采用」的修正认知**。11.3 判 dsh-pet 族不采用的理由（序列帧/WebM
   路线）依然成立；但 MerZlin 这个 fork 已长到 **2549★ / v4.3.1（2026-10-17）**，工程纪律与几个
   具体机制**值得单记**——「用不用它的技术路线」与「抄不抄它的机制」是两件事。

## 16.2 🔴 surfcore：记忆卡（对我们 G19 最有用的一节）

`docs/guides/MEMORY_CARD.md` + `lib/pet-purpose.js`。两张卡分工：**衰减卡**（`memory-card.*`，唯一
注入提示词）与**全量档**（`memory-card-full.*`，永久保真、永不注入，只供检索/回忆）。

**A. 重要度 = 纯函数打分，不调模型**

`scoreMemory()`：基础 +8；主人私聊 **+42**、主人在群里 **+32**；直接对她说 +8；情绪浓度 +0~24
（强词 8/个、普通情绪词 3/个、感叹号 1）；「第一次/最早」**+30**（且与主人相关直接 100 并置顶）；
约定/承诺 +16；矛盾/道歉/和好 +14；关于自己 +5；太短 −12；夹 1~100。
`minOwnerImportance`（默认 65）以上的主人记忆**永不忘**，最差保持「清楚」。

→ 价值不在权重数字，在于**确定性**：可单测、可解释、可回滚，跟我们 mood 的 `step()` 同一路数。

**B. 四档清晰度，每天最多降一档**

```
vivid 清晰 → clear 清楚 → fuzzy 模糊 → trace 只剩印象 → 遗忘（删正文，只留 stats.forgotten 计数）
```

`targetClarity()`：`retention = importance + min(12, recallCount×2) + 最近加成(7 天内 +18 / 2 天内
被提到 +8) − 时间惩罚(过 fuzzyAfterDays 后每天 −0.35；主人重要记忆每天只 −0.12)`。
`pinned` / 第一次永远「清晰」；主人重要记忆 retention 有 55 下限。被再次提到会更新 `lastSeenAt` /
`recallCount`，次日可能回升一档（复习效应）。

🔴 **`forgetAfterDays`（默认 60 天）到期也不直接删**：目标设为「遗忘」，但仍每天走一档，
走完才真删。**离线多天会补跑连降，上限 30 天**，不会因为停机就停止遗忘。

→ 与规矩 34「离线补漂与实时 tick 同一个 step()」是同一类坑的同一套解法（别人独立验证过）。

**C. 「最初 / 初次相遇」是独立于「重要」的第二条轴**

只算与主人的互动，窗口 = 首次主人互动起 30 天，概率 `0–9 天 0.90 / 10–19 天 0.55 / 20–29 天 0.30 /
≥30 天 0.03`，且用记录 id 做**稳定散列**（不是每次随机）；命中者最差保持「清楚」，不参与容量压缩
与淘汰；渲染时单独成区（`## 初次相遇` / `## 最初的日子`），不与「重要」混排。

**D. 容量告警 80/90/100% + 一键压缩**，只作用于衰减卡；全量档软上限、永不自动删。

## 16.3 🔴 surfcore：主动搭话的两个工程细节

**A. 先记账，后生成**（`lib/pet-purpose.js:491-493`）

```
选完目的 → markPurposeDelivered 写「已投递计划」→ saveState
        → 调模型（几秒）→ 成功 applyPurposeOutcome('sent') / 失败 'failed' / 空 'silent' → 落盘
```

顺序是**刻意反直觉**的：先登记再花 token。进程在生成中途被杀，状态文件留下
`lastOutcome='pending'`，下次 `loadState()` 把它改判 `interrupted` 并把 `nextFireAt` 归零 ——
**不会出现「以为发了其实没发」**。我们现在是「成功才记账」，kill/断电会丢一次统计口径。

**B. 零副作用 preview**：`preview()` 真读素材、真算驱动、真选目的、真拼提示词，但**不投递、不写
状态、不调模型**。调闸门顺序时最省事。

**C. 载体（carrier）在包装层、引擎纯逻辑**：`purpose-engine.js` 全文不含 `carrier`/`modality`/`pet`
字样，QQ 与桌宠两侧各自 `return`；切换载体靠配置 + 各自 tick，不用重启进程。
→ 与我们的「依赖单向、注入 getter」同源，已符合。

**D. 具名 reason 表**：`busy / chat-disabled / carrier-qq / disabled / focus / llm / pet-offline /
no-material / no-purpose / llm-failed / silent / deliver-failed / error` —— 每个早退都有稳定名字。
我们 proactive 早退目前只写日志字符串，**具名 reason** 便于 verify 断言与用户可见解释。

## 16.4 dsh-pet-indesktop：主动识屏的完整参数（→ G2）

README「主动识屏陪伴」（Windows + Chat 版，**默认关闭**）＋「看看屏幕」：

- 触发：**白名单应用切换**（不是轮询屏幕内容）；闸门 = 停留时长门限 / 闲置判定 / 冷却间隔 /
  每日上限 / 免费模型优先 / **dry-run 验证模式**。
- 截图：**只在内存中压缩处理、直接发给视觉模型、不写本地文件、不保留副本**；最长边 **768px**、
  JPEG **70**；4 秒冷却防连点。
- 上下文：前台窗口「程序名 | 标题」一并送；结果用桌宠口吻一句话冒泡，**并回写一条
  `[看看屏幕] 前台窗口：…` 进当前会话**（可继续追问；聊天窗未开则只冒泡不写）。
- 计费口径：界面明写「每次都会按一次视觉模型请求计费，像素折算 + 输出 token」。
- Privacy 承诺可借的措辞：OCR **在本机子进程离线跑、用完即退，图片与识别结果不出本机**。

⚠️ 与 15.4 的 `gaze`（滚动 JSON 上下文）不是一个路子：它只做「切应用」这一个事件源，更省，
也更贴我们（`fullscreen.js` 已经在前台窗口上了，缺的正是这套闸门）。

## 16.5 dsh-pet-indesktop：只读 JSONL 的 agent 事件协议（→ 工作状态外扩）

`docs/AGENT_LINK_PROTOCOL.md`。纯本地文件追加写 + 增量读，**全程不访问外网**：

```
<config.dir>/agent-events/<agent>.jsonl
{"ts": 1750000000.0, "agent": "myagent", "event": "PreToolUse", "tool": "bash"}
{"ts": 1750000000.0, "agent": "myagent", "state": "working"}     // state 优先于 event
```

六态统一词汇：`thinking / working / attention / error / idle / sleeping`。
事件名映射兼容 Claude Code hooks：`SessionStart|SessionEnd→idle`、`UserPromptSubmit→thinking`、
`PreToolUse|PostToolUse→working`、`PostToolUseFailure|StopFailure→error`、`Stop|SubagentStop→attention`。

四条读方保证（review 时该问的就是这些）：
1. **byte-offset tail，不回放历史事件**；文件不存在时静默空转；半行缓冲不丢事件；单次读取有界 64KB。
2. **表外事件名一律忽略**（绝不默认当 working，防 transcript 类密集写入过度触发）。
3. 写方纪律：连续相同状态**不重复落盘**（重复行会占住换帧节流位）；>1MB **轮转只留一代**；
   写失败**静默放弃**（联动不能影响 Agent 本体）。
4. 隐私红线：只写状态/事件名/工具名，**不写代码内容、命令全文、文件内容、屏幕信息**。

→ 我们的「工作状态」已有同一层意思，但事件源是自己家的；补这条 = **任何能往文件追加一行的
Agent 都能驱动她**（零代码接入、默认关、天然 fail-open），正好接上 11.11 的 WorkBuddy 钩子情报。

## 16.6 dsh-pet-indesktop：三个小件

- 🔴 **置顶看门狗**：Windows 上 explorer 重启、分辨率/DPI 变更、休眠唤醒**会偶发丢置顶**，它每
  **30 秒**自检、丢了就重置。我们的开发窗口没出过，但用户机器上「她突然被别的窗口盖住」很可能
  就是这个 —— **成本半天，先量再决定**。
- **入口不可用就置灰 + 行内写明原因**：找不到的播放器条目置灰并写「未找到，可在此手填路径」；
  「自动检测」每点一次都重搜、本次没扫完的行显示「未完成」而不是「没找到」；手填路径**以它为准**，
  文件不存在就如实报错、**不偷偷回退自动搜索**。→ 规矩 24「开关关掉不许点了没反应」的实现细则。
- **隐藏时 CPU≈0**：隐藏即暂停动画解码与活动定时器。我们全屏静默已降到 1fps，思路一致。

## 16.7 明确不搬（定位冲突，不是质量问题）

可编排右键菜单 + 实时预览、多宠孵化（单进程多窗 + 共享解码链）、四个音乐播放器入口、DeepSeek
余额、每日一签、歌词对齐、节日提醒、抓帧率（presentmon）。它在一只桌宠上堆了 7 个以上功能域，
与「安静陪伴 + 两个菜单都要短」（规矩 5）正面冲突。

工程纪律层面可对照补的只有一条：它把**行数预算做成 `tests/test_architecture.py` 机器守卫**
（`window.py` 处于「只许瘦不许胖」公约下）。我们的 `verify-*.js` 已是同类，可考虑补一条
**main.js 体量断言**。

## 16.8 许可与可信度备注

| 仓库 | 许可 | 备注 |
|---|---|---|
| Mieksido/surfcore | **`NOASSERTION`**（非标准开源协议；另有 RULES.md 谈第三方 EULA） | **只看文档、不搬代码**，引用思路也要注明来源 |
| MerZlin/dsh-pet-indesktop | **MIT**（代码）＋ `THIRD_PARTY_NOTICES.md`（素材/二进制） | 代码可参考，**素材不可搬**（WebM 来自上游项目） |

两个都**不影响主线**：不改 Electron → Tauri 迁壳优先级，也不改「单模型 + 安静陪伴」定位。

## 16.9 本轮结论（按性价比）

1. **G19 记忆 Phase2**：抄「四档清晰度 + 每天一档 + 离线补跑 + 重要度纯函数 + 初遇独立轴」这一整套
   —— 本轮最大收获，且与我们既有的 mood/衰减层同构，不引入新范式。
2. **proactive「先记账后生成」+ 具名 reason + 零副作用 preview**（半天到一天，改动在搭话路径，
   不动渲染层）。
3. **G2 屏幕上下文**：拿它的闸门与隐私口径（768 / JPEG70 / 内存不落盘 / 4s 冷却 / 每日上限 / dry-run）。
4. **工作状态外扩**：只读 JSONL（六态 + 表外忽略 + 静默失败 + 轮转）。
5. **置顶看门狗**：先量有没有丢置顶，再决定要不要那 30 秒自检。

## 第 16 轮来源清单（全部经 api.github.com 核实存在）

```
https://github.com/Mieksido/surfcore                            21★  NOASSERTION（QQ↔DSH 桥 + 桌宠胶水）
  docs/guides/MEMORY_CARD.md           记忆卡：评分 / 四档清晰度 / 遗忘 / 容量
  docs/guides/SUBSYSTEM-PET.md         桌宠子系统：闸门顺序 / 先记账后生成 / preview
  docs/guides/BOUNDARIES.md            能力边界与不承诺清单
https://github.com/MerZlin/dsh-pet-indesktop                  2549★ MIT（PySide6 + WebM，v4.3.1）
  README.md                            主动识屏参数 / 看看屏幕 / 已知限制 / 性能与内存
  docs/AGENT_LINK_PROTOCOL.md          只读 JSONL 六态事件协议
上游（仅核对存在）：
https://github.com/Derpyu520/qq-bridge                        3104★（surfcore 的桥代码来源）
https://github.com/PC2005-cloud/dsh-pet                       4523★（dsh-pet-indesktop 的上游）
```

---

# 第 17 轮：挂件↔大脑桥接、说话闸门、上下文游标（2026-10-29）

> 起因：用户甩来五个 GitHub 链接问"有什么值得借鉴的"。**本轮只调研，未写任何产品代码**。
> 全部经 `api.github.com` 核了仓库存在、默认分支、文件树、README 与 **LICENSE 原文**（不是 spdx 标签，见 §17.8）。

| 仓库 | ★ | 许可（**读 LICENSE 原文**） | 是什么 |
|---|---|---|---|
| `Atoll92/agent-standup` | 332 | MIT | 只读 Claude Code / Codex / Vibe **已经写好的本地会话文件**，零 token 渲染成"团队电话会议"动画 |
| `MerZlin/dsh-pet-indesktop` | 2679 | **MIT**（第 16 轮已知） | Python/PySide6 桌宠巨兽；本轮看的是**新出来的**发行/接入结构 |
| `TCX123-a/MiAiCoding` | 105 | **MIT**（GitHub 标 `NOASSERTION`，误判） | Electron+Vue 编程学习桌面端，内嵌一只桌宠 |
| `Yuuyuko-uu/dsh-fish-buddy` | 4 | MIT | 小鲸鱼挂件 + DSH 插件：听/看/说 + 陪看字幕 + 弹幕 + 截图 → 桥进 LLM 会话 |
| `vvolhejn/samuel` | 120 | **GPL-3.0** | Pink Trombone 声道模型 + 从语音学嘴型 |

## 17.1 dsh-pet：原有结论之外的**新**结构

第 16 轮已借走"识屏闸门 / 只读 JSONL 六态 / 置顶看门狗"。本轮补的是它**后来新长出**的三样：

**① `packs-index.json` —— 角色包分发清单（→ 对照我们的 `models.zip`）**
`schema` 版本 + 每 part 的 `bytes` / `unpacked_bytes` / **`sha256`** + **三个 URL**（官方 Release / `mirror.ghproxy.com` / `gh-proxy.com`）+ **`app_min`（最低宿主版本）** + `pipeline` / `format` 字段。
→ 我们 Release 里挂的那个 `models.zip` 现在**既没校验也没镜像**。这套字段可以直接照搬，`sha256` + 多镜像对国内下载体感差别很大。

**② `integrations/{dsh-pet-bridge, hermes-pet-bridge}` + `docs/AGENT_LINK_*`**
桥有两套（自家 / hermes）。协议细节见 §16.5，本轮新增的事实是它在 **2026-10 做过一次减法**：删掉了 mux 订阅与 `/api/respond` 等交互回写，**审批/提问不再由桌宠受理**，回到宿主 UI 完成 → **纯单向**。

**③ `android/` + `docs/ANDROID.md`** —— 它已经有一份安卓端口。暂与我们无关，记一笔：Electron 壳的迁移论证（`docs/tauri-migration.md`）将来可以对照它多端化的成本。

## 17.2 🔴 fish-buddy：字幕白板「游标式投递」（→ backlog ① 屏幕上下文 / ② 长期记忆）

最高价值的一条。它的注释里连改版动机都写了，等于把决策过程摊开给你看。

**0.0.9（2026-10-26）的关键反转：从"按时间窗截一段"改成队列 + 游标。**
- 每条字幕进队时取一个递增**序号**；白板只拼 `序号 > 已发到` 的那些；**只有 `turn/end` 真正到来，才把游标推到本轮拼到的位置**。
- 原话列的三条好处：中间隔一小时没说话也不丢句；同一句不会被塞两遍；全程本地数字运算**零 token**。外加 README 那句：**不写进对话历史，所以上下文不会越看越厚**。
- 常量：`队列上限 = 400`（再多从最旧的丢，并记「丢了 N 句」）、`单轮最多 = 80`。
- 1.1.1：陪看停了 → 清空积压，但**只清内容不重置序号**（游标跟着 `下一条` 走，否则下一轮会把旧的当成新的再发一遍）。

⚠️ **它踩过的坑，我们照抄时能免**：白板**必须用 `context()`，不能用 `section()`** —— `section` 会进系统提示词并被宿主做 `{{…}}` 变量替换，而台词和代码片段里出现 `{{` 就炸。
⚠️ **它自己的文档漂移**：README 写"最近 90 秒、最多 40 句"，代码里是 `400 / 80`。**以代码为准** —— 这是规矩 22 的反面教材。

→ 落点：backlog ① 接通"她在看什么"时，别用"塞最近 N 条进 system prompt"，用**队列 + 游标 + turn/end 推进**。

## 17.3 🔴 fish-buddy：`要搭话()` —— backlog ⑧ 缺的那条判据

它改了三版，每版都注明了为什么：

1. 固定间隔 → **1.0.3**："固定 30 秒会显得很规律" → ±35% 抖动
2. → **0.2.4（2026-10-27）**：还是太规律 → **区间真随机**：下限 = 设定值（最少 5s），上限 = `max(下限×4, 120s)`
3. **1.0.3**：`turn/end` 一到就**重置计时器** —— 否则"她刚回完一句、紧接着又到点自己说一句"，听起来像在自言自语

四条硬条件（缺一不可）：开关开着 · **`有字幕在流`（注释原话："不对着黑屏说话"）** · 距上次够久 · 骰子掷中。
另有 `冷却最短秒 60 / 最长秒 150`（两条自发消息之间，每次在区间内重掷）、`安静秒 8`（算她没在说话 → 截图直接发）。
`要搭话(o)` 是**纯函数**，靠传 `浮` 参数让测试拿到确定值 —— 跟我们 `verify-*` 的写法同一套路。

→ 🔑 **"有字幕在流才开口"就是 backlog ⑧「主动时机加信息增益」的那条判据**，人家已经落地验证了三版。

**顺带记下它的协议与 self-report 边界**（好事，省我们自己编）：
`POST 127.0.0.1:8777/hands/say {"text"}` → 送进绑定会话；回话 `POST <回调>` 但**只递「挂件叫起来的那一轮」**（你在宿主里自己聊的不回推）；已知边界三条：端口启动时定死要重启、**会话得在宿主里打开过一次**否则找不到、每送一句 = 一轮模型请求 = 花额度所以**别做成一句一塞的刷屏**。

## 17.4 🔴 MiAiCoding `src/main/dshpet/say-gate.ts` —— 给「搭话三道闸」补两条

这个文件是我们现有做法的**第三方独立印证**，另外多出两条我们没做：

- **闸门必须收敛到所有写方的唯一实现**（它的修正案 C2：只包 `sayText` 会漏掉 `whisper/plead` 那条路，于是把两个写方收敛进 `writeSayLeaf()`）——对应我们的规矩 27。
- **判定逻辑单独成文件、不 import electron**，理由是"host.ts 顶层 import electron，vitest 进不来 → 判据只有真机探针没有机器证据"。**这正是 `wheel-geom.js` / `bubble-menu-geom.js` 的同一动机，这次在别人仓库里撞见了同一答案。**
- 🟢 **fail-open + 记账：读不到读数（`vitals` 叶子还没写过）⇒ 放行 + 留一行日志。** 原话："桌宠突然变哑巴比多说一句糟得多"，而那行日志要抓的是**「以为闸门在保护、其实从没生效」这种假绿** —— 就是我们反复讲的负对照。
- **白名单逐格给来源**（不许"顺手加几个"），四类：契约点名 / 被既有测试钉死的语义 / 已付钱的回应（**正在路上的回复被静默 = 白烧用户的 token**）/ 对用户动作的**即时应答**（应答 ≠ 主动出声）。并且把**反例也写清**：`spin`（连学彩蛋，庆祝性质）与 `nag/nuzzle`（主动催饭）**不在**名单里。

→ 我们的三道闸（`quietHours` / `maxUnanswered` / `media`）建议加一条：**读数取不到 → 放行 + 记账**。

## 17.5 MiAiCoding：需求数值经济（**可选项，有气质风险**）

`src/main/pet/store.ts` + `src/main/rewards/` 撑起喂食 / 饱腹度 / 好感度 / 跑腿 / 大白饭经济。这是"桌宠为什么值得天天打开"的那一层，我们目前**完全没有**。
⚠️ 但它的母体是学习 App（"你刚干了活，这是回执"），搬到我们这儿就变成"她记账" —— 跟"安静陪伴 + 她不作弊"的气质有张力。真要加，得把数值**接到 `mood` 的 valence/energy 上**，不能让她开始要饭。

## 17.6 agent-standup：只借两点，别看它的 UI

它 ~335 个文件里大半是视频/品牌/商业售卖，**跟桌宠无关**。有价值的两条：

1. **`attention` 这一档的最强信号是"向你提问 / 等待审批"** —— 它据此做出 "who needs you"。我们的 `workState` 现在只有对话生命周期那几档，**没有这一档，而它最值钱**。这也是 `agent-standup-band`（只读 `~/.claude/sessions`、**零 Node 依赖、不发包**）唯一做的事 —— 轻量版可以先做。
2. **闪避而非拦截**：背景音乐在角色说话时淡出、说完淡回。我们的 `media` 现在是"Playing → 主动搭话延后 30s"。淡出更好听，也更符合"她在同一间屋子里"的设定。

## 17.7 samuel：GAP 思路存档，现在不做

`video → 声道参数` 的学习式口型。我们只有一个 `P.MOUTH_OPEN`、多跑一个 Python 服务、还是 **GPL-3.0** → 现在算不过来。等哪天真要做口型，先读他两篇博客（2026-08-17 怎么做模型、2026-10-22 怎么做 TTS），**代码别碰**。

## 17.8 许可核对：本轮最重要的方法教训

| 仓库 | GitHub `spdx_id` | **LICENSE 原文第一行** | 结论 |
|---|---|---|---|
| MiAiCoding | `NOASSERTION` | `MIT License / Copyright (c) 2026 miai` | **可搬**（注意 `LICENSES/` 里有第三方 MPL-2.0） |
| dsh-pet-indesktop | MIT | MIT | 代码可搬、素材另论（第 16 轮已记） |
| fish-buddy | MIT | MIT | 可搬，**但 `app/assets/` 角色图/气泡框/弹幕框作者明说"不单独授权二次使用"**（内含 PP-OCRv6 = Apache-2.0、站酷快乐体免费商用）→ **借机制，别碰图** |
| agent-standup | MIT | MIT | 可搬，但没什么可搬 |
| samuel | GPL-3.0 | GNU GPL v3 | **只读不搬** |

🔑 **GitHub 的 `license.spdx_id` 会误判为 `NOASSERTION`。以后涉及"能不能搬代码"，一律 `GET /repos/{o}/{r}/contents/LICENSE` 读全文第一行**，不以 API 摘要字段为准。（这正是用户那条"两个来源互相矛盾"的抓法：_FILE 说 MIT，API 字段说没有 —— 矛盾本身就是信号。）

## 17.9 本轮结论（按性价比）

1. **① 给 ayan-3d 大脑定传输层** —— 照 dsh-pet 的 JSONL 单向总线（第 16 轮 §16.5）+ 本轮新知的"2026-10 减法后纯单向"。**先把 `attention` 这一档补进 `workState`**。
2. **② `要搭话()` 落到 `proactive`** —— 区间真随机 + **"有内容才说"** + `turn/end` 重置计时；同时按 §17.4 给三道闸加 **fail-open 记账**。
3. **③ 白板游标** —— 排在①通了之后才有意义。
4. **`packs-index` 的字段抄进我们的 `models.zip`** —— 半天，独立可做。
5. §17.5 需求经济**先不做**（气质风险）；§17.7 samuel **不做**。

> ⚠️ 与第 16 轮 §16.7 的关系：那一节把 dsh-pet 的**产品功能**"可编排右键菜单 + 实时预览"列进"明确不搬"（与规矩 5「两个菜单都要短」正面冲突）。本轮发现的 `docs/CONTEXT-MENU-RESEARCH-AND-REFACTOR-2026-08-25.md` 是它的**调研/工程记录**，不是那个功能本身 —— 其中引了 Apple HIG 与 Windows 菜单指南两条转述值得我们看："只为高频、标准或能清楚表达的命令用图标；含义模糊的图标增加视觉噪声，宁可不显示""相似命令组用一个引导图标，不要给每个相似条目重复相同图标"。**参考价值≠搬功能，这条边界别混。**

## 第 17 轮来源清单（全部经 api.github.com 核实存在，含 default_branch / 文件树 / LICENSE 原文）

```
https://github.com/Atoll92/agent-standup                       332★  MIT   v1.42.0
  README.md                      零 token / 只读 ~/.claude/sessions、~/.codex/sessions、~/.vibe/logs/session
  plugin-band/                   只读 sessions 的轻量版，无 Node、不发包
https://github.com/MerZlin/dsh-pet-indesktop                  2679★  MIT
  packs-index.json               角色包分发清单（sha256 + 三镜像 + app_min）
  integrations/dsh-pet-bridge/   自家桥插件
  integrations/hermes-pet-bridge/ hermes 桥插件
  android/ + docs/ANDROID.md     安卓端口
  docs/CONTEXT-MENU-RESEARCH-AND-REFACTOR-2026-08-25.md  菜单图标/分组调研 + 双模板→单模板退役记录
https://github.com/TCX123-a/MiAiCoding                        105★  MIT（API 标 NOASSERTION）
  src/main/dshpet/say-gate.ts    归零静默闸门 + 白名单四类来源 + fail-open
  src/main/pet/store.ts          需求数值（喂食/饱腹度/好感度）
  src/main/rewards/              奖励回执
  build/dshpet-patch.mjs         vendor 第三方桌宠引擎的方式（带测试）
https://github.com/Yuuyuko-uu/dsh-fish-buddy                    4★  MIT
  lib/host.js                    字幕白板（游标式）/ 要搭话() / 配置默认值
  lib/client.js                  挂件侧对接
  app/{ear,ocr,watch_ui,danmaku,ball,bubble}.py  语音 / OCR / 陪看 / 弹幕 / 球 / 气泡
  tests/宿主半边.mjs             18 项，真起 http 口子发请求，不碰真实宿主
https://github.com/vvolhejn/samuel                            120★  GPL-3.0
  README.md + Pink-Trombone/     声道模型；pocket-tts/ = Kyutai Pocket TTS（MIT）
  博客 2026-08-17（怎么做模型）/ 2026-10-22（怎么做 TTS）
```

---

# 第 18 轮：`PC2005-cloud/dsh-pet` —— 106 段视频动画是怎么「组合」的（2026-10-29）

> 起因：用户「感觉这个宠物方案也不错，**每个动作表情都是一个动画，还能组合起来**」。
> **只调研，未改产品代码。** 全部经 `api.github.com` + raw 核实：`default_branch=main`、4733★ / 361 fork、
> 794 个 blob、`package.json` v0.3.8、**106 个 `.webm` 合计 51.8MB（均 501KB，194KB–1.3MB）**、整仓 136MB。
> ⚠️ **别和 `MerZlin/dsh-pet-indesktop`（2679★，Python/PySide6）混**：同名不同源，第 16/17 轮引的是后者。

## 18.1 先纠正一个直觉：它的「组合」在时间轴上，不在画面上

- 每段动画 = **一整只角色的 10 秒视频**（640×360 VP9-alpha webm）。片段之间只有「换源」，**没有图层叠加**。
- `src/client/pet/animation/animation.ts`：A/B **双缓冲**，两个 `<video>` 轮流当前台，`loadeddata` 后 swap，
  旧元素摘 `is-front` + 清 `onended` + `pause()`。
- 所以做不到「边走路边挥手」：`moves` 池里的「螃蟹走路」**本身就是一段带腿的完整动作**；
  「走路 + 挥手」只能再生成一段。**动作数 O(N)，不是 O(N×M)**。
- 真正的「叠加」只有**程序化变换**：Q 弹 `src/client/pet/motion/squash.ts`、抛掷 `motion/flight.ts`、
  走位 `motion/walk.ts`、`scaleX(-1)` 镜像 —— 套在视频元素上的 transform，不改片段内容。
- 🔴 **代价：表情不是独立维度。** 它没有「微笑 / 生气」参数，表情烘在片段里 →
  「生气 + 挥手」也得单出一段。我们「16 字段 × 8 情绪 + `EMO_SPEED` 错峰插值」那套连续表情，这条路给不了。

> 一句话：**它用「表情不可组合」换来「素材线性增长」**。这正是「状态爆炸」没发生的原因，
> 也是我们不能直接照搬的原因（→ §18.6）。

## 18.2 最值得抄的一层：配置即调度（`dsh-pet/assets/config.jsonc` 241–361 行）

| 池 | 约定（原文要点） |
|---|---|
| `idle` | 待机池，等概率抽 |
| `turn` | **每一项都必须是「播完会翻转朝向」的动画** → 转向靠 `facing` 镜像，没有真转身 |
| `drag` | 每项必须是「被无形抓起悬空」的姿势 |
| `clicks` | 点击回应，5 段随机 |
| `moves` | `default{minDist,maxDist,margin,leadSec,tailSec}` + 每动作 `params` 覆盖；距离以「基准宠物宽 462px」等比缩放 |
| `categories` | 5 类：小动作 20 / 玩耍 20 / 吃什么 16 / 时节 14 / 文字 10；`noMirror` 标「带文字、镜像会颠倒」 |
| `events.balance` | 6 档，`index = p===100 ? 5 : ⌊p/20⌋` |
| `events.workStatus` | 6 档 = thinking / working / result / waiting / success / error，🔴 **「只可追加到末尾」**（中间插档会让已生效配置档位错位） |
| `events.whisper` | 3 段，按 `eventsRefreshSec.whisper` 周期抽 |

**权重**：`animationWeights{idle:10, turn:5, move:5}` + 分类 weight 合计 = 100；
`fixedEnabled`（宠物固定）时 turn/move 权重按 0 算、份额**自然**落到小动作 —— **不做归一化**，idle 绝对概率原样不动。

**播完决策是纯函数**，两端共用同一份（浏览器半侧 + Electron helper 不会分叉）：
- `src/shared/pickers.ts`：`pick` / `pickSlot` / `poolIncludes` / `rollKind` / `pickWeightedCategory`。
  细节值得学：排除当前避免连抽，**排除后池空则退回原池**（宁可重复也不返回 undefined）。
- `animation/cues.ts`：`decideEndedCue` → `work-rotate`（档内换下一个候选）/ `work-replay` / `event-done` /
  `turn` / `interaction-done` / `random`。
- `animation/next-animation.ts`：掷骰结果 + 走位尝试 → 「切哪个动画、日志算什么类别」，**不碰 ref、不 setState**。

## 18.3 素材规约比代码更硬（`prompts/桌面宠物 10 秒动作提示词.md`）

- 全库统一构图常数：头顶 **20%** / 脚底 **85%** / 左右 **25%–75%** / 任意一边安全距 **10%**。
- **首帧与第 10 秒必须回到同一张标准正面站立**，道具「无→有→无」闭环 → 循环衔接才不闪。
- ⚠️ 这是**提示词工程锁死的，不是代码保证的**；10 秒是硬规约，片段长度不一致就没法对称。
- 管线（`MAKE-YOUR-OWN-PET.md`）：绿幕 mp4 → 水印遮罩 → HSV 抠像（**作者全部改走 PR 手工遮罩**）→
  归一化 2160×1215 → 640×360 → webm。106 段手工。
- Safari/WKWebView **不认 webm alpha → 黑底**，得单独发布 HEVC-with-Alpha `.mov`（`scripts/encode_hevc_alpha.sh`）+ 另一个 Release tag。

## 18.4 工程细节（小而硬，都能对上我们的实现）

1. **`loadeddata` ≠ 开始出画**，要等 `play()` 兑现才回 `playing`。
2. **`ended` 只认 `is-front` 元素** —— 后台元素残留的 `onended` 会掐断当前动画，换源时先清 handler。
3. 加载失败 / 超时（10s）**必须释放 pending**，否则防重分支（同目标直接 return）把它永久吞掉 = **「点了没反应」**。
4. 换源走 `fetch → blob`（`asset-loader.ts`），绕开 `<video>` 流式加载在自家 WebServer 上的 stalled；
   blob 按槽位释放，**迟到的加载结果按世代号丢弃**（与我们规矩 16 的代际令牌同构）。

## 18.5 代价 / 不适合我们的地方

- 素材 51.8MB（我们模型几 MB）；加一段动作 = 一次 AI 生成 + 一次人工抠像，不是改参数。
- 无独立表情、无视线跟随、无真转身（只正面 + 镜像）、无口型（我们 TTS 有 `verify-lip`）。
- 与「对话时按情绪插值」正面冲突：它换表情 = 换整段视频。
- 🔴 **许可**：代码 MIT；**素材（动画 / 提示词 / 源视频）「允许开源使用、禁止商用」；形象 CC BY-NC-SA 4.0**
  （README「许可」段原文）。→ **一行素材都不能进我们的包，只有 MIT 的工程结构可借**（规矩 29）。

## 18.6 🔴 订正 `docs/custom-model-plan.md` §10.2 的 D 行

上一轮把「D. 序列帧 / WebM」判成「已批判（状态爆炸）」。**这个判据不完整**：
它没有在状态上爆炸，是因为**放弃了表情维度**（§18.1）。D 路线真正的判据是：

> **「是否需要一个足够大的状态空间（表情 × 动作 × 朝向 × 口型）」**
> - 需要 → 视频方案 O(N×M) 必爆，维持排除；
> - 只要动作（表情烘死）→ 视频方案完全成立，作者已用它做到 106 段。

我们属于前者（16×8 情绪 + 视线 + 口型 + 摸头 A-B-C 全是参数级）→ **结论不变，但理由要换掉**。

## 18.7 本轮结论（按性价比）

1. **抄调度层（立刻可做）**：动作池 + 权重掷骰 + 事件档位数组 + `decideEndedCue` 式纯函数。
   落地形态：`profiles/<m>.js` 旁加一段 `animations`，`motion.js` 的随机动作从 if/else 改成读池；
   `workState` 六态**索引即档位、新档只追加到末尾**（正好接 backlog 里待补的 `attention` 档）。
2. **素材链存档为「第二交付路线」**：`custom-model-plan` §11 的降档路线里，这条比「AI 生成 PSD 再 rig」成熟 ——
   20 段核心动作（idle / turn / drag / click×5 / 工作状态×6）≈10MB 就能撑起一个可用形象。**但产品线不换**。
3. **§18.4 的四条**对着我们的实现核一遍，至少 2、3 两条（「点了没反应」同族）。
4. **不搬**：Q 弹 / 抛掷（我们已有）、右键菜单点播（规矩 5/20 已定稿卡片菜单）、多开宠物互撞（无需求）。

## 第 18 轮来源清单（全部经 api.github.com 核实）

```
https://github.com/PC2005-cloud/dsh-pet                4733★  代码 MIT / 素材禁商用 / 形象 CC BY-NC-SA 4.0
  dsh-pet/assets/config.jsonc            动画池 + 权重 + 事件档位（241-361 行）
  dsh-pet/src/shared/pickers.ts          池抽取 / 权重掷骰 / 档内轮换（双端共用）
  dsh-pet/src/client/pet/animation/animation.ts   A/B 双缓冲换源 + 世代号 + 点播回执
  dsh-pet/src/client/pet/animation/cues.ts       decideEndedCue（播完分支纯函数）
  dsh-pet/src/client/pet/animation/next-animation.ts  掷骰 → 下一个动画
  dsh-pet/src/client/pet/card/motion.ts   Q 弹 / 抛掷 / 走位 装配（= 唯一的「叠加」层）
  dsh-pet/assets/webm/*.webm             106 段 10s 透明动画，51.8MB
  prompts/桌面宠物 10 秒动作提示词.md      构图常数 + 首尾同帧 + 按秒分解
  MAKE-YOUR-OWN-PET.md                   绿幕→抠像→归一化→webm 全流程
```

---

# 19. WorkBuddy 模型接入（2026-10-29，第 19 轮）

> 触发：用户给出三个 DSH 插件（`dsh-workbuddy` / `dsh-workbuddy-bridge` /
> `dsh-llm-workbuddy`）与一个 Cursor 插件组，问「能不能把 WorkBuddy 的模型也接到项目里」。
> ⚠️ 用户给的共享目录（`\\huai_xin\dsh-workbuddy`、`\\xytoki\dsh-cursor-agent`）本机**不可达**
> （`net view` 系统错误 53，主机 ping 不通）→ 结论全部来自**公开仓库源码**。

## 19.1 三条路线，机制各不相同

| 路线 | 怎么拿到"能用的凭据" | 对我们可行吗 |
|---|---|---|
| 插件内**重新登录** WorkBuddy 账号（消耗账号积分） | 插件自己跑 OAuth，token 存它自己的 vault | 可行但要内嵌登录流程（窗口 + 令牌存储），且属"用账号额度"的产品决策 |
| **复用桌面 App 登录态**（桥接） | 读 WorkBuddy 桌面 App 已登录的 token（vault / 凭据库） | 最贴合我们（本地 Electron 桌宠），但**令牌存放位置要读源码确认** |
| 依赖第三方代理 `workbuddy2api` 转协议 | 代理把账号变 OpenAI 兼容端点 | 可行，但多一个常驻进程 + 配置复杂度 |

公开仓库给出的硬事实（`Axiaohungry/dsh-llm-workbuddy`，MIT）：
- 网关：`BASE_URL = https://copilot.tencent.com/v2/plugin`
- 请求头伪装成 CodeBuddy CLI：`user-agent: CLI/<ver> CodeBuddy/<ver>`、`x-product: SaaS`、
  `x-ide-type: CLI`、`x-ide-name: CodeBuddy`、`x-ide-version`；企业账号另加 `X-Enterprise-Id` / `X-Tenant-Id`
- 大陆站与国际站**不通用**（`www.workbuddy.ai` 的 token 打 `copilot.tencent.com` 会 401）
- `dingminhua/dsh-connect-workbuddy`（802★，MIT）走的是"区域优先、新鲜度其次"的凭据挑选，
  并且明确写了 `expiresAt` **不可信**（上游撤销 token 时不会改这个字段）→ 不能按过期时间排序选账号

## 19.2 我们能直接用的那一半（已实现）

WorkBuddy 的**自定义模型**文件是官方文档写明的明文位置：

```
~/.workbuddy/models.json
{ "models": [ { "id": "<模型id>", "name": "...", "vendor": "...",
                "apiKey": "sk-... 或 ${ENV}", "url": "https://host/v1/chat/completions" } ] }
```

- `url` 是**完整接口路径**（不是 baseUrl）→ 导入时必须反剥 `/chat/completions`，
  且**先吃尾斜杠再判后缀**（否则 `…/chat/completions/` 会拼出 `…/chat/completions/chat/completions`）。
- `apiKey` 支持 `${ENV}` 引用 → 我们**不解析**，原样搬（解析就要在进程里持有密钥）。
- 本机这份现在是 `[]`（用户没配自定义模型）→ 菜单里那一条显示为"没有模型"。

配套做了两件**静默失败**型的事（都是踩出来的）：

1. **本地端点免 key**（backlog M1）：旧判定看 `apiKey` 是否为空，选 Ollama/LM Studio 后
   聊天还能通（本地不用 key），但 `proactive` 会一直走预置台词、`memory.extractViaLlm` 永远跳过。
   现在统一走 `isUsable({baseUrl, apiKey})`：**有 key 或端点在本机**才算可用；
   判定只此一处（`llm-providers.js`），主进程与渲染层共用（渲染层拿 `config:get` 的派生字段 `llm.usable`）。
2. **预设一键填**（M2）：9 条 OpenAI 兼容预设（DeepSeek / 通义 / 智谱 / Kimi / 硅基流动 /
   OpenRouter / Ollama / LM Studio / 自定义）。切预设只写 `provider + baseUrl + model`，
   **绝不动已填的 apiKey**；旧配置没有 `provider` 字段 → 按 baseUrl 反查该打勾的那条。

## 19.3 没做的那一半（要单独拍板）

- **账号直连（消耗 WorkBuddy 积分）**：需要①内嵌登录或读桌面 App 的令牌库
  ②伪装 CodeBuddy CLI 的请求头 ③区分大陆/国际区。这属于"借用户账号额度"，
  且请求头伪装是**对着别人的非公开接口**做的，有失效与条款风险 —— 与 Cursor 那条
  「社区逆向协议」的自述同类。**未实现，等用户显式拍板**。
- 真要做的第一步：把用户那两个共享目录复制进工作区（`debug/ref/`），
  按源码确认「桌面 App 的登录态存在哪个文件、怎么解、token 怎么刷新」，再决定要不要碰。

## 19.4 来源

```
https://github.com/dingminhua/dsh-connect-workbuddy      802★ MIT（凭据挑选 / 区域优先 / 额度只读）
https://github.com/Axiaohungry/dsh-llm-workbuddy          88★ MIT（网关地址 + CLI 请求头 + models.json 用法）
https://www.workbuddy.cn/docs/cli/models                 models.json 官方 schema（url 是完整路径）
https://github.com/linguo2625469/workbuddy2api-panel    4609★（账号池转 OpenAI 兼容网关，第三方代理路线）
```

---

# 20. AstrBot / NapCat / 语音网关调研（2026-10-30，第 20 轮）

> 触发：用户甩了四条链接问「有没有值得参考的」。
> 🔴 本轮最重要的收获是**许可核查**，不是技术：两个高星项目**不能碰**。

## 20.1 许可核查（规矩 29 的直接命中）

| 仓库 | star | GitHub API 标注 | LICENSE 第一行/实质 | 结论 |
|---|---|---|---|---|
| `AstrBotDevs/AstrBot` | 44767 | AGPL-3.0 | AGPL-3.0 | ⚠️ **强传染**，抄码要求整个项目 AGPL |
| `AstrBotDevs/astrbot-launcher` | 2425 | MIT | MIT | ✅ 可用（但无参考价值） |
| `NapNeko/NapCatQQ` | **11969** | `NOASSERTION` | **Limited Redistribution License** | 🚫 **禁止** |
| `InariNGT-Ofiicial/gsv-rvc-voice-bridge` | 1 | MIT | MIT | ✅ 可用 |
| `InariNGT-Ofiicial/astrbot_plugin_gsv_rvc_voice` | 1 | MIT | MIT | ✅ 可用 |
| `Him666233/astrbot_plugin_group_chat_plus` | 191 | AGPL-3.0 | AGPL-3.0 | ⚠️ 只借设计，不搬码 |

### NapCat 的许可原文（11969★ 但**不是开源**）

```
Limited Redistribution License for NapCat
Copyright © 2024 Mlikiowa

1. Usage and Reproduction:
   - Unauthorized use, reproduction, modification, or distribution of this code
     is prohibited without explicit permission from the main author.
2. Redistribution:
   - Redistribution of this code is permitted, provided that the full text of
     this license is included, and the source and copyright information is
   clearly stated.
   - Minor modifications and extensions are allowed for redistribution purposes,
     but the modified code must not be publicly released.
3. Non-Commercial Use: ...
```

🔴 **条款 2 明确「修改后的代码不得公开发布」**。我们仓库是 public 的 →
一旦带上它的代码或改过的副本就是违规。再加上它是**逆向 NTQQ 协议**的
协议端，本身踩在平台条款灰色地带。

> 这条再次坐实规矩 29 的价值：GitHub REST 给的 `spdx_id` **只给 `NOASSERTION`**，
> 而实际是一份限制再分发的自定义许可。**11969★ 不等于可以自由使用**。

## 20.2 唯一值得落地的：gsv-rvc-voice-bridge 的「本地网关 + OpenAI 兼容端点」

**它做了什么**：把两个 Python 推理服务串成一条链，对外伪装成 OpenAI 语音接口。

```
GPT-SoVITS (127.0.0.1:9881)  生成源语音
        ↓
RVC (127.0.0.1:8789, 模型常驻)  转换音色
        ↓
网关 (127.0.0.1:8790)
  POST /say              → JSON：音频绝对路径 / 格式 / 时长 / 分段耗时
  POST /v1/audio/speech  → WAV 字节      ← OpenAI TTS 兼容
  GET  /v1/models        → 当前模型 ID
  GET  /health           → 网关与上游存活
```

**对我们的价值**：桌宠现在的 TTS 是 **WinRT 系统语音**（`src/renderer/tts.js`
双引擎）。这套网关模式意味着——

> 只要给 TTS 加一个 **OpenAI 兼容 provider**（`tts.provider='openai'`，
> baseUrl 指向网关 `/v1`），她就能用**自己的角色音色**说话，
> 且**不需要在 Electron 里跑任何 Python 环境**。

这跟第 19 轮刚做完的 `llm-providers.js` 是**同一套模式**（预设 + baseUrl +
apiKey + 一键测试），照抄结构即可，成本很低。

**它自曝的边界也值得抄（都是工程教训不是缺陷）**：
- 网关**没有内建认证**，默认只监听 `127.0.0.1` → 不能暴露公网
- **串行合成**：避免多个请求同时占 GPU（我们桌宠只有一个声音，天然串行）
- `maxChars` 是**文本**限制不是音频时长限制；发送能力由平台适配器决定
- 健康检查（`/health`）**不等于**完整推理成功 —— 我们「真测一句」（M4）
  正是为了避免这个陷阱，两者是同一个教训的两个面

## 20.3 值得记进 backlog 的：group_chat_plus 的「决策 AI / 回复 AI 分离」

⚠️ 它整个项目是 **AGPL-3.0**，抄一行代码都会要求我们整个项目转 AGPL，
我们是 MIT，两者不兼容 → **只能借设计思想，自己实现，不复制粘贴**。

它跑**两次独立的 LLM 调用**，走完全不同的路径：

| | 决策 AI（"读空气"） | 回复 AI（"生成回复"） |
|---|---|---|
| 调用 | `provider.text_chat()` 直连 | `event.request_llm()` 走平台 |
| Hook | **不经过任何 Hook**，不受其他插件影响 | 经过 Hook 链 |
| 系统提示 | 人格（可选）+ 决策指令 | 人格 + 其他插件注入 + 工具提醒 |
| 上下文 | **近期消息摘要（较短）** | **完整格式化历史 + 记忆 + 工具** |
| 输出 | YES / NO | 回复文本 |

**可借的点**：判断"要不要说话"不该拼装完整人格 + 全部记忆 + 全部历史，
那会把最贵的资源浪费在最多数会被丢弃的判断上。

映射到我们：proactive 现在是三道**规则闸**（`quietHours` / `maxUnanswered` /
`media`），可以加一条**可选的决策 AI**——用便宜模型判断"这句话值不值得插嘴"。
正是 backlog ⑧「主动时机加信息增益」。

另两个机制也可借：**群聊等待窗口 GWW**（按**用户粒度**隔离等待窗口，不会
劫持他人消息）→ 对应我们的并发聚合；**频率调整 AI**（按活跃度自适应概率）
→ 比固定 `maxUnanswered` 更贴人。

## 20.4 明确不碰的

- **NapCatQQ**：见 20.1，许可禁止 + 逆向协议双重风险。桌宠是单机桌面应用，
  为接 QQ 引入这个风险，性价比不成立。
- **astrbot-launcher**：MIT 没问题，但它解决的是"用户装不上 Python/AstrBot"
  的问题（引导式安装 + 多实例管理）。我们有 electron-builder + 自动更新，
  没有这个问题 → 参考价值 ≈ 0。
- **AstrBot 主仓 / group_chat_plus 的代码**：AGPL-3.0，只借设计不搬码。
  （这与第 19 轮对 Cursor 逆向协议那条的处理是同一条判据。）

## 20.5 来源

```
https://github.com/AstrBotDevs/AstrBot                           44767★ AGPL-3.0（主仓：插件机制 / 多平台适配）
https://github.com/AstrBotDevs/astrbot-launcher                   2425★ MIT（Rust 启动器 / 多实例管理）
https://github.com/NapNeko/NapCatQQ                              11969★ NOASSERTION → **Limited Redistribution License**（禁止未经授权使用/修改/分发）
https://github.com/InariNGT-Ofiicial/gsv-rvc-voice-bridge             1★ MIT（GSV→RVC 本地网关 + DSH 插件）
https://github.com/InariNGT-Ofiicial/astrbot_plugin_gsv_rvc_voice      1★ MIT（AstrBot 适配：/voice /语音 /voice_health）
https://github.com/Him666233/astrbot_plugin_group_chat_plus         191★ AGPL-3.0（「AI 读空气」：决策 AI / 回复 AI 分离 + GWW）
```

---

# 21. 第三批外部源归档：DSH 系记忆/心情、鲸语、SnowLuma（2026-10-31，第 21 轮）

> 用户给的 7 个地址逐条核实（`api.github.com` 元数据 + README + **LICENSE 原文第一行**，
> 规矩 29）。与第 16–20 轮不同的是：这批里有三个「同生态位直接对照」——
> **Mnemosyne（记忆）↔ 我们的 memory.js**、**dsh-mood（心情）↔ 我们的 mood.js**、
> **鲸语（动作编排）↔ 我们的表情/动作体系**，另有三个一眼可判（SnowLuma 协议框架、
> dsh-pet npm 发行线、DSH 组织全貌）。

## 21.1 总览：七个源一句话判决

| 源 | 星 / 许可（读原文） | 本质 | 判决 |
|---|---|---|---|
| `Pal-AI-Lab/Coopanion` | 2757★ · LICENSE 第一行 **AGPL-3.0-or-later**（REST 标 NOASSERTION 是附加权限条款所致） | Electron 三端 + Cortico 桌宠 | ✅ 已归档 §E.1，本轮补许可实证；不搬码 |
| `DSH-Raising-Plan/dsh-mnemosyne` | 9★ · LICENSE 第一行 **AGPL-3.0**（2026-10-30 仍在更新） | 「证据/时间/情境/状态演化/情绪/纠错」记忆系统 | 🟡 只借设计思想（下 §21.3），不搬码 |
| `lulu23316/dsh-mood` | 3★ · LICENSE 第一行 **MIT** | 心情引擎 + 赛博日记插件 | 🟢 可细读对照（下 §21.4），落点记录 |
| npm `dsh-pet` | 0.3.8 · 33 版 · MIT | 「吃白饭的蓝色大肥鱼」官方发行 | 🟢 发行线信息（下 §21.5），无机制可借 |
| `SnowLuma/SnowLuma` | 3260★ · **NOASSERTION**（未读全文，协议框架非桌宠） | QQ / OneBot v11 / WebUI 协议框架 | ⛔ 非桌宠、非目标赛道（下 §21.6），不碰 |
| `InariNGT-Ofiicial/jingyu-live2d-agent` | 5★ · **根目录无 LICENSE**（只有 `licenses/` 第三方清单） | 「鲸语」：自然语言 → Live2D 动作时间线 | 🟡 无许可=默认保留权利；但**它是大肥鱼模型的官方编排工具**，与本轮 deepfish 接入交叉印证（下 §21.7） |
| `DSH-Raising-Plan` 组织 | 8 个仓库 | dsh-mnemosyne(9★) + 7 个 0★ 插件（context-budget / window-locator / chat-memory-ingest…） | 🟢 组织小、插件零散；`context-budget` 名与 G7 信息增益同族，未展开 |

## 21.2 Coopanion 许可实证（订正上轮 REST 字段）

- REST `license.spdx_id = NOASSERTION` 是**错的读法**：`contents/` 根目录确有 `LICENSE`
  文件，第一行原文：

  > Coopanion is licensed under the GNU Affero General Public License, version 3 or
  > (at your option) any later version, whose text follows, with the **additional
  > permission below**.

  即 **AGPL-3.0-or-later + 附加权限条款**。§E.1 的「AGPL-3.0」判断不变，
  但「NOASSERTION → 读原文」的教训这次又命中一次（第 17.8 节同款）。
- 组织面板：`console/` + `core/` + `app/` + `packages/` + `telemetry-server/`
  —— 发行壳与我们同构（Electron + electron-builder），**不因此改迁壳优先级**。

## 21.3 Mnemosyne：记忆系统的三层模型（AGPL → 只借思想）

> README 全本 33KB，只读文档。核心是**三层记忆 + 三维（时间/空间/情绪）+
> 可解释更新**。与我们 G19/W24/W25 的对照：

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 三层：事实与证据 → 状态与关系 → 演化与应用 | 「记住证据、时间与变化，不是记住结论」；「只有在证据足够时才深入推断，否则保留事实和未知状态本身就是正确结果」 | ✅ 已符合：memory.js 存事实 + 时间 + 清晰度；G19 的「模糊注入前缀」就是"证据不足的形态" |
| 时间感知检索 | 检索要判断「查询针对过去还是现在」「记忆在目标时间是否有效」「有无更新/取代它的证据」「有无未解决冲突」 | 🟡 **可借**：`recallFacts` 目前是"按清晰度/最近度挑"，没有"已被取代"标记 → backlog 新增候选 |
| 可解释的记忆更新 | 重要变更**先生成可审查的变更计划再写入**（新增/更新/合并/取代了什么、依据、影响面、反证、写入后如何验证、失败如何回滚） | 🟡 与 W24 日结（只降不删）同向；"变更计划"比我们的直接改 JSON 重，可作 W3 后置项 |
| 情绪是记忆维度不是标签 | 「允许多种情绪同时存在」「记录强度/置信度/不确定性」「在新证据出现后重新评估过去的判断」；示例：争执后修复关系，不应简化为"这个人容易愤怒" | ✅ 已符合（规矩 22：标签随对话态、decay 回中性，不写死） |

**结论**：AGPL 只借思想；**真正值得抄的一条**是「**已被取代的证据**」这个检索维度
（我们现在没有"这条被新事实推翻了"的状态，只有清晰度降档）。

## 21.4 dsh-mood：心情引擎对照（MIT，可细读）

> 给 DeepSeek Harness 加「情绪 + 日记」。README 关键点逐条对照：

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 六维状态机 | valence / arousal / dominance / engagement / stress / affinity；事件驱动 + 惯性 + **按时间戳指数衰减**，基线 55 | 🟡 我们的 mood 是 EMA 日均慢层（temperament.js）+ 情绪即时态；六维 vs 我们单轴，**维度多≠好**，不扩维 |
| 22 情绪词矩阵 | 对话触发优先（说「乖」撒娇、说「别的鱼」吃醋），数值只做底色 | ✅ 我们情绪=8 档状态机，台词池已有 personaId 偏置（P4） |
| 语气注入 | 每轮开始生成 ≤4 行语气提示，挂在人格段之后 | ✅ 已有（`temperament` 语气 hint + P6 专业模式语气约束） |
| **情绪硬干预采样温度** | stress 高 → temperature 0.2 冷淡；兴奋 → 0.9 发散；低落 → 「≤15 字 + 工具轮豁免」 | 🔴 **可借真点**：我们 LLM 调用没有按心境调 temperature 的通路 → 记 backlog 候选 |
| 每日日记 | 到点自动写、错过补写、一天一篇、没人陪时写得落寞 | ✅ W2 记忆日记本已有"浏览/删"；"自动写"= proactive 范畴，已有闸门 |
| 互动收益递减 | 摸摸/投喂/逗各 5 次/天，100%→70%→40%→20%→5% | 🟡 我们的摸头/戳有生气档（W13），无次数账；「收益递减」比「次数上限」更贴真实互动 |
| `simulated: true` 免责声明 | 「模拟情绪，不是模型的真实感受；只影响说话语气，不影响事实、安全判断与权限」 | ✅ 我们人设正文也声明非真人；**「不影响事实/安全判断」这句值得抄进我们的语气注入文档**（现在只约束在 persona 段） |

**结论**：MIT 可细读。**两条记 backlog**：① 心境→temperature 映射；
② 互动收益递减（替代 W13 的硬次数上限）。不搬六维——我们单轴够用。

## 21.5 dsh-pet npm：发行线信息

- `dsh-pet@0.3.8`（33 个版本）· MIT · 描述原文：「吃白饭的蓝色大肥鱼，赖在
  DeepSeek Harness 里不走了」· 依赖只有 **5 个**。
- 它是 `PC2005-cloud/dsh-pet`（第 18 轮已归档：106 段视频动画、组合在时间轴上）
  的**官方发行渠道**，不是新机制来源。
- 对我们的价值只有一条：**同生态位产品怎么发版**（33 版 MIT 小依赖）——
  与我们「发版四件套 + 版本号纪律」对齐即可，无机制可借。

## 21.6 SnowLuma：协议框架，非桌宠（不碰）

- 3260★ · TypeScript · **NOASSERTION**（协议框架常用自定义许可）。
- v2.2.1（2026-10-27）：Windows x64 / Linux x64 / Linux arm64，含 **QQ 接入 /
  OneBot v11 / WebUI 管理**，分 lite（Node 24+）与完整版（内置 Node）。
- 定位是「Next Remote Protocol Framework」——把即时通讯协议接到 AI 后端，
  **不是桌面宠物**。与我们的赛道（安静陪伴桌宠）无交集，
  与 §20.1 NapCatQQ 那条同族（QQ 协议生态），**明确不碰**。

## 21.7 jingyu「鲸语」：与 deepfish 接入的交叉印证（无 LICENSE → 只借思路）

> 「1.4.0-beta.2 · Windows 本地动作工作台」：把自然语言编排为可检查的
> Live2D 动作时间线，网页或 VTube Studio 播放。

**交叉印证（本轮最有价值的一条）**：

1. 它用的模型就是 **DeepSeek「大肥鱼」**——README 明写
   `model/DeepSeek/`、作者渠道取得、原画「神宫凉子」、建模「霓虹猫_NeonNeko」、
   禁止擅自再分发完整模型。与我们的 **deepfish 接入同源**（我们素材同款、
   同样不进包、不进 models.zip）→ 第 27 条规矩的素材红线被第三方工具
   **独立背书**，不是我们自己多疑。
2. 它要求模型目录含 `大肥鱼.model3.json` + `Exp3/` + `Animation/` + VTS 配置，
   与我们接入时的 VTS 包特征（无 Motions/Expressions 段、自带 exp3）
   **完全吻合** → 印证我们「model3.json 无段 → 自己 fetch 解析」的修法
   正是该素材的通病，不是我们引入的。
3. 它的工程约束：**参数/时间/通道冲突校验，失败最多修正一次**；
   `model-profile.json` 启动时重建不进 Git —— 与我们的
   `model-scan.js` + verify-packaged-files 的纪律同构。

**可借点（只借思想）**：

- **自然语言 → 动作时间线**：用户说"摸摸头再眨眼"→ 生成可检查的时间线。
  我们的表情/动作是即时态（情绪驱动），**没有"序列编排"层**——
  若要让 LLM 编排多动作，需要类似「计划→校验→播放」的通道。
  记 backlog 候选（表外，属 W4 类增强，非优先）。
- **VTS 原生动作编译 + 热部署、保留作者物理**：与我们 deepfish 的
  AngleX/Y/Z 物理链判断同域（他们用 VTS 原生通道绕过了我们踩过的坑）。
- **`agent-tools.json` / HTTP / CLI 协议 + 逐任务完成回执**：与
  W29（只读 JSONL 联动）互补——它是**外部 Agent 驱动桌宠动作**的正向协议。

**许可**：根目录只有 `licenses/`（第三方清单）与 `THIRD-PARTY.txt`，
**没有自己的 LICENSE** → 默认保留所有权利。README 里"作者说明禁止擅自
重新分发完整模型"再次印证素材红线。**只借思路，一行代码不搬。**

## 21.8 本轮结论（按性价比）

1. **Mnemosyne「已被取代的证据」检索维度**（§21.3）——记忆系统补一维，
   与 G19 日结天然兼容，中低成本。
2. **dsh-mood 心境→temperature**（§21.4）——LLM 调用参数接线，小改动、
   气质风险需 A/B 验证（与 W11 情绪分轨 TTS 同族）。
3. **dsh-mood 互动收益递减**（§21.4）——替代 W13 硬次数上限，
   摸头/戳的体验更软。
4. **鲸语动作编排层**（§21.7）——自然语言→动作时间线，表外大项，
   非优先（现在表情即时态够用）。
5. 其余（Coopanion 组织 / SnowLuma / dsh-pet npm / DSH 组织）——
   无新增动作，归档即止。

## 21.9 来源清单（全部经 api.github.com 核实存在，LICENSE 读原文第一行）

```
https://github.com/Pal-AI-Lab/Coopanion                    2757★ LICENSE 第一行=AGPL-3.0-or-later（+附加权限条款；REST 标 NOASSERTION 不可信）
https://github.com/DSH-Raising-Plan/dsh-mnemosyne            9★ AGPL-3.0（LICENSE 第一行=GNU AGPL v3）· 记忆三层/三维/可解释更新
https://github.com/lulu23316/dsh-mood                         3★ MIT（LICENSE 第一行=MIT License, 2026 dsh-mood contributors）· 心情六维/日记/temperature 干预
https://www.npmjs.com/package/dsh-pet                   0.3.8 · 33 版 · MIT · 5 deps（PC2005-cloud/dsh-pet 官方发行）
https://github.com/SnowLuma/SnowLuma                        3260★ NOASSERTION · 协议框架（QQ/OneBot v11）· 非桌宠
https://github.com/InariNGT-Ofiicial/jingyu-live2d-agent      5★ 无 LICENSE（根目录仅 licenses/ 第三方清单）· 鲸语动作编排 · 用大肥鱼模型
https://github.com/DSH-Raising-Plan                          组织 · 8 仓（mnemosyne 9★ + 7 个 0★ 插件）
```

---

# 22. 第四批外部源归档：记忆赛道集中对照（2026-10-31，第 22 轮）

> 用户给的 7 个地址全部是**记忆 / Agent 记忆系统**赛道（与 W49 同期），
> 其中 3 个是「同生态位直接对照」：**ReMe ↔ 我们的 G19 日结 / memory.js**、
> **surfcore-life ↔ 我们的「角色自主调参」愿景（W50/W51 同源）**、
> **memsearch ↔ 我们的 summary.md 分层**。逐一核实（api.github.com + README +
> **LICENSE 原文第一行**，规矩 29）。

## 22.1 总览：七个源一句话判决

| 源 | 星 / 许可（读原文第一行） | 本质 | 判决 |
|---|---|---|---|
| `volcengine/OpenViking` | **41206★** · AGPL-3.0 | 上下文数据库：`viking://` 虚拟文件系统，L0/L1/L2 分层摘要 | 🟡 AGPL 只借思想；分层摘要（下 §22.4）值得抄 |
| `agentscope-ai/ReMe` | 3724★ · Apache-2.0 | 记忆生命周期 capture→index→consolidate→recall | 🟢 Apache 可细读；digest 分层 + proactive_read（下 §22.2）最贴 |
| `zilliztech/memsearch` | 2811★ · MIT | Markdown 真源 + Milvus 影子索引，3 层召回 | 🟢 MIT 可细读；SHA-256 跳过未变内容（下 §22.5） |
| `vshulcz/deja-vu` | 1343★ · MIT | 磁盘会话历史 → 本地倒排索引，跨 43 agent | 🟢 MIT 可细读；accepted/rejected 状态标记（下 §22.3） |
| `FuRongJun-1999/dsh-memory`（灵枢 0.9.12） | 545★ · MIT | 平台型记忆：md 认知图 + 确定性规则裁决 + Rust 内核 | 🟡 MIT 可读但量重；只借「确定性裁决」（下 §22.6） |
| `nefelibata5136-code/surfcore-life` | 5★ · MIT | **大肥鱼自主调整生活参数**，9 工具闭环 | 🟢 **本轮最贴**：预览→执行→验证→回滚（下 §22.7） |
| `NoMindSama/qq-dsh-bridge` | 8★ · MIT | DSH agent 接进 QQ，四层记忆 + 闲置边界压缩 | 🟢 MIT 可细读；「闲置边界压缩」与我们全屏静默同域（下 §22.8） |

## 22.2 ReMe：记忆生命周期（Apache-2.0，可细读）

> 「Memory as File, File as Memory」—— 记忆即普通 Markdown（frontmatter + wikilink），
> 用户可审阅/编辑/移动/备份；索引与元数据全部可重建。**capture → index →
> consolidate → recall** 四段式：

| 能力 | 入口 | 做什么 | 输出 |
|---|---|---|---|
| `auto_memory` | Agent hook / CLI | 对话中蒸馏有用事实，保留过滤后的对话源记录 | `session/dialog/*.jsonl` + `daily/<date>/<name>.md` |
| `auto_resource` | resource watcher | 外部文件 → 源链接的 daily 卡片 | `daily/<date>/<resource-card>.md` |
| `auto_index` | 后台 watcher | 摄入 daily+digest，建 BM25/wikilink/向量 | 可搜 chunk |
| `auto_dream` | cron | 从最近两天变更文件提取 ≤5 个可复用单元，**创建/佐证/精炼/修正** digest 节点 | `digest/**` |
| `proactive_read` | agent 决定行动前 | 读独立主动刷新流生成的**兴趣主题**，宿主决定是否提及 | `daily/<date>/interests.yaml` |

**与我们 G19 日结的对照**：
- ✅ `auto_memory` ↔ 我们的对话事实提取（memory.js upsertFacts）同向；
- ✅ `auto_dream`「创建/佐证/精炼/修正」四动作 ↔ 我们 G19 的「只降不删」+ W49 的 expand/replace —— **ReMe 的 auto_dream 是 W49 的超集**（它还会在 digest 层创建新节点，不只是修改旧事实）；
- 🟡 **可借真点**：`proactive_read` 与我们的 proactive 闸门同域，但 ReMe 的区分是
  **「主动刷新流独立生成主题，宿主只读不决定」**——我们 proactive 现在是「宿主自己冒泡」，
  没有「独立生成 + 宿主挑选」的分层。记 backlog 候选。
- 🟡 **可借真点**：`interests.yaml`（每日兴趣主题清单）——我们没有这个中间产物，
  记忆直接以事实形式注入。作为「记忆 → 主题」的可读中间层，记候选。

**许可**：Apache-2.0（LICENSE 第一行原文确认）→ 可细读、可借机制，不搬码。

## 22.3 deja-vu：accepted/rejected 状态标记（MIT，可细读）

> 从磁盘上各 agent 的会话历史建**本地倒排索引**（Go 单二进制），跨 43 个 agent 共享。
> 核心机制（与我们的 W49 对照）：

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| `deja promote <id> --state rejected` | 标记**回滚过的决策**，之后每次命中都提示「试过了、为什么被放弃」 | 🟢 **与 W49 superseded 同构但更通用**：W49 只标记「被取代的事实」，deja 标记「被回滚的决策」 |
| `--state accepted` | 取回标记 | 🟢 对应 W49 的「改回旧值复活」 |
| 索引工作而非只索引对话 | 每轮打开的文件、命令及退出码、编辑替换的精确跨度 | 🟡 我们是桌宠不是 coding agent，不适用 |
| 跨会话恢复 | 43 个 agent 读同一索引；compaction 后保留 77% 决策、0.2% 命令 | 🟡 我们无 compaction 问题（桌宠单 agent） |
| 密钥剥离 | 建索引时按已知形状（AWS key/token/JWT/PEM）剥离，不留在摘要/分享/同步里 | 🟡 我们是本地桌宠，但我们的 memory 注入会进 LLM prompt → **值得自查：我们的记忆文件里有没有密钥形状的字段** |

**可借真点**：**「知道什么是对的」状态标记**——deja 的 accepted/rejected 是**通用决策状态**，
W49 的 superseded 只覆盖「事实被换值」。如果我们要让角色记住「上次这个方案被回滚了，
别再推荐」，需要的是**决策级**状态标记。记 backlog 候选（与 W49 互补，非替代）。

**许可**：MIT（LICENSE 第一行原文确认）。

## 22.4 OpenViking：L0/L1/L2 分层摘要（AGPL-3.0，只借思想）

> 41206★ · **上下文数据库**—— 把知识/记忆/技能组织成 `viking://` 虚拟文件系统，
> agent 用 `ls/tree/read/grep` 导航，每个目录带生成摘要：

| 层级 | 内容 | 用途 |
|---|---|---|
| **L0 (Abstract)** | 一句话摘要 | 快速相关性判断 |
| **L1 (Overview)** | 核心信息 + 使用场景 | 规划 |
| **L2 (Details)** | 完整原文 | 按需加载 |

- 目录级 `.abstract.md` + `.overview.md` 让 agent **先看摘要再决定读不读全文**。
- 评测（LoCoMo）：原生 24–57% → 接 OpenViking 后 80–83%，token 降 34–91%，延迟降 58–66%。
- `viking://` 组织：`resources/`（文档/代码）、`user/{uid}/memories/preferences/`（偏好）、
  `skills/`（怎么干活）、`peers/`（其他用户）。

**与我们 G19 summary.md 的对照**：
- ✅ 我们的 summary.md 是「记忆 → 可注入摘要」的**单层**产物；
- 🟡 **可借真点**：**分层摘要（L0 一句话 / L1 概览 / L2 详情）**——现在 recall 直接挑事实注入，
  没有「先看一句话摘要、再决定读哪条」的中间层。G19 若要支持「快速扫一遍再深挖」，
  这个分层是必要结构。记 backlog 候选（G19 增强）。
- 🔴 AGPL → **只借思想，一行代码不搬**。

## 22.5 memsearch：Markdown 真源 + 内容哈希（MIT，可细读）

> 2811★ · Milvus 是「**影子索引**」——可重建的缓存，**Markdown 才是真源**。
> 3 层召回（search → expand → transcript），稠密向量 + BM25 稀疏 + RRF 融合，
> 文件 watcher 实时索引。

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| Markdown 真源 | 记忆就是 .md 文件，人可读/可编辑/可版本控制；Milvus 是派生缓存 | ✅ 我们 memory-facts.json 同向（JSON 真源，无派生索引） |
| **SHA-256 内容哈希跳过未变** | 「SHA-256 content hashing skips unchanged content」 | 🟡 **可借真点**：我们 memory.js 每次 upsert 都全量重写 store；若加 content hash 层，未变事实不重算 scoreImportance/不重排 → 省算力 |
| 高层维护（PROJECT.md/USER.md） | 后台维护两个高阶笔记（项目状态/用户偏好），session 后仅 journal 变更 + 最小间隔才刷新，默认关 | 🟡 对应我们的 summary.md；「仅变更才刷新 + 最小间隔」比我们每次日结全量重算更省 |
| 程序性记忆（Skills from Memory） | 把重复工作流蒸馏成可安装 skill，候选存 git 可 diff/回滚，「inert until installed」 | 🟡 我们是桌宠不是 coding agent，程序性记忆对我们意义小，跳过 |

**可借真点**：**content hash 跳过未变**——我们 memory.js 的 `scoreImportance`/`similarFact`
是纯函数但每次都跑全量。加 SHA-256（或更轻的字符串 hash）做「事实未变就不重算」的
短路层，是**小改动、低风险**。记 backlog 候选。

**许可**：MIT（LICENSE 第一行原文确认）。

## 22.6 dsh-memory（灵枢 0.9.12）：确定性裁决（MIT，平台型量重）

> 545★ · **平台而非单组件**：md 认知图（纯 md 文档真源）+ Rust 检索内核 + 蜂群运行时 +
> 中文编译器 + 蜂巢并发，五件套。**核心理念**：

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| **确定性规则裁决** | 「记什么、取什么、能不能写入全部由确定性规则裁决，不依赖 LLM 黑箱」 | ✅ 我们 memory.js 的 clarity/scoreImportance/similarFact 全是确定性纯函数，同向 |
| 写没写成功只看 `committed` | 「绝不假装通过」 | ✅ 我们的 saveConfig/saveStore 有写失败回退（cfgUnreadable 拒绝落盘） |
| 遗忘只能显式发起 | 「落盘即长期留存，遗忘只能显式发起、不做静默淘汰」 | ✅ 我们 W2 deleteFact 是显式墓碑；settle 淘汰（forgetEnabled 开时）是显式开关 |
| 原文即真源 | 检索索引只是派生物 | ✅ 我们 memory-facts.json 是唯一真源 |
| 零 LLM 写入 | 「写入 0.013–0.020 秒（零 LLM）」vs 同表其余 75.7–658.5 秒 | ✅ 我们 upsertFacts 也是零 LLM 纯函数 |
| 工具面 30+（cg/stg 基元） | write/link/relation/recall/route/timeline/verify/forget/metacognition/identity/evolution/session/scrub/consolidate/maintain/sustain | 🟡 **远超我们所需**——我们是桌宠单用户，不需要 identity/evolution/swarm。**只借「确定性裁决」理念，不搬工具面** |

**判决**：理念高度一致（确定性纯函数 + 原文即真源 + 显式遗忘），但**平台体量远超桌宠所需**。
**不展开，只记一条理念印证**：我们 memory.js 的确定性纯函数路线被 545★ 平台独立背书。

**许可**：MIT（LICENSE 第一行原文确认）→ 可读。

## 22.7 surfcore-life：大肥鱼自主调参闭环（MIT，本轮最贴）

> 5★ · 「让大肥鱼自己决定怎样成长」—— Agent 通过 9 个 MCP 工具**自主调整自己的生活参数**
> （30 项参数，29 可自主、1 需审批）。**与我们 W50/W51 同源**（都是角色自主调参），
> 但 surfcore-life 把「调参」做成了完整闭环：

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| **先看清，再决定** | 每项参数有说明/范围/影响/成本/权限/生效方式；预览关联修改与限制 | 🟡 我们 W50/W51 是「固定映射」——**没有「预览→执行→验证→回滚」的可调闭环** |
| **保存与生效分别作证** | 配置落盘后**继续等实际消费者回报采用值**；证据过期/版本不符/未被读取时如实显示 | 🔴 **可借真点**：我们 config 改了直接生效，没有「验证真实采用」的回读 |
| **关联修改一起提交** | 改一个参数可能碰时间窗口/机会数/次数/间隔/预算；提前检查关系，预览展示关联修改 | 🟡 我们 proactive.quietHours 等是单参数，但 W51 dedentEnabled 这类「连带影响」没有关联预览 |
| **保留选择的来路** | 修改者/原因/前后值/观察/恢复关系都有记录，「不额外调用模型编造心理」 | 🟡 我们 config.json 只存当前值，没有「谁改的/为什么/之前是什么」的来路 |
| **给改变主意留出口** | 回滚先预览再执行，**保护后来作出的同字段选择**，保留当天已发生的活动 | 🟡 我们没有回滚机制；「保护后来的选择」语义与我们 W49 复活（改回旧值）同向 |
| 凭据/预算/隐私不开放 | 自主调整有明确范围，凭据/账号授权/预算硬上限不向此接口开放 | ✅ 我们也是（用户手动改 config，无 Agent 自调通道） |

**9 个工具闭环**（发现→理解→预览→执行→验证→观察→回滚）：
`life_state`（看状态）· `life_catalog/life_explain`（发现/理解）· `life_preview/life_apply`（预览/执行）·
`life_verify`（验证真实采用）· `life_history/life_observe`（回看/观察）· `life_rollback`（预览回滚）。

**判决**：**本轮最贴我们项目**——同为大肥鱼生态、同为「角色自主调生活节奏」愿景。
我们 W50（心境→temperature）、W51（收益递减）是**固定规则**，surfcore-life 是**Agent 自主调参闭环**。
**不搬工具面**（我们是桌面宠物不是 MCP server），但**记两条 backlog 候选**：
① **参数调优闭环**（预览→执行→验证采用→观察→回滚）——这是 W4 类增强，表外大项；
② **来路记录**（改了谁/为什么/之前值）——小改动，可独立做。

**许可**：MIT（LICENSE 第一行原文确认）→ 可细读。

## 22.8 qq-dsh-bridge：闲置边界压缩（MIT，可细读）

> 8★ · 把 DSH agent 接进 QQ，**四层记忆 + 一层关于自己**，上下文只在**闲置边界压缩**。

| 它的机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 闲置边界压缩 | 上下文只在闲置边界压缩（非实时逐轮压缩） | 🟡 与我们全屏静默（规矩 17）同域：我们是在**全屏时**降帧率/静音，没有「闲置边界压缩上下文」 |
| 四层记忆 + 一层关于自己 | 四层记忆 + 一层「关于自己」的元记忆 | 🟡 我们是单层 memory-facts.json；「一层关于自己」≈ 我们的人设/temperament，但没作为独立记忆层 |
| 人格三层且会成长 | 人格三层结构，随经历成长 | ✅ 我们 temperament.js（EMA 日均慢层）同向 |

**判决**：体量小（8★），机制与我们部分重叠。**只借「闲置边界压缩」思路**——
我们 proactive 主动冒泡现在是「定时轮询」，若改成「闲置边界触发」，更贴真实陪伴节奏。
记 backlog 候选（proactive 增强，表外）。

**许可**：MIT（LICENSE 第一行原文确认）。

## 22.9 本轮结论（按性价比，适配桌宠场景）

1. **memsearch content hash 跳过未变**（§22.5）—— memory.js 加 SHA-256 短路层，
   **小改动、低风险、立省算力**。中低成本。
2. **surfcore-life 来路记录**（§22.7）—— config 改动记「谁改/为什么/之前值」，
   小改动，独立可做。
3. **ReMe proactive_read 独立主题流**（§22.2）—— 主动刷新与宿主挑选分层，
   中成本（proactive 改造）。
4. **OpenViking L0/L1/L2 分层摘要**（§22.4）—— G19 日结增强，中成本。
5. **deja-vu accepted/rejected 决策状态**（§22.3）—— 决策级回滚标记，与 W49 互补，中成本。
6. **surfcore-life 参数调优闭环**（§22.7）—— 预览→执行→验证→回滚，表外大项，非优先。
7. 其余（dsh-memory 平台体量 / qq-dsh-bridge 体量小）—— 归档即止。

## 22.10 来源清单（全部经 api.github.com 核实，LICENSE 读原文第一行）

```
https://github.com/volcengine/OpenViking                     41206★ AGPL-3.0（LICENSE 第一行=GNU AFFERO GENERAL PUBLIC LICENSE v3）· 上下文数据库 L0/L1/L2
https://github.com/agentscope-ai/ReMe                        3724★ Apache-2.0（LICENSE 第一行=Apache License v2.0）· 记忆生命周期 capture→index→consolidate→recall
https://github.com/zilliztech/memsearch                      2811★ MIT · Markdown 真源 + Milvus 影子索引 + content hash
https://github.com/vshulcz/deja-vu                           1343★ MIT · 会话历史倒排索引 + accepted/rejected 状态标记
https://github.com/FuRongJun-1999/dsh-memory                 545★ MIT · 灵枢 0.9.12 · md 认知图 + 确定性裁决 + Rust 内核（平台型）
https://github.com/nefelibata5136-code/surfcore-life            5★ MIT · 大肥鱼自主调参 9 工具闭环（预览→执行→验证→回滚）
https://github.com/NoMindSama/qq-dsh-bridge                    8★ MIT · DSH 接 QQ · 四层记忆 + 闲置边界压缩
```

---

# 23. jingyu-live2d-agent 复看：它是**大肥鱼模型的官方编排工具**（2026-10-31，第 23 轮）

> 用户第二次给这个仓库。第 21 轮（§21.7）只判了「无 LICENSE → 只借思路」，
> 这轮为了修 deepfish 取景问题又翻了一遍源码，**结论升级**：它不只是"思路可借"，
> 它里面的 `core-inventory.json` / `model_profile.py` 是**这个模型的权威参数目录**，
> 与我们自己的接入互相印证（并且纠正了我们的一处判断）。

| 项 | 事实（api.github.com 核实） |
|---|---|
| 仓库 | `InariNGT-Ofiicial/jingyu-live2d-agent`（注意 owner 拼写少一个 f，不是笔误） |
| 数据 | 8★（21 轮时 5★）· Python · 287KB · 2026-10-30 建 · 89 个文件 |
| 许可 | 根目录**无 LICENSE**（只有 `THIRD-PARTY.txt` / `licenses/`）→ 默认保留一切权利，**代码不可复制** |
| 素材 | 明确「不包含角色模型、贴图、PSD、Cubism Core」，并写清署名（神宫凉子 / 霓虹猫）与禁二次分发 |

## 23.1 交叉验证：它的画布真值 == 我们离线量的

`core-inventory.json` 里 `canvas = {CanvasWidth:3749, CanvasHeight:7697, CanvasOriginX:1874.5, CanvasOriginY:3848.5, PixelsPerUnit:3749}`，
`parameterCount 509 / partCount 147 / drawableCount 715` —— 与我们在
`debug/calib-inkbox.js` 里从 moc3 顶点量出来的数字**完全一致**（715/147/509、3749×7697）。
👉 说明我们这条离线量法是对的，可以放心当"换模型第一手数据"。

## 23.2 🔴 纠正：这模型**有**可用的连续表情参数，我们之前找错了名字

我们按 hiyori 的口径找 `ParamEyeLSmile`（不存在）就下结论"没有微笑眼"。
它的 `model_profile.py` 把语义输入参数列为白名单，里面是这些名字：

```
AngleX/Y/Z · PositionX/Y/Z · LeanInput · ParamEyeBallX/Y
ParamEyeLOpen/ROpen · ParamMouthForm · ParamMouthOpenY
EyeSmile · MouthSmile_L/R · ParamBrowLY/RY · BrowInnerUp
CheeckPuff · JawOpen · ParamBreath · Mouthpucker/Funnel/X/PressLipOpen/PuckerWiden
REyeSquint/LEyeSquint · TongueOut · NoseNeer · MouthRollUpper/Lower
```

→ **`EyeSmile`（无 Param 前缀）/ `MouthSmile_L`/`MouthSmile_R` 是存在的**，
我们档案里 `EYE_L_SMILE/EYE_R_SMILE` 置空、`mouthForm` 只靠 ParamMouthForm，
表情表现力被自己砍掉了一半。记为 backlog（见 enhancement-backlog W59）。

⚠️ 但它把参数分成"语义输入"和"物理输出"，我们仍要自己验 —— 已过的
`verify-deepfish [A]` 就是这道闸（物理输出不可直写）。新增这几个 ID 前先跑它。

## 23.3 手势 = 三段动作 + 四个关节参数（我们完全没有这层）

`GESTURE_JOINTS`：抚胸（Param62/59/60/61）、竖食指（Param36/39/41/42 + Param43）、
持狗尾草（Param36/39/41/42）。它的做法是「用作者原动作进入/退出 + 只在手势有效姿态内
改关节」，即**动作负责切换、参数负责微调**。我们 motionSlots 全空，短期内不追（体量太大），
但这条思路值得记：**手势不是一段动画，是"动画壳 + 关节参数"的组合**。

## 23.4 `patch_renderer.py`：和我们这次踩的渲染问题**不是同一类**，别误借

它给 `web/vendor/cubism4.min.js` 打补丁，把 `multiplyColors`/`screenColors`
逐 drawable 传进片元着色器（对齐 CubismWebFramework 5-r.1 的 `cubismshader_webgl.ts`），
范围明写「Dynamic per-drawable multiply/screen colors, including clipped and
inverted-mask fragments」。**它是颜色通道回填，不是遮罩数量问题。**

我们这次遇到的是 `not supported mask count : 13`（模型 49 个遮罩 > 单 render texture
上限 36 → SDK 把**所有**遮罩塌到同一块整幅缓冲）。结论见
`enhancement-backlog` 的「deepfish 取景修复」条目：**它不是这次"看不见"的原因**
（337 个未遮罩 drawable 本来能画，实测也确实画得出来），但**是潜在的画面错误源**，
换更复杂的动作时可能显形。

## 23.5 判决

- **代码不可抄**（无 LICENSE）。可抄的只有"事实"：参数名表、画布真值、手势关节分组。
- 对我们最有用的一条：**表情参数名以它的白名单为准去核 cdi3**（W59）。
- 这个仓库本身是"自然语言 → 动作时间线"的独立工作台，与我们的桌宠形态不冲突，
  也没必要整合（它要 VTS/网页舞台，我们是常驻桌宠）。

---

## 24. 补扫：近 10 天活跃的 dsh 系桌宠新项目（2026-11-11）

> 调研原停在 10-31（§22/§23），本轮用 `gh api search/repositories`（`sort=updated`）
> 补扫 10-31→11-11 之间有 push 的候选。**LICENSE 一律读原文第一行，不信 API 的 spdx_id**（规矩 29）。

### 24.1 候选一览（按相关度）

| 仓库 | 语言 | 许可（读原文） | 状态 | 可借鉴点 |
|---|---|---|---|---|
| `gawuwuwu/dsh-live2d` | TS | **MIT** | 近 10 天活跃 | Live2D 桌宠骨架，TS + 透明窗 |
| `DyingWallet/memory-hub` | TS | **MIT** | 近 10 天活跃 | 记忆中枢：事实抽取/检索/遗忘策略 |
| `Rockau/DeepFish-desktop-pet` | — | **无 LICENSE** | 活跃 | 用的是**同款大肥鱼模型**，交叉验证接入参数 |
| `Ewigkeit1203/dsh-whale-pet` | — | 待核 | 活跃 | 鲸鱼娘桌宠（同题材） |
| `LiminCode/BigFatFish` | — | 待核 | 活跃 | 大肥鱼（同题材） |
| `DarkAnJ/dsh-companion-journal` | — | 待核 | 活跃 | 陪伴日记 |
| `beyondgjc/dsh-agentic-pet` | — | 待核 | 活跃 | Agent 桌宠 |
| `entropy622/PekoPet` / `gaerae/playpets` | — | 待核 | 活跃 | 通用桌宠 |

### 24.2 两个 MIT 仓库的关键信息

**`gawuwuwu/dsh-live2d`（MIT）**：Live2D 桌宠骨架，TypeScript + 透明置顶窗。
- 与我们同形态（常驻桌宠 + 透明窗 + Live2D 渲染），可对照「渲染层生命周期 / 透明穿透 / 拖拽」的写法。
- 许可 MIT → 可细读、可借鉴代码结构（但只借思路，不抄大段）。

**`DyingWallet/memory-hub`（MIT）**：记忆中枢，事实抽取 / 检索 / 遗忘策略。
- 与我们的 `memory.js`（W2 记忆日记本 + 夜间降权）同域。
- 可借：**遗忘策略**（我们目前只有「墓碑删除」，没有基于时间/重要性的自动衰减）——
  这与 backlog 的 W56（分层摘要）相关，但**遗忘是更大命题，先不展开**。

### 24.3 同题材仓库的交叉验证价值

**`Rockau/DeepFish-desktop-pet`（无 LICENSE）**：用的是**和我们 deepfish 同款的大肥鱼模型**。
- 它的价值不是抄代码（无 LICENSE，规矩 29 禁止），而是**交叉验证接入参数**：
  它怎么读这个模型的 cdi3、怎么绑表情/动作。
- 这直接服务 **W59（deepfish 表情参数名纠正）**——已落地，见 §23.2。
- 判决：只读它的 README/参数事实，不碰代码。

### 24.4 本轮结论

- 近 10 天没有出现**新的高星、许可干净、且功能明显超过我们现状**的桌宠项目。
- 两个 MIT 仓库（dsh-live2d / memory-hub）可作「对照骨架 + 遗忘策略思路」的来源，
  但都**不是必须整合**的强项（我们渲染/记忆已有等价实现）。
- 同题材仓库（whale-pet / BigFatFish）主要价值是交叉验证，不是借鉴。
- **不新增 backlog 项**；后续若要做记忆遗忘策略，从 memory-hub 取思路。

---

## 25. 长期记忆开源方案补扫（2026-11-11）

> 用户问「应该有开源的长期记忆方案吧」—— 有，而且项目 23 轮调研已归档大半。
> 本轮上网补扫 2026 最新现状，给全景 + 对我方桌宠场景的判决。

### 25.1 主流方案对比（最新 star/许可以 2026 年中公开数据为准）

| 方案 | 思路 | 许可 | 形态 | 对我方 |
|---|---|---|---|---|
| **Mem0**（~48K★） | 对话抽事实 → 向量库 → top-K 召回；drop-in，add/search 两方法 | Apache 2.0 | Python 库 + 向量库（Qdrant/pgvector） | 形态最贴「跨会话记偏好」，但接入=常驻依赖 |
| **Zep / Graphiti** | 时序知识图谱，记「事实何时为真」，处理矛盾演变 | Graphiti Apache 2.0；Zep 社区版 2025-04 已停维护 | 图数据库（Neo4j/FalkorDB） | 矛盾演变最彻底，运维重 |
| **Letta（MemGPT）**（~24K★） | OS 式分层：core memory（上下文块）+ archival（向量） | Apache 2.0 | agent 运行时 | 重；§11.12 已记 ZcChat 弃用实证 |
| **Cognee**（~12K★） | 图原生 ECL 管线（Extract/Cognify/Load） | Apache 2.0 | 库/服务 | 通用知识工程，桌宠过重 |
| **KokoroMemo**（73★） | OpenAI 兼容记忆代理；不忘/不串/不乱记 + 审核收件箱 + 召回解释 | MIT | 常驻 Python 服务 | §11.21 已归档：最完整蓝图，自研路径①头号参考 |

### 25.2 判决：借鉴 > 引入

- 我们 `memory.js` 已是**自研轻量路线**（确定性纯函数 + JSON 真源 + 显式遗忘 + W49 superseded），
  被 dsh-memory（545★ MIT，§22.6）独立背书。
- 不引重方案：① 常驻进程违背规矩 24；② 向量库运维杀鸡用牛刀；③ 时序矛盾处理 W49 已有。
- 开源方案真正值钱的是**机制**：Mem0 抽取+注入形态、KokoroMemo 三原则与写入闸门、
  Zep 时序处理（=W49）。

### 25.3 对我方「短期记忆 → 长期记忆」的落点

用户方向：**两者都做**（放宽对话历史保留 + 加强对话→事实沉淀），且**加配置开关**。
对应开源借鉴：
- 放宽历史保留 ← KokoroMemo「近期原文 + 远期摘要」分层思路（§11.21-A3）；
- 加强事实沉淀 ← Mem0 抽取形态 + KokoroMemo「不乱记」写入闸门（临时剧情/玩笑不轻易变长期记忆）。

---

# 26. 第五批外部源归档：dsh 系桌宠插件全量补扫（2026-11-11，第 26 轮）

> 用户要求「再找一找还有什么可借鉴的开源，主要找找 dsh 开源插件」。
> §24 只按「近 10 天活跃」筛过，本轮改用 **stars 排序 + 多关键词**
> （`dsh live2d pet` / `dsh plugin pet` / `deepseek harness live2d` / `dsh deepseek harness plugin`）
> 全量补扫。LICENSE 一律读原文第一行（规矩 29）。

## 26.1 生态全景

DSH（DeepSeek Harness）生态已远超桌宠赛道：

| 仓库 | 星 | 性质 |
|---|---|---|
| `deepseek-ai/deepseek-harness` | 278K★ | 本体（Everything is a Plugin） |
| `awesome-dsh-plugin/awesome-dsh-plugin` | 24K★ | 插件精选列表 |
| `dsh-market/dsh-market` | 11K★ | 可视化插件市场 |
| `zhu1090093659/dsh-web` | 10K★ | Web 插件聚合生态 |
| `MeteorNOX/DeepSeek-Balance-Whale-Widget` | 7K★ | 余额挂件（非桌宠） |
| `bowenliang123/dsh-context` | 4.9K★ | 上下文可视化 |
| `NanmiCoder/dsh-agent-teams` | 2.8K★ | 多 Agent 协作 |

桌宠类插件 30+ 个，同质化严重（精灵图 + 状态轮询 + 气泡），
**没有出现机制明显超过我们现状的**。以下按「许可干净 + 机制有价值」挑重点。

## 26.2 重点候选（MIT / Apache，可借鉴）

### `PolinniZhong/dsh-personal-center`（115★ · MIT）

个人中心插件：Token 用量统计 + 成本估算 + 全局自定义指令 + 桌宠。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| Token 用量 + 成本估算 | 今日/累计 token、会话数、工具调用、GitHub 式热力图、per-provider 明细、**峰谷价 + 缓存命中率** | 🟡 可借：我们 W45 换源有 baseUrl/apiKey，但无用量统计与成本面板 |
| 全局自定义指令 | 类似 ChatGPT「Custom instructions」，应用到本机所有对话 | 🟡 可借：我们的人设是单角色，但「全局指令」可作 persona 之外的系统级补充 |
| 桌宠 5 情绪 | happy/busy/tired/wallet-pain/dozing，由真实用量驱动 | ✅ 我们已有情绪状态机（规矩 22），不搬 |
| 会话状态概览 | 双击桌宠跳转会话 | 🟡 我们是单 agent 桌宠，无多会话概念，跳过 |

**判决**：成本统计面板是真点（用户可感知 token 花了多少），记 backlog 候选。

### `zhu1090093659/dsh-pet`（68★ · Apache-2.0）

多宠物注册表 + 好感度 + 碎碎念 + 状态气泡折叠。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| pet.json manifest 注册表 | 每个宠物 = manifest + atlas，启动时自动发现，零代码扩展 | ✅ 我们 profiles/<m>.js 已是 manifest 式，同向 |
| 好感度 9 级 | 幼鲸→伙伴→挚友→…→鲸生共渡，+1/轮，喂食 +5 | 🟡 可借：我们 W13 摸头有生气档但无「成长等级」概念 |
| **碎碎念（inner whispers）** | 会话流式期间偶尔说内心独白，**由结构化结果触发**（test green / error / completion），**不引用模型原文**（无工具名/路径/模型文本），分类行 9s CD、结果行 5s CD、展示 TTL 8s | 🔴 **可借真点**：我们的 proactive 是「宿主冒泡」，没有「结构化事件 → 内心独白」通道。碎碎念比 proactive 更轻、更贴陪伴感 |
| 状态气泡折叠 | 多会话只一个顶层气泡说话，其余折叠成 +N badge | 🟡 我们是单 agent，无多会话，跳过 |
| 面板动作注册 | 插件通过 `ctx.pet.registerPanelAction` 注册按钮到桌宠面板 | 🟡 我们有托盘菜单，但「插件往桌宠面板塞按钮」的反向注册机制是新的 |

**判决**：**碎碎念机制**值得抄（记 backlog 候选）；好感度等级可作 W13 增强。

### `AcidGr/dsh-web-whale-maid`（10★ · MIT）

女仆鲸鱼 + 饱食度系统 + 休眠模式。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 饱食度（Token 当饭） | 30000 容量，4 档投喂，5 档感知 | 🟡 有趣但偏游戏化，与我们「安静陪伴」定位有偏差，跳过 |
| **休眠模式** | 一键卸载 DOM（零遮挡）+ 切断所有 LLM 事件 watcher + 毫秒级唤醒（不重载页面） | 🔴 **可借真点**：我们规矩 17 有全屏静默，但那是「降低帧率」，不是「卸载渲染 + 切断事件」。休眠模式更彻底（零 GPU 占用） |
| 双层持久化 | disk + localStorage 双写 | ✅ 我们 saveConfig/saveStore 已双写（JSON + 备份），同向 |
| 情绪与 LLM 严格联动 | 只有 LLM 调用发生时才换情绪，否则保持 | ✅ 我们情绪是状态机 + 衰减，比它更精细，不搬 |

**判决**：**休眠模式**值得抄（记 backlog 候选，与全屏静默互补）。

### `liyupi/dsh-kun-like-pet`（113★ · MIT）

坤宠 + 9 状态动画 + 任务完成音效。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 9 状态动画 | 沿用 Codex 桌宠精灵图契约（8×9 格） | ✅ 我们 deepfish 用 exp3 表情，机制不同但目标同向 |
| 轮询 agents 服务 | running/idle + tools/execute + approval/request 事件推导 5 模式 | ✅ 我们 W26 工作状态已是事件驱动，同向 |
| **任务完成全机可闻** | 宿主进程用系统命令播放音效，任何窗口都响 | 🟡 可借：我们目前无「任务完成」反馈音（只有 TTS） |
| 调试工具 | `kun_pet_debug` 查状态机内部计数 | ✅ 我们已有 debug 钩子体系，同向 |

**判决**：任务完成音效是小增强，记候选（低优先）。

### `Andersen216/dsh-whale-girl-live2d`（94★ · MIT）

鲸鱼娘桌宠（同题材）+ 一键部署脚本。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 一键部署 | curl\|bash 起网页版，自动挑端口、开浏览器；子命令 --doctor/stop/status | 🟡 我们是 Electron 桌宠不是 DSH 插件，部署场景不同，跳过 |
| 兼容性矩阵 | 明确标注 0.1.x 不支持、0.2.x 对齐 | ✅ 我们版本纪律（v0.4.0 + app-update.yml）更成熟，不搬 |
| 右键钱包 | 右键直接打开钱包 | 🟡 与桌宠核心无关，跳过 |

**判决**：同题材对照价值 > 机制借鉴价值。归档即止。

### `varsian/ghost`（52★ · Apache-2.0）

本地 VoxCPM 1.5 TTS + Live2D 口型联动。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| **PCM 驱动口型** | 嘴型跟随实际播放音频的 RMS 包络，按实测延迟对齐（不是按文本长度猜） | 🔴 **可借真点**：我们 W47 TTS 有 provider，但**无口型同步**。PCM 包络驱动是现成方案 |
| 情绪驱动 Live2D | 情绪标签驱动表情混合、待机、呼吸、说话手势 | ✅ 我们规矩 22 已有情绪→表情映射，同向 |
| 模块化 bundles | 桌宠与 TTS 桥可独立开关 | ✅ 我们已是模块化，同向 |

**判决**：**口型联动**是真点（记 backlog 候选，需评估 VoxCPM 权重体积与显存）。

### `tequed232/DSH-L2D`（167★ · MIT）

Live2D 行为运行时 + 参数所有权仲裁。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| **参数所有权仲裁** | Agent 不直接操纵 Cubism 参数，走「语义行为 → 能力解析 → 动作队列 → 仲裁 → 渲染」 | ✅ 我们规矩 31 已是「参数读写只走索引」，同向且更严格（我们连 byId 都禁了） |
| 动作队列与轨迹 | 连续动作排队执行 | 🟡 我们是即时态（情绪驱动），无队列层。鲸语（§21.7）同域，已记候选 |
| 模型无关运行时 | 不绑死某个模型 | ✅ 我们 profiles/<m>.js 已是模型无关，同向 |

**判决**：理念高度一致（参数仲裁 + 模型无关），无新增动作。

### `Loping151/dsh-nekowhale-stickers`（182★ · Apache-2.0）

大肥鱼表情包知识库（322 张 + MCP server）。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 表情包知识库 | 逐张标注场景/动作/梗，常驻上下文 60 token | 🟡 我们是 Live2D 不是表情包，但「结构化素材索引 + 低 token 常驻」思路可借 |
| MCP server 形态 | 可被任意 chat bot 调用 | 🟡 我们 W29 只读 JSONL 联动，MCP 是反向通道，暂不展开 |

**判决**：赛道不同（表情包 vs Live2D），归档即止。

### `Yi-111-a/dsh-jingling`（52★ · MIT）

鲸灵 + 可审阅记忆 + 权限隔离。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| 可审阅记忆 | 只记用户确认过的，随时可改可忘 | ✅ 我们 W2 记忆日记本已有浏览/删，同向 |
| 角色卡导入 | 只当文本读，绝不执行 | ✅ 我们 resolvePersona 已是纯文本，同向 |
| **权限隔离** | 陪伴和工作分开：实际工作必须切到 standard 会话 | 🟡 我们是单机桌宠无多会话，但「陪伴不碰工作」理念与我们「桌宠不操作用户电脑」同向 |

**判决**：理念同向，无新增动作。

### `12we21/cute-fat-fish-pet`（35★ · MIT）

蓝毛小女仆 + 看屏幕吐槽 + 离线语音识别。

| 机制 | 原文要点 | 我们的落点 |
|---|---|---|
| **看屏幕吐槽** | 可选让桌宠看屏幕并评论 | 🔴 涉及屏幕捕获隐私，与我们「安静陪伴」定位有偏差，**不碰** |
| 离线语音识别 | stt-worker | 🟡 我们 W47 TTS 有 provider，但 STT 是反向（听用户说话），暂不展开 |
| 106 手绘动画 | 透明动画精灵图 | ✅ 我们 deepfish 用 Live2D，机制不同 |

**判决**：看屏幕吐槽有隐私风险，不碰。

## 26.3 许可有问题的（不碰）

| 仓库 | 星 | 许可问题 |
|---|---|---|
| `momori777/Artemis` | 438★ | NOASSERTION，自定义许可（AI Girlfriend），非标准开源 |
| `HuanLinOTO/dsh-plugin-pet-rs` | 24★ | **AGPL-3.0**（LICENSE 原文确认）→ 只借思想不搬码 |
| `cyanfish-x/dsh-live2d-pets` | 33★ | **无 LICENSE** → 默认保留权利 |
| `Yifffan/dsh-plugin-whale-pet` | 37★ | MIT code only，素材另许可（ASSETS-LICENSE.md）→ 代码可读素材不可 |
| `phoiex/AAAAGENT` | 220★ | **Noncommercial only; attribution required** → 非商业许可，不碰 |

## 26.4 本轮结论（按性价比）

1. **碎碎念机制**（zhu1090093659/dsh-pet）——结构化事件 → 内心独白，
   比 proactive 更轻更贴陪伴感。**中成本**，记 backlog 候选。
2. **休眠模式**（AcidGr/dsh-web-whale-maid）——卸载渲染 + 切断事件，
   比全屏静默更彻底。**低-中成本**，记 backlog 候选。
3. **PCM 口型联动**（varsian/ghost）——TTS 播放时嘴型跟 RMS 包络。
   **中-高成本**（需评估 VoxCPM 权重），记 backlog 候选。
4. **成本统计面板**（PolinniZhong/dsh-personal-center）——token 用量 + 峰谷价。
   **中成本**，记 backlog 候选。
5. **好感度等级**（zhu1090093659/dsh-pet）——9 级成长体系。
   **低-中成本**，可作 W13 增强。
6. 其余（部署脚本 / 表情包知识库 / 权限隔离 / 看屏幕吐槽）——
   赛道不同或隐私风险，归档即止。

## 26.5 来源清单（全部经 api.github.com 核实，LICENSE 读原文第一行）

```
https://github.com/deepseek-ai/deepseek-harness                278K★ 本体
https://github.com/awesome-dsh-plugin/awesome-dsh-plugin       24K★ 插件精选
https://github.com/dsh-market/dsh-market                      11K★ 插件市场
https://github.com/PolinniZhong/dsh-personal-center            115★ MIT · Token 用量/成本/全局指令/桌宠
https://github.com/liyupi/dsh-kun-like-pet                    113★ MIT · 9 状态动画/任务完成音效
https://github.com/louke6572/dsh-Dfy                            94★ MIT · 余额挂件/桌宠/QQ/B站/脱敏记忆
https://github.com/Andersen216/dsh-whale-girl-live2d            94★ MIT · 鲸鱼娘桌宠/一键部署
https://github.com/zhu1090093659/dsh-pet                        68★ Apache-2.0 · 多宠物注册表/好感度/碎碎念
https://github.com/Yifffan/dsh-plugin-whale-pet                 37★ MIT code only · 鲸鱼伙伴
https://github.com/12we21/cute-fat-fish-pet                     35★ MIT · 蓝毛小女仆/看屏幕吐槽
https://github.com/cyanfish-x/dsh-live2d-pets                   33★ 无 LICENSE · Agent 状态镜像
https://github.com/HuanLinOTO/dsh-plugin-pet-rs                  24★ AGPL-3.0 · Rust 桌宠
https://github.com/tequed232/DSH-L2D                            167★ MIT · Live2D 行为运行时/参数仲裁
https://github.com/Loping151/dsh-nekowhale-stickers             182★ Apache-2.0 · 表情包知识库/MCP
https://github.com/varsian/ghost                                 52★ Apache-2.0 · VoxCPM TTS/口型联动
https://github.com/Yi-111-a/dsh-jingling                          52★ MIT · 鲸灵/可审阅记忆/权限隔离
https://github.com/AcidGr/dsh-web-whale-maid                     10★ MIT · 饱食度/休眠模式
https://github.com/Zoria-Lind/dsh-dafeiyu                          9★ MIT · 大肥鱼/任务管理（已停维）
https://github.com/meto-ventus/dsh-ventus-whale                    8★ MIT · 3D 鲸鱼
https://github.com/yuxino/dsh-blue-whale-maid                      8★ MIT · 任务通知/费用估算
https://github.com/eric-song-dev/dsh-ikun-pet                      11★ MIT · 进度条填充
https://github.com/momori777/Artemis                              438★ 自定义许可 · 不碰
https://github.com/phoiex/AAAAGENT                                220★ Noncommercial · 不碰
```

---

# 27. 非 Live2D / 3D 方向探索（2026-11-11，第 27 轮）

> 用户要求「除了 Live2D、3D 之外的方向探索」。本轮按四条技术路线
> （精灵图动画 / Lottie 矢量动画 / SVG+CSS 程序化动画 / 照片→像素桌宠流水线）
> 调研，全部经 api.github.com 核实许可（规矩 29：读 LICENSE 原文第一行）。

## 27.1 路线对比总表

| 路线 | 代表项目 | 许可 | 素材成本 | 动画细腻度 | 对我们的适配 |
|---|---|---|---|---|---|
| A. 精灵图帧动画 | Shimeji-ee / OpenAnima / Codex Pets | 多源 MIT | 需手绘 46~72 帧 | 中（逐帧，无骨骼） | 🟡 可作轻量档 |
| B. Lottie 矢量动画 | MyDesktopPet / LottieFiles | MIT | 矢量 JSON，可程序生成 | 高（补间动画） | 🟡 可作轻量档 |
| C. SVG+CSS 程序化 | dsh-desktop-pet / lively-mascot | MIT | **零素材**（纯代码画） | 低-中（CSS 动画） | 🔴 **最适合快速落地** |
| D. 照片→像素桌宠 | DuDuClaw / codex-pet-generator | Apache-2.0 / MIT | 一张照片自动生成 | 中（8×9 帧） | 🟡 可作「导入照片」功能 |

## 27.2 路线 A：精灵图帧动画

### `Ertugrulmutlu/OpenAnima`（MIT）

桌面覆盖层引擎：把 GIF / APNG / WebM / 精灵图 / 帧文件夹直接铺在桌面上当可移动浮窗。
- 支持 GIF / APNG / WebM / PNG / JPG / WEBP / 帧文件夹 / 精灵条 / Spritesheet
- 本地运行、轻量、带资产库和桌面检查器
- **可借**：资产类型覆盖全面（GIF/APNG/WebM 都能播），我们的渲染层可以加一路「图片桌宠」支持

### Shimeji 生态（多源）

经典桌面宠物引擎，Java 系。每个角色 = 46 张透明 PNG（128×128）+ conf/actions.xml + behaviors.xml。
- 引擎：Shimeji-ee（Kilkakon，Windows）、ShimejiEE（macOS）、ShimeLinux（Linux X11）、wl_shimeji（Wayland）
- **可借**：`conf/actions.xml` + `behaviors.xml` 的行为声明式描述（把「抛、爬、推」写成 XML，引擎解释执行）
- 我们的 profiles/<m>.js 已经是 manifest 式，但 actions 是代码里写的，XML 声明式更易扩展

### Codex Pets 精灵图规范（openpets / Codex）

- 8×9 网格、1536×1872、每格 192×208
- 9 个动画行：idle / run-right / run-left / wave / jump / failed / wait / run / review
- 配套工具链：repack / inspect / validate / install（Python 脚本，可被 agent 串起来）
- **可借**：精灵图规格标准化（8×9 网格），我们的 deepfish 如果要做精灵图档可以直接对齐这个规格

## 27.3 路线 B：Lottie 矢量动画

### `alpacachen/MyDesktopPet`（MIT）

macOS 桌面宠物，Swift + AppKit + Lottie for iOS。
- 内置 2 个狗动画（Lottie JSON），支持导入自定义 Lottie JSON
- 5 档缩放（50%~200%）、透明浮窗、拖拽、菜单栏控制
- **可借**：Lottie JSON 导入机制（用户可自己导入 Lottie 动画当桌宠）

### Lottie 生态

- LottieFiles：在线创建 + 海量现成动画（免费/付费）
- dotLottie Runtime：ThorVG 引擎，120fps，跨平台（Web/iOS/Android/Flutter/Windows）
- 2025 年 Lottie 成为 IANA 标准 MIME 类型
- **可借**：Lottie 是矢量、文件小、可无限缩放，比精灵图更适合「轻量档」

## 27.4 路线 C：SVG+CSS 程序化动画（零素材）

### `Ares-song-RD/dsh-desktop-pet`（MIT）

DSH 插件，纯 inline SVG + CSS 动画，**零图片素材、零额外依赖**。
- 眨眼、摇尾巴、呼噜全部 CSS keyframes
- 拖拽定位 + localStorage 记忆
- 单点跳跃 + 随机语音气泡、双击循环情绪、右键菜单
- 亮/暗主题、设置页（显示开关/动画开关/情绪选择）
- **可借**：SVG 角色用 CSS 变量控制颜色（`var(--cat-body)`），主题切换零成本

### `lively-mascot`（MIT，npm 包）

零依赖 SVG 吉祥物引擎，40 种情绪、5 个内置角色。
- `createMascot(slot, { type: 'sprout', size: 180 })` → `mascot.setEmotion('10')`
- 支持自定义 SVG/HTML 模型、Codex Image 模型生成角色
- **可借**：情绪→CSS 动画映射（`data-mascot-behaviors` 标签驱动 CSS 规则）

### Deskling（Document Picture-in-Picture API）

纯网页桌宠，用 Document Picture-in-Picture API 开浮窗。
- 4 个宠物全是 inline SVG + CSS keyframes，**整个应用零 PNG**
- 眨眼 = `scaleY(.1)` 在 4.5s 循环的 95% 处
- **可借**：零素材路线（SVG 画角色 + CSS 做动画），最适合快速出原型

## 27.5 路线 D：照片→像素桌宠流水线

### `zhixuli0406/DuDuClaw`（Apache-2.0）

照片 → 像素桌宠，全本地流水线。
- photo → EXIF 修正 → 背景移除（ONNX BiRefNet-general-lite）→ RGBA 抠图
- → 像素量化（64px 网格 + 16 色 median-cut）→ 8×9 精灵图烘焙
- 两种模式：程序化（单张图 + WAAPI 关键帧）/ 精灵图（8×9 逐帧）
- pet.json manifest（Codex Pets 超集）
- **可借**：照片→精灵图的完整流水线规格（背景移除 + 像素量化 + 烘焙），我们的 psd2live 是 PSD→Live2D，可以加一路「照片→精灵图」

### `863683348/codex-pet-generator`（MIT）

上传照片 → AI 生成像素桌宠（Qwen-Image / OpenAI Images）。
- 9 个动画状态：idle / walk / run / jump / sleep / die / action / special / interact
- 输出 spritesheet.webp + pet.json，直接装到 `~/.codex/pets/`
- **可借**：AI 生成路线（不是本地 ONNX，是调 API），适合没有本地模型时

### `EASYGOING45/open-pets`（NOASSERTION，需读 LICENSE 原文）

Codex/Claude Code 桌宠工坊，自带 AI Skill（生图→切帧→校验→安装）。
- Tauri 2 渲染器（~5MB），读 `~/.codex/pets/`
- Skill 契约：1536×1872 / 8×9 网格 / 192×208 单元
- **可借**：Skill 封装思路（把「打包精灵图」的领域知识写成 agent 可调用的 Skill）

## 27.6 判决

### 最适合快速落地：路线 C（SVG+CSS 程序化）

- **零素材**：角色用 SVG 画、动画用 CSS keyframes，不需要美术出图
- **轻量**：整个桌宠一个 SVG + 一段 CSS，几 KB
- **可程序生成**：SVG 是文本，可以用代码生成（或 AI 生成）
- **适配我们**：Electron 渲染层天然支持 SVG+CSS，不需要改架构

### 最适合做功能扩展：路线 D（照片→精灵图）

- 用户上传一张照片 → 自动变成像素桌宠
- 与现有 psd2live 互补（PSD→Live2D 是专业路线，照片→精灵图是大众路线）
- DuDuClaw 的流水线规格完整（Apache-2.0 可借鉴）

### 可作轻量档：路线 A+B（精灵图 + Lottie）

- 精灵图（Shimeji 规格）和 Lottie 都可以作「轻量模型」的替代
- 比 Live2D 省资源（不需要 Cubism Core + WASM + 物理演算）
- 但动画细腻度不如 Live2D（无骨骼、无物理），只能作补充

## 27.7 来源清单（全部经 api.github.com 核实许可）

```
https://github.com/Ertugrulmutlu/OpenAnima              MIT · 桌面覆盖层引擎（GIF/APNG/精灵图）
https://github.com/alpacachen/MyDesktopPet              MIT · macOS Lottie 桌宠
https://github.com/Ares-song-RD/dsh-desktop-pet         MIT · DSH 插件（SVG+CSS 零素材）
https://github.com/zhixuli0406/DuDuClaw                Apache-2.0 · 照片→像素桌宠流水线
https://github.com/863683348/codex-pet-generator        MIT · AI 照片→像素桌宠
https://github.com/EASYGOING45/open-pets                NOASSERTION · Codex 桌宠工坊（需读 LICENSE）
https://lottiefiles.com/                                Lottie 生态（dotLottie / ThorVG / LottieFiles）
Shimeji-ee (Kilkakon) / ShimeLinux / wl_shimeji          多源 · Shimeji 精灵图引擎生态
```

---

# 28. moeru-ai/airi：MIT 竞品深挖（2026-11-19，第 28 轮）

> https://github.com/moeru-ai/airi · 51.5k★ · **MIT** · TypeScript pnpm monorepo
> 「Neuro-sama 开源复刻」：Electron 桌宠（stage-tamagotchi）+ Web（PWA）+ Pocket（移动）+ Godot 实验引擎，
> 玩 Minecraft/Factorio/KSP，Discord/Telegram 接入，Live2D + VRM 双渲染。
> **许可结论：四大竞品（Coopanion AGPL / dsh-pet NOASSERTION / surfcore NOASSERTION / airi）里唯一 MIT，可代码级借鉴（保留署名）。**

## 28.1 与我们同栈的证据

- 桌面版 = Electron 透明置顶窗口（`apps/stage-tamagotchi`），与我们的 pet 窗口同型
- Live2D 渲染用 **pixi-live2d-display/cubism4** —— **与我们同一库**，`stage-ui-live2d` 的滤镜/composable 可直接对照移植
- 模块纪律同构：`core-character` README 明确「每个 renderer 拥有自己的模型配置」「不把 Vue 状态/渲染实例/持久化混进来」——与我们规矩 9（同一数值只有一处定义）同型

## 28.2 值得借鉴（按价值排序）

### ① 屏幕环境光自适应（价值高，但非 bug 修复 —— 见 §28.5 订正）

`packages/stage-ui-live2d/src/filters/screen-ambient-light.ts`（640 行，注释极佳）+ `stage-shared/screen-ambient-light`：

- **采样**：截屏 → 排除自己窗口矩形 + `paintedAlpha` 掩码（角色画过的像素绝不进测量）→ 环境光图（`AmbientLightMap`）
- **渲染**：PIXI Filter 两个通道——背光缘（rim，σ=0.004×窗高≈2px）+ 环绕带（wrap band，对模型 alpha 做高斯模糊，r=rim / g=wrap 一遍 blur 链两用）；模型内部亮度按屏幕光缩放
- **参数**（全部带物理注释）：`darkBase 0.45`（黑屏地板亮度）/ `baseCurve 2`（响应曲线幂）/ `localShare 0.5`（局部光/全局光配比——全局项保证拖窗不闪，局部项让旁边的亮窗单侧照头）/ 中性色权重 0.35（桌面多灰，纯均值不出颜色）
- blur 半分辨率（2x 屏 1 texel/CSS px）、6 taps × 0.5σ、wrapPadding 16px（防 silhouette 贴框读自身 alpha）
- **比 Coopanion 柔光光圈（GDI 0.8s 取像素比一圈灰）更成体系**：这是「模型融入桌面光照」，不只是描边可见性

### ② agents 单一职责 LLM 工具（对照我们 W48 决策 AI）

`packages/agents`：每个 agent 只管一个 prompt+一个请求形状+一个解析器，不选模型不选供应商（调用方注入 `GenerateText`）：

- `voice-end-judge`：判断**停顿中的语音**是否说完了（VAD 断句的语义兜底）
- `transcription-rephrase`：清洗一句 ASR 文本（口语赘词）
- 与 W48 决策 AI 同型；`voice-end-judge` 对我们 VAD/ASR 断句是现成的补强方向

### ③ 触摸命中（对照我们规矩 31 摸头）

`composables/live2d/touch.ts`：作者 hitArea 名（`/head|face/i`）优先 → 无声明时 head-box + **drawable 网格三角命中**（`isPointInLive2DMesh` 点在三角形遍历——包围盒会把抬手与身体间的空腔也算身体，网格不会）。pat（按下划过头）与 tap 区分。

### ④ focus-bias 注视配比（对照我们 updateGaze）

`composables/live2d/focus-bias.ts`：`headGain 0.55 / bodyGain 0.15`（眼拿余量）、`fadeSeconds 0.4 / followSeconds 0.12`，角度换算 `head 30° / body 10°`。全是可校准的量化初值。

### ⑤ head-anchor（对照我们 headTopY 实量）

`composables/live2d/head-anchor.ts`：量头顶时**跑模型 physics**（头发/挂件摆动算进头）——与我们「头顶只用量出来的 headTopY，绝不锚 petRect.y」同思路，但更进一层。

### ⑥ motion-control-spring / beat-sync / MAGIC

- 逐轴弹簧：settle 阈值 0.001（位置+速度）、最大步长 1/120s（防大 dt 爆炸）
- beat-sync：BPM 检测+节拍驱动身体 Y/Z 微摆、风格轮换、autoStyleShift
- **MAGIC**（`motion-driver-magic`）：VAR/AR-HMM 从录制动作拟合「马尔可夫动画生成器」+ 种子生成 + crossfade（from/to 两个生成器同步推进混合）——**活人感的天花板路线**，复杂度高，记为长期方向

### ⑦ 模型工具链

`utils/`：live2d-validator / live2d-structure-report（模型结构体检）/ **zip-loader 含非 ASCII 文件名解码**（GBK/Shift-JIS 乱码防护——对我们 models.zip 分发是现成的坑位预防）/ OPFS 存储。

### ⑧ lipsync 分层

`model-driver-lipsync`：shared 入口（纯函数，Node 可测）与 runtime 入口（Web Audio 工厂）分离；AEIOUS 帧转稳定 AEIOU 权重 + 赢家选择 + 静音检测 + 平滑。与我们 W63 口型联动（tts.js lipEnv）同型，纯函数可测的分层值得对齐。

## 28.3 不借

- 玩游戏代理（Minecraft/Factorio/KSP）——不在「安静陪伴」定位
- Monorepo 规模（repo 644MB、70+ packages、i18n/Crowdin/sponsorkit 全家桶）——我们的小仓节奏装不下
- VRM/MMD/Spine/tachie 多渲染器矩阵——我们只做 Live2D
- 记忆：memory-pgvector 只是服务端模块壳；Memory Alaya WIP 无可抄实现；我们的 W56 分层摘要已覆盖
- DuckDB-WASM/pglite 浏览器数据库——我们是 Electron 主进程，无此需求

## 28.4 生态外围（记档不展开）

xsai（LLM 统一 provider，他们自研）、unspeech（ASR/TTS 统一代理「speech 界 LiteLLM」）、MCP Launcher（「Ollama for MCP servers」）、proj-airi 子组织（webai-realtime-voice-chat 全链路示例：VAD+STT+LLM+TTS）。

## 28.5 订正：环境光滤镜的触发前提是假问题（2026-11-19）

**不要因为 whalegirl"显黑"去上环境光滤镜——看了真机截图（`debug/whalegirl-ink2.png`）后发现模型渲染完全正常**：黑发、白衬衫、深蓝裙子、白袜、尾巴、呆毛，颜色清晰。此前"身体是深蓝(0,32,64)所以显黑"的推断来自**纹理像素采样**，而不是实际画面——纹理里的深蓝是裙子，不是通体。

真正的"黑"是 `configureTopicStream` boot 崩溃（W57 引入，main.js 只 import 模块对象却直接调函数名 → ReferenceError → 窗口不创建）时看到的旧画面 / 打包版残留。已在 `5f8f8fc` 修复并真机 probe 复验。`buildEmoTarget` 那套别动。

**因此 §28.2 ① 环境光滤镜降级为「可选增强，非 bug 修复」**：将来若要做，应该是"让模型融入桌面光照"的美学功能（配置开关、默认关），不是 bug 修复；且必须在 PIXI v8 下重写（airi 是 v7 GLSL，`texture2D`/`varying`/`new Filter({glProgram})` 全部不兼容，v8 要 `in`/`out`/`texture()`/`Filter.from({gl:{fragment},resources})`）。

**其余借鉴的契合度复核**：
- ③ 网格三角命中 —— 我们 `isOverPet()` 已是**像素级 alpha 判定**（`maxAlphaNear` 读渲染后帧缓冲），比网格三角更准（半透明也算），**不用抄**。
- ⑤ head-anchor 跑物理 —— 我们 `headTopY` 已实量头顶（扫描帧缓冲），同思路已落地。
- ② voice-end-judge（LLM 断句）—— 我们是本地 VAD，加 LLM 判断=增延迟+成本，契合度低，只记档。
- ⑧ lipsync 分层 —— W63 `tts.js lipEnv()` 已落地。
- ⑥ MAGIC 程序化动作 —— 长期方向，非当前痛点。

**本轮实际落地只有一件事**：`5f8f8fc` 修 boot 崩溃（真机 probe 发现，Node verify 抓不到）。这再次验证规矩：真机采样不可省，Node 单测覆盖不到 boot 编排。

**后续（2026-11-19 当日）**：用户拍板 **whalegirl 代码保留归档、但不使用**，已按 deepfish 同型机制退役（`retired: true` + `APPEARANCE_MODELS` 摘除 + 存量配置回落 hiyori），详见 `docs/custom-model-plan.md` §12.9。故本节「对症 whalegirl」的历史表述全部作废 —— 不要再拿一个已退役的模型当需求依据。

---

# 29. 六个 AI 伴侣 / 数字人仓库借鉴评估（2026-12-17，第 29 轮）

> 用户给出 6 个 GitHub URL，问「有没有值得借鉴参考的」。本轮**只评估不改码**。
> 许可一律读 `LICENSE` 原文首行，不信 README 自述 / GitHub badge（规矩 29）。
> 本项目自身：MIT（`package.json` `"license": "MIT"`）。airi / Open-LLM-VTuber 已在 §12.2 / §12.3 / §28 深挖，本轮只记增量。

## 29.1 逐仓库裁定

| 仓库 | 许可原文（一手） | 裁定 |
|---|---|---|
| `GY19A/jev-stage` | MIT, Copyright (c) 2026 GY19A；VRM/VRMA 资产另计 | ⭐ **本轮最大收获**：借设计思想，不搬代码 |
| `moeru-ai/airi` | MIT, Copyright (c) 2024-PRESENT Neko Ayaka | 已深挖，本轮仅确认活跃（最新提交 2026-12-16），**无新增可借点** |
| `Open-LLM-VTuber/Open-LLM-VTuber` | MIT, Copyright (c) 2025 Yi-Ting Chiu；Live2D 样本模型另许可 | 旧结论仍有效；**新信号：v2.0 完全重写、v1 停收 feature PR** |
| `xszyou/Fay` | 🔴 **GPL-3.0 全文**："GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007" | 只借 UX/设计，**代码绝不碰**；README「完全开源，商用免责」与 GPL copyleft 冲突 |
| `lipku/LiveTalking` | Apache-2.0, Copyright [livetalking@lipku] | 视频帧口型路线（wav2lip/musetalk），与 Live2D 参数驱动不同路；借两点思路 |
| `duixcom/Duix-Mobile` | 🔴 **自研 Community License**：>1000 MAU 须单独申请授权 + 强制 "Powered by Duix.com" + 模型名前缀 | 不碰代码；只记「端侧 <120ms（骁龙 8 Gen 2 口径）」产品方向 |

## 29.2 jev-stage 的三个可移植设计思想（重点）

1. **枚举化决策 + calibrated probability 做自主门控**：一次前向返回 `choice` + `confidence` + `probabilities`（真分布），页面按 enum 分支，170–300ms，无文本生成、无 JSON 解析。→ 对 `proactive` 的「什么时候值得开口」：可借「置信度阈值决定自主行动 vs 闭嘴」的门控形态；**不可搬其付费 API 依赖**（TypeSafe + CORS 代理，与我们「本地优先、无额外 API Key」冲突），置信度须用本地可算来源。
2. **`criteria` 用自然语言描述「何时适用」而非裸标签名**：`{ excited: "celebration, hype, invitations to play" }`，边界消息上比单个 class 名准。→ 零成本用到 `[emo:xxx]` 注入 / W48 决策 AI 的 prompt（规矩 22 的注入链不动）。
3. **资产 provenance 纪律**：CC0 VRM 仍用 SHA-256 对比上游下载验来源；`allowRedistribution: false` / `modification: prohibited` / `commercialUsage: "corporation"` 是**独立权限位**，商业使用权 ≠ 再分发权；Mixamo FBX→VRMA 不改变许可。→ 与规矩 29、hiyori 官方素材红线同构，可直接引为佐证材料。

另两条同构佐证：reaction 播时 **token guard 防过期 idle timer 抢回舞台**（= 规矩 16 代际令牌 + 规矩 18 cancelMoveAnim/cancelAutoMotion 粒度）；手动预览**明确标注 no AI、不虚构 decision/confidence/latency**（= 规矩 28 负对照 / 规矩 30 注释跟实际值走）。

## 29.3 其余四家的可借增量

- **Open-LLM-VTuber**：① 可继承的 Agent 接口（换 HumeAI EVI / OpenAI Her / Mem0）→ 对照 W48 决策 AI 的 provider 抽象；② v2.0 推翻重写 = 头部项目也在反思架构，我们模块化路线（provider 化、逐段合并配置）方向得到侧面印证；③ 旧档案「内心 OS 展示」仍在（我们 drain 剥 `[think:]` 丢弃）。
- **Fay**（只借形不借码）：基于**日程**的主动对话（我们是 idle 边界 + info-gain，属事件驱动，日程驱动是互补维度）、意图接口 / `qa.csv` 配置化语音指令、MCP 工具管理（我们 MCP 默认关）。⚠️ GPL-3.0 强 copyleft，任何代码级复制都会污染我们 MIT 许可。
- **LiveTalking**：不说话时播自定义视频 = 我们静默期漫步的同型思路；`registry.py` 去中心化注册 = provider 化对照。衍生视频需带水印的声明要注意。
- **Duix**：端侧无云端依赖、流式 + barge-in、voice start/end 回调——产品方向印证，许可红线不碰实现。

**一句话**：真正的新东西只有 jev-stage 一家（且是思想不是代码）；airi / OLv 已知，Fay / Duix 是许可红线，LiveTalking 路线不合。

## 29.4 落地记录（2026-12-17，用户拍板「② ③ 落地」）

### ② criteria 写进表情协议 ✅
- `src/main/config.js` 新增 `EMOTION_TAG_CRITERIA`（8 情绪各一句"何时适用"），`PERSONA_PARTS` 的 emotion.def 逐条拼进默认 system prompt；`EMOTION_TAGS` 那行**保持单行原样**（verify-rename/tray-dump 按 `^const NAME = .*;$` 切片，改多行沙箱就找不到）。
- 两个 vm 脚本补切新常量：`debug/verify-rename.js` 加 `sliceObj()` + `[H]` 段五项断言（键集一致 / 非空中文 / 引导语 / 真拼进 prompt / 无 undefined）；`debug/tray-dump.js` 用现成 `sliceObjConst` 补切（同 skinLabel 坑）。
- 验证：verify-rename 59/0、tray-dump exit 0、verify-line-pools 全过；负对照删一条 criteria → `[H]` 立刻红、exit 1。

### ③ provenance 纪律 ✅（并顺手堵住一个真泄漏风险）
- `tools/make-models-zip.js` 加**再分发白名单**（默认拒绝）：只收 hiyori/whale；deepfish（素材禁止二次分发）/ selfmade（未发布）即使本地有也不进 `models.zip`。打包自检加白名单断言。
- 🔴 **负对照挖出真 bug**：一开始只用 `outOfWhitelist` 判越权；把 deepfish 误加进白名单后断言全绿、exit 0，而 zip 涨到 66MB 把禁止分发素材收了进去。修法是加一条**独立硬禁止清单** `FORBIDDEN`（不读白名单）。重跑：正常绿、误加 deepfish 红 exit 1。这就是规矩 28「只见过绿色不是证据」的又一个活例。
- **README** 加「素材权限位与分发白名单」小节：三权限位表（可用/可商用/可改/可再分发，互不推导）+ 白名单执行说明 + SHA-256 验源与"格式转换不改变授权"声明。
- ⚠️ 当前 `dist/models.zip` 是旧包（4.2MB，只含 hiyori+whale，干净），本轮未覆盖它；改动在打包脚本，下次 `pnpm run models` 生效。

**未碰**：deepfish 当前 `retired: true`（以档案字段为准），本轮既没改它的启用状态，也不在文档里对状态下结论；它的代码/素材一律未动。

## 30. shinshin86/mesh-avatar-studio（2026-12-17，第 30 轮，只评估）

> https://github.com/shinshin86/mesh-avatar-studio · 主体 **MIT**（LICENSE 首行 `Copyright (c) 2026 Yuki Shindo`）· 三语 README（日/中/英）
> 定位：**一张插画 → 可动 2D 网格头像**：会眨眼、说话、转头、呼吸、甩发。coding agent（Claude Code / Codex）备好头像，
> 本地编辑器拖拽微调 + 实时预览。最新提交 2026-12-16（仍在活跃）。
> ⚠️ **不是对话/VTuber 竞品**，是**自制头像工具链**——恰好命中我们 `custom-model-plan.md` 降档后的「全 AI 链路」。

### 30.1 渲染路线：接不了（记档，不追）
- 自有格式 **`mesh-avatar` v1**：`avatar.json` manifest + `rig.json`（**源图坐标**描述变形）+ `built/` PNG 图层 + `.mavatar`（stored ZIP）。
  明确**不是 Cubism / .moc3 / .model3.json**。我们是 `@naari3/pixi-live2d-display/cubism5`，格式不通用，runtime 接不了。
- 实验性 Rust runtime + 透明 macOS 桌宠 + MediaPipe 面部/身体追踪（Apache-2.0，默认关）——都不是我们的栈与定位。
- 结论：**不追它的渲染，也不用它替换 psd2live**（我们已跑通 Cubism 5 PoC，见 custom-model-plan §12）。

### 30.2 值得借的四条（思想/纪律层）

1. 🔴 **把工作流固化成 SKILL.md 让 agent 执行**（最契合用户偏好）：`skills/create-avatar/SKILL.md` 有标准 frontmatter
   （`name` / `description` 写明触发场景与"何时用/何时不用"），正文 6 步（开头一次性问清 → 环境检查 `npm run doctor`
   → 按 `docs/agent-guide.md` 建头像并写 HANDOVER.md → `pack-avatar` 导出 → 私有页展示 → 报告遗留问题），
   细节放 `docs/`（agent-guide / rig-fields / format / reference）——**正是「SKILL.md 精简 + references 展开」的 Agent Skills 规范形态**，
   与我们 `personal-agent` 技能同构。对我们：自制模型链路（W35 全 AI PoC）将来可照此固化成一个 skill。
2. **可选 sprite 缺失即降级，不要求整套**：`format.md` 原文 "Sprites are optional individually; readers must not require a complete set"、
   "When an optional drawing is missing, the runtime uses the existing eye or mouth behavior"。
   → 与我们降档后的 `emotionAlias` 未知情绪回退、`mouthOpenMax` 夹幅度是同款"容错不要求全档"哲学，互相印证。
3. **验证器只验结构、不替用户判质量**：`validateAvatarFiles()` 查 schema/版本/矩形边界/元数据一致，
   明说 "does not judge artwork or animation quality… Review the rendered avatar after validation"。
   → 同规矩 28「行为测不出的加断言、但别把断言当质量证明」，也与我们 verify 套件 + 真机 probe 的分工一致。
4. **素材条款的独立权限位**（再次印证刚落地的 ③）：样本 Miko 可商用、可改、**可随作品整体再分发，但禁单独再分发/素材合集**
   （`MIKO_ASSET_TERMS.md` 原文 "redistributed as an integral part of software… Standalone redistribution, asset collections… prohibited"）。
   → 与 hiyori「禁改设计」、deepfish「禁二次分发」是第三种组合；进一步坐实"商用权/改版权/分发权互不推导"。
   ⚠️ 我们**不引入 Miko 素材**（只借条款写法）。

### 30.3 一句话
不是竞品、不是渲染替换；真正值钱的是**「agent 做粗活 + Skill 固化工作流 + 本地人工微调」这套范式**，
以及"可选件缺失降级 / 验证不替用户判质量 / 素材权限位独立"三条纪律。可与 §29.4 已落地的 ③ provenance 对照阅读。

---

## 31. OpenAmika（2026-12-18 查，一手：README + LICENSE + agent 手册 + 源码）

仓库 `zeekk0/OpenAmika`。GitHub API 一手：**876★ / 123 fork**，created `2026-11-03`、
pushed `2026-12-13`，main 分支，Python，`license.spdx_id = NOASSERTION`；README 提到 v1.1.0（2026-11-09）。
定位原文："Amika is a Live2D anime girl who talks with you by voice and text in real time, remembers you,
and lives with you in your city." 与 2D 桌宠同赛道，但**架构是 Python 多进程栈**，与我们 Electron 不同。

### 31.1 许可（读了 LICENSE 全文，不信 spdx_id / badge）
- 代码 **MIT License, Copyright (c) 2026 MekaHime Inc.**（LICENSE 原文首行）——这又是一次
  "GitHub `spdx_id=NOASSERTION` 但原文就是 MIT"的活例（规矩 29：抄第三方先验许可，读全文第一行）。
- 🔴 **"Amika herself is not MIT."** 角色 / 美术 / 声音 / Live2D 模型 / 纸娃娃是 MekaHime Inc. 的
  **personal-use license**：个人使用、18+、禁再分发 / 重托管 / 拿去训练其它模型；
  creator rules 允许社交平台收益（需可见署名）与 ≤US$1,000 周边。**我们不引入任何 Amika 资产**。
- 依赖：`ui/vendor/live2dcubismcore.min.js` = Live2D 专有（同我们红线）；
  `pixi-live2d-display 0.4.0` 是 **Cubism 4 / PixiJS 6** 老栈（我们是 cubism5 / Pixi8）→ 渲染无可借。
  Hermes Agent = MIT、**nanoMuse = GPL-3.0-or-later**（若将来接 helper 须注意，我们 MCP 默认关）。
- 技术栈原文："Built on SenseVoice, GPT-SoVITS, bge-m3, Qwen3-VL, pixi-live2d-display with the Live2D
  Cubism SDK, OpenRouter, Ollama and the Model Context Protocol." —— SenseVoice / GPT-SoVITS 我们早已调研
  （见 §11 / §17 附近：ASR 一体模型；TTS 因体积显存判不合适，我们用 WinRT + 系统音色），**无增量**。

### 31.2 真正值得借的四条（思想 / 纪律层，代码一行不抄）

1. 🔴 **`README_IF_YOU_ARE_AI_AGENT.md`：仓库内的 agent 操作手册**。9 条 Hard rules 开头，然后
   进程/端口表（默认端口 + "read `settings.json`, never assume the default"）、repository map、
   模型表（来源 + pinned revision + SHA-256）、step-by-step 预期输出、失败解读。
   最硬的三句："Her assets are not yours to share." / "The license is the person's decision."
   / "IoT needs the person's acceptance, never yours." 还有 "Never print" secrets、"Who can reach her is
   the person's decision"（不许 agent 代填 allow-list / 公开频道 / 缩短 `never_say`）。
   → 与我们「外部副作用先确认意图」「不向日志暴露凭据」「打扰类默认关」同构，但**颗粒度更可执行**。
   我们项目有项目规则 + ARCHIVE-details.md，却没有一份"专门给 agent 看的操作红线手册"——值得补一份。
2. 🔴 **契约副本 parity test + 模板词表自检**：`brain/po_contract.py` 在 brain 与 speech 两侧各一份，
   `tests/test_shipped_copies.py` 断言字节相等；同一模块提供 `--check-templates DIR`
   校验 prompt 模板里的情绪词表与代码常量 `EMOTION_SETS` 完全一致（多 / 少都报错）、`--vocab` 导出词表。
   → 与我们刚落地的 ② criteria（`EMOTION_TAGS` 单行切片 + 两个 vm 沙箱补切，漏切就全红）**同题**：
   它把"重复定义必须相等"做成了自动断言，而不是靠人记得补切。值得升级为 W 项。
3. 🔴 **CI 过滤器的静默跳过陷阱**：CI 跑 `pytest -k "not live"`，而 pytest 的 `-k` 匹配**子串**，
   普通测试只要名字里含 `delivery` / `lives_in` 就**静默不跑**。它用 `tests/test_ci_filter.py` 用 AST 扫所有
   test 名并断言；更妙的是 `WORD = "li" + "ve"` 拼两段，让这个守卫文件自己不命中自己的规则（自指规避）。
   → 我们虽不是 pytest，但"过滤 / 跳过导致测试静默不执行"是同构风险，归入规矩 28：
   **"只见过绿色的断言不是证据"的新变种——连跑没跑都要验**。
4. **一键诊断包**：`launch.py --check`（不启动进程，端口状态）与 `--diagnose`（不启动进程，
   写 `logs/diagnose-*.zip`：启动检查 + 日志尾 + **去掉密钥的 settings** + 版本 + 磁盘剩余 + GPU 内存）。
   → 我们有 `PET_*` 与一堆 verify，但没有统一"用户报问题一键打包"的形态，值得借。

### 31.3 记档印证（已有 / 不追）
- **69 emotion keys** = 5 registers（polite/casual/serious/intimate/whisper）× 情绪 → `register_emotion`
  （如 `casual_neutral` 为默认回退）；别名表含**拼写容错**（`embarrased→embarrassed`、`suprise→surprise`）。
  它这 69 是 **TTS 音色 key**，我们 8 个是 `[emo:]` 渲染协议标签，层级不同不能直接套；
  但"情绪 × 语气 register 正交 + 默认回退 + 拼写容错别名"这个**设计形态**可供我们 criteria 参考。
- `我说：` / `我心想：` 深层/表层输出契约 + `【想想】`/`【接着说】` 控制标记、speech/thought 分离
  → 与我们 `createStreamFilter` 三级清洗 + `[emo:]` 协议同题，实现不同，不搬。
- 摄像头先由本地小模型（Qwen3-VL）描述、只把描述送 LLM → 与我们 G23「看一眼屏幕」同构。
  "Skip what she just said" 默认开 = 我们 `repetition-guard.js`；主动三档 / 平台默认关 = 规矩 14。
- 桌面宠物用 WebView2 / Qt6 WebEngine 透明置顶窗 —— 我们 Electron 已实现，形态同构不追。

### 31.4 一句话
不是"又一个对话竞品"；真正值钱的是**把 agent 边界写成仓库内可执行手册**，以及
**契约副本 parity test / CI 过滤静默跳过 / 一键诊断包**三个工程纪律。资产与渲染栈一律不碰。
本轮评估时只评估；**2026-12-18 用户拍板"把能借鉴的都借鉴进来"后四条已全部落地**，见 §31.5。

### 31.5 落地记录（2026-12-18，思想层借鉴，代码/资产均未抄）

1. **① agent 手册** → 新增仓库根 `AGENT_HANDBOOK.md`：10 条 hard rules（外部副作用先问人 /
   不新增 API Key / 凭据不落盘 / 素材不是我们的 / 许可读 LICENSE 原文 / 只跑当前源码 /
   判绿看 exit code / 配置走 patchConfig / 自动动作不落盘窗口位置 / 不编造）、
   仓库地图、模型表、命令预期输出、失败解读、agent 边界。
   🔴 **没有 pinned revision / SHA-256 台账是事实（证据不足）**，手册如实写明，不编数字。
2. **② 契约 parity** → 新增 `debug/verify-contract-parity.js`：
   `LIMITS.scale ↔ SCALE_MIN/MAX`（此前只有注释写"必须一致"，零断言）、
   `DEFAULT_CONFIG.llm ↔ LLM_TIMEOUT`、criteria 键集与八条判据逐条进 prompt、
   沙箱切片 parity、名字区间单一真相。
   负对照：改 `SCALE_MAX` 或删 tray-dump 的 criteria 切片 → 立刻红 exit 1。
   顺手修掉 `config.js` 里过时的 `NAME_MIN/NAME_MAX` 注释（渲染层早无这份副本）。
3. **③ 静默跳过守卫** → 新增 `debug/verify-suite-guard.js` + `tools/verify-suite-manifest.json`
   （清单必须放 `tools/`：`.gitignore:38` 忽略 `debug/*.json`，放 debug 下新克隆会 require 失败）。
   🔴 真陷阱：`verify-name-e2e.js` 名字叫 verify，实际只 spawn 应用写日志、**零断言 exit 0 恒绿**。
   现在 92 个 verify-*.js 必须逐个在显式门禁清单（84）或 SKIP（8，每条写明理由）里；
   门禁内脚本必须有失败出口；判定只看 `spawnSync.status/error/signal`，不 grep stdout。
   `--self-test` 含"失败码+满屏 PASS 判红 / stdout 有 FAIL 但 exit 0 判绿 / 按子串过滤豁免"等负对照。
   SKIP 的 8 条理由都基于 2026-12-18 全量实测与干净基线 `e578572` 对照
   （`verify-g10-g12` 基线同样红；`verify-stats` 网速偶发 0、两边重跑均过 → flaky）。
4. **④ 一键诊断包** → 新增 `tools/diagnose.js`：不启动应用、不联网、输出 zip
   （启动检查 / 三条台账尾 / **脱敏 config** / 版本 / 磁盘 / nvidia-smi GPU），
   **明确不收 chat-history.json / memory-facts.json 原文**。
   `make-models-zip.js` 的 ZIP 写入器加 `require.main === module` 守卫后导出复用，CLI 行为未变
   （正负对照重跑：正常 exit 0；误放 deepfish 进白名单 exit 1）。
   `--self-test` 8 项全过，含"故意塞裸 key 必须被拦下"负对照；真机打包 8 条目、脱敏 4 处。

**未越界**：OpenAmika 资产 / 渲染栈一行未碰；Fay / Duix 代码一行未抄；deepfish 启用状态未动。
**未做**：概率门控只写设计笔记（`enhancement-backlog.md` 末尾），阈值无一手数据不拍脑袋。

### 31.6 增量挖掘（2026-12-22，本地全仓 `eda5e63` / 2026-12-19）

> 按用户立规把仓库完整克隆到本地（`_research/OpenAmika`，355 文件 / 199 py+md）做一手挖掘，
> 不再逐文件 WebFetch。HEAD 比 §31 查的 12-13 新 6 天，提交信息
> `Memory writer: off the endpoint that left OpenRouter, and no longer left to one provider`。
> §31.2 四条已落地（见 §31.5），本节只记**此前未覆盖的新增量**。

**① 记忆写盘的生产级门控与有限重试** —— `brain/f_memory.py:1-18, 43-68, 651-727`：
- 头部自述生产规模 **4,000 jobs / 12,700 vectors / 218 MB snapshot**；运行时"无调度器、网络客户端、凭据"，
  API dispatch / 计量 / schema 校验全由回调拥有，**失败或不确定即阻塞 job**。
- `AUTO_RETRY_DEFAULTS = {max_attempts:3, backoff_s:[60,300,1200]}` + `TRANSIENT_ERROR` 白名单，且
  `DISPATCH_STATES = {extracting, embedding}` —— **只在 provider dispatch 阶段失败才可能重试**；
  校验 / 入库阶段失败必立刻阻塞（重复同一个确定性错误毫无意义）。
- `persist_gate`（一轮对话在飞时不写 snapshot，最多延 `persist_delay_s=120s`）+ `settle()`：
  **job 只在「持有它的那次写盘完成后」才标记 complete**；已完成 job 文件移进 `jobs/completed/`，
  worker 与 status 只读 pending。
- 对照我们：`memory.js` 原子写 + W64 `usage.js` 1500ms 延迟落盘 + `flush()` 已是同型；
  我们是本地 JSON、无 provider 网络调用，**只借「瞬态才重试 / 确定性失败立刻阻塞」的纪律**，
  不引重试队列复杂度。

**② utterance commit once** —— `tests/test_commit_once.py:1-3`：stop 后重复提交已提交话语 → 回答两次；
`force_stop` 只提交仍在进行中的，且 5 秒内同文本（小写、去标点空格）重复 commit 直接丢弃。
→ 对照我们语音/打断路径的重复提交风险，记档待核（当前无一手复现，不臆断有 bug）。

**③ 缓存命中率口径** —— `tests/test_cache_hit_rate.py:1-6`：只统计 provider **真的报了 cache 数值**的调用
（OpenRouter `cached_tokens` / Anthropic `cache_read_input_tokens` / Gemini `cachedContentTokenCount`）；
Ollama 与本地 embedder 不报 → 记 **"n/a"，绝不当成 0% miss 拉低均值**。
→ 对症我们 W64 `usage.js` 按模型聚合的成本/用量面板：将来接不报缓存的 provider 时照此口径。

**④ 诊断包的词汇级日志脱敏 + AST 守卫** —— `launch.py:2650-2652`、`tests/test_launch_diagnose_words.py:1-12`：
诊断 zip 保留日志的时间 / 服务 / 事件，**去掉她说的话、别人写给她的话、发送者与频道名**；
用 AST 扫所有日志调用点，新增日志行若写出样本话语而脱敏正则没覆盖即判红。
→ **本轮已落地进 `tools/diagnose.js`**：一手核对 `topic-stream.js:94-100` 的 `topicsFromHistory`
确实把对话原文写进 `proactive-topics.jsonl` 的 `text` 字段（最多 40 字），而我们 12-18 版只遮密钥、
原文会随包出去。新增 `wordsOut()` 按字段名白名单（`text|utterance|reply|message|content|sentence`）
替换成 `[WORDS_OMITTED]`，保留 `reason/head/status/source/at` 结构；坏行不再收正文；
`--self-test` 15 项全过（含"原文不进包 / 结构保留 / 枚举不误伤 / 裸 key 负对照"）。
`README.txt` 与 `meta.json` 同步写明口径。

**⑤ 流式解析等价性** —— `tests/test_parity_deep.py:1-16`：把归档 deep 输出按随机分块（1–40 字）
喂流式解析器，断言与规范解析器的文本 / 语气 / 音效逐字等价。
→ 对照我们 `createStreamFilter` 三级清洗（规矩 22）的"绝不吞字"，是很好的回归形态。

**⑥ 记档印证**：`docs/ARCHITECTURE.md` 的 post-speech clerk —— **她总是先说话，工具在她文本定稿后才跑**，
与「安静陪伴」及 W48 决策 AI 的谨慎口径同构；`docs/proposals/tools-layer.md` 顶部自标
`Status: superseded`（诚实标注过时设计、只留推理过程），可作我们文档维护的样板。

**边界**：Amika 资产 / 渲染栈一行未碰；OpenAmika 代码一行未抄；只借纪律与本轮已落地的脱敏护栏。

---

## 第 32 轮：`shinshin86/mesh-avatar-studio`（2026-12-22，MIT · 可代码级借鉴）

### 32.0 一手事实
- 仓库：`shinshin86/mesh-avatar-studio`，HEAD `239565b3b81d4d28ef4f25e720e54d01cdd2d946`（2026-12-20），
  2735★ / 299 forks，default branch `main`，描述「Turn one illustration into an animated 2D mesh avatar
  with a coding agent and a local editor」。
- 🔴 **许可实证**：`LICENSE` 原文第一行 `MIT License`，`Copyright (c) 2026 Yuki Shindo`；
  与 API `spdx_id=MIT` 一致。⇒ **代码可代码级借鉴**（保留版权声明），与 AGPL / NOASSERTION 那批只借思想不同。
  注意仓库内 `samples/miko-qipao/MIKO_ASSET_TERMS.md` 与 `vendor/mediapipe/LICENSE` 是**素材/第三方**条款，
  代码 MIT 不覆盖它们。
- 形态：TS/WebGL 2D 网格变形 runtime（`packages/runtime`）+ 本地可视化 rig 编辑器（`src/editor/`）
  + Rust/wgpu 原生实现（`native/`，实验性）+ 给 coding agent 的完整流水线（`skills/create-avatar/SKILL.md`、
  `docs/agent-guide.md`、33 个 `tools/*`）+ 单文件 `.mavatar` 归档 + 浏览器面捕/OBS 直播页。
- 本轮一手依据：完整 recursive git tree + 核心 33 个文本文件逐行读（含 `AGENTS.md`、
  `skills/create-avatar/SKILL.md`、`docs/{agent-guide,quality,format,rig-mapping}.md`、
  `tools/{vision-check,grid,overlay,render-poses,doctor,validate-rig,validate-avatar,quality,quality-metrics}.{py,mjs}`、
  `packages/runtime/src/rig/validate.ts`、`native/README.md`、`native/conformance/sync-motion-data.mjs`）。

### 32.1 真正值得借的四条

1. 🔴 **视觉坐标能力前置门禁 +「每步检查 + 三轮上限 + 不看图不许报成功」**（已落地，见 §32.4）。
   - `tools/vision-check.py:19-87`：随机生成 12 个编号标记（间距 >140px），agent 读 `check.png` 写坐标，
     `score` 判 `median <= 4 px && max <= 10 px`；**答案写进 `.key.json` 但不许读**；不过就停并告知用户
     「这个模型读坐标可能不准，后续大部分要手改」。`docs/agent-guide.md:32-42`。
   - `docs/agent-guide.md:75-118, 132-157, 358-363`：每个部件先画**放大网格**（全图 50px，眼睛 5px），
     禁止从全图目测；`tools/overlay.py` 把 rig 叠回源图逐项复核（眼 `opening` 误差 ≤2px、睫毛全在 `roi` 内、
     发丝不落皮肤/背景）；`tools/render-poses.mjs` 渲染固定姿态（rest / 闭眼 / 张嘴 / ±30°转头 / ±15°倾斜 /
     表情 / 甩发）并看 contact sheet + 眼嘴放大裁切；**三轮上限**，仍不过就停下如实报告残余缺陷；
     「Not acceptable」明列「未经放大网格估坐标」「跳过 overlay/pose 检查或没看图就报成功」。
   - 🔴 对症我们：`custom-live2d-pipeline` 的 bbox/keep 表、layout manifest 全靠 agent 读坐标；
     我们出过「模型黑」和「只剩头顶一撮毛」两次靠真机截图推翻推断的翻案
     （`docs/enhancement-backlog.md` 2026-10-31 两条），缺的正是这道**先测读数、后由图定案**的门禁。

2. **定量形变体检 + 确定性报告 + 基线回归**（借形态，不引引擎）。
   - `docs/quality.md` + `tools/quality-metrics.mjs` + `tools/quality.mjs`：7px 网格覆盖全图，
     20+ 固定姿态与 16 组极值姿态（头 X±30° / Y±15° / Z±15° / 身 Z±10° 全组合），
     量 `flipped`（三角形翻面）、`areaRatio`、`anisotropy`、`stretch`、`maxDisplacement`
     与最差三角形位置；时间维量 `vertexJitter` p99 / `reversals`/秒，并区分「场景切换 ±3 帧」伪影。
     报告**去掉时间戳和绝对路径**，同 rig + 同 seed 字节一致；`tests/motion-trace.test.ts`
     把每秒参数/物理采样锁进基线（参数 1e-6 精确、物理 ±1e-6 容差），新 key 允许但不放宽旧 key。
   - → 我们 `verify-*` 是断言式、偏功能；「几何退化定量指标 + 同种子确定性报告」可作为将来
     自研 Cubism 模型形变回归的升级形态，当前不引它的引擎和报告器。

3. 🔴 **字段语义 ↔ 消费点映射表 + draft/complete 两档 schema + 跨字段几何不变量**。
   - `docs/rig-mapping.md:1-37` 逐字段给出「rig 字段 → 哪个源码消费点」，并注明「只定义无消费 = 元数据」；
     直接对应我们用户立规里的「字段语义先查消费点」，但人家把它写成了仓库内常查表。
   - `packages/runtime/src/rig/validate.ts:57-188`：draft 允许缺 `eyes[*].x0/x1/top/bot`（层构建器算），
     complete 必须全；除类型/区间外还校验跨字段不变量（`band` 起点<终点、`top<=bot`、
     `split` y 严格递增、关节 y 顺序、cloth 名唯一且 `parent` 必须指向更早条目），
     并用 `clothGrid()` 试算捕获退化网格。
   - → 借到我们 `custom-model-plan.md` / `custom-live2d-pipeline` 的 manifest 字段表与
     `check-export.js` 的跨文件断言（已覆盖 moc3 头 / HitAreas / exp3 路径；几何不变量按后续自研模型增量补）。

4. **运行时兼容性纪律**：`AGENTS.md:24-34` —— 新 avatar 特征一律做成**可选数据**（新精灵名/可选 rig 字段），
   无该数据的旧 avatar 渲染必须**与从前逐字节一致**（数值形变回归 0 px，物理浮点容差）；
   旧 runtime 忽略不认识的字段与精灵名，所以**只新增、不改既有字段语义与格式**；
   公开 API 只加可选参数或新方法，breaking（`major`）先问人；changeset 只针对 `packages/` 变更。
   → 与我们「新增能力一律配置开关 + 默认关」「规矩 9 单一真相」同构，但把**向后兼容**
   写成了可执行判据，值得进手册。

### 32.2 记档印证（已有 / 不追）
- `skills/create-avatar/SKILL.md`：开工**一次性问清**（是否允许把图送图像生成、模型能力声明），
  每步把「已完成 / 下一步 / 仍有问题」写进 `projects/<name>/HANDOVER.md` 供断点续做，
  `npm run doctor` 逐工具报「缺什么、影响什么、怎么装」；`AGENTS.md:9-10` 要求翻译同改、
  视觉检查后再报成功。
- `tools/doctor.mjs`：区分「编辑器能跑」与「建 avatar 才需要」两档，并把 free-threaded Python
  导致 OpenCV 无轮子的具体失败形态写进诊断文案。
- `docs/format.md:257-309`：`avatar.json` 的 `license` 字段明确「runtime 的 MIT 不授予素材权利」；
  ZIP 路径安全（禁绝对路径 / `..` / 反斜杠、条目 ≤200、单条 ≤64MB）；`validateAvatarFiles()`
  纯函数化（字节 map 入、零 IO/网络、不改输入）。
- `native/conformance/sync-motion-data.mjs --check` 与 `native/conformance/compare-pixels.mjs`：
  JS runtime 与 Rust core 共享关键帧/表情数据以字节比对防漂移，像素级一致性回归。
- 面捕/OBS：`src/live/` 摄像头与麦克风留在本机，只把数值运动送到流视图；与我们隐私口径一致，不追直播栈。

### 32.3 不借的边界
- **不引第二套渲染栈**：它的 WebGL 2D mesh 变形 + Rust/wgpu 原生壳与我们的
  Electron + `pixi-live2d-display/cubism4` 是两条路线；`docs/tauri-migration.md` 暂缓状态不变，
  当前发版主线仍是 Live2D。**只把它的 agent 流水线纪律与工程判据拿来加固自制模型链路**
  （也就是我们「除了 Live2D / 3D 之外的方向探索」里，最成熟的非 Live2D 2D 样本）。
- 不搬 MediaPipe 面捕、OBS 直播、服装/腿/臂物理求解器、`.mavatar` 格式实现；
  `vendor/mediapipe` 与 `samples/miko-qipao` 的第三方条款另算，不在 MIT 代码授权内。

### 32.4 落地记录（2026-12-22）
1. **视觉坐标自检** → 新增 `custom-live2d-pipeline/scripts/vision-check.js`
   （零依赖 Node 22 实现，形态/判据按 MIT 代码级借鉴并署名 `Copyright (c) 2026 Yuki Shindo`）：
   `make` 生成 1000×1000 的 12 标记标定图 + 隐藏 `.key.json`，`score` 判
   `median <= 4 px && max <= 10 px`，`--self-test` 10 项全过（含整体偏 6px / 单点偏 20px /
   缺键 / 非有限值 / 重复 make 五条负对照）。
2. **流程门禁** → `custom-live2d-pipeline/SKILL.md`（`.codebuddy/skills/` 与 `.workbuddy/skills/`
   两处镜像同步）：开工前第 5 步插入视觉自检、拆层强制放大网格 + manifest 叠加复核、
   导出后固定姿态 review（最多三轮、不许没看图就报成功）、红线补坐标与字段消费点两条。
3. **手册纪律** → `AGENT_HANDBOOK.md` 新增第 11 条（视觉坐标/渲染复核 + 可选数据向后兼容）
   与对应命令/失败解读条目。

**未越界**：渲染栈、Live2D 模型档案、托盘开关、发版产物一行未动；未引入 `mesh-avatar-studio`
的任何素材、二进制或运行时依赖。
