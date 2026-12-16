# 12 · 离线优先与 PWA

> 本文档定义 Web 客户端的离线能力：本地真源、计时规则、同步协议、交卷队列、PWA 外壳。
> 决策依据见 [09 章](./09-技术决策记录.md) ADR-022（离线优先的本地真源与服务器修正时间线）、ADR-023（PWA 外壳与缓存策略）。
> 本文档偿还 [10 章](./10-MVP-方案.md) 第 13 节技术债 D4（无断网续考），并取代第 2.2 节"断电级持久化"的降级条款。

---

## 1. 目标与边界

### 1.1 目标

| # | 目标 | 判定方式 |
|---|---|---|
| O1 | 学生在有网时进入考试一次，此后整场考试在断网状态下可以完整进行：作答、模块切换、计时、交卷 | 断网后逐题作答、等模块超时自动进入下一个模块 |
| O2 | 页面刷新、浏览器崩溃、设备重启后重新打开，回到原模块、原题、原答案、原剩余时间 | 刷新后剩余时间误差小于 5 秒 |
| O3 | 断网期间交卷，答卷留在本机；联网后 60 秒内自动上传并完成判分 | 恢复网络后无需刷新页面即可看到"已上传" |
| O4 | 应用可安装为 PWA，离线可以打开外壳并直接回到未完成的答卷 | 断网启动应用，落到 `/student/attempts/:id` |

### 1.2 不做

| 不做 | 原因 |
|---|---|
| 离线登录 | token 过期后必须联网重新登录；离线状态下只接受已持久化的登录态 |
| 离线首次进入某套题 | `join` 与答卷快照拉取需要联网一次 |
| 离线查看报告 | 报告依赖服务端判分与套题级三个可见性开关 |
| 老师端离线 | 后台管理始终在线使用 |
| 断网时伪造数据的防护 | 客户端是计时与作答的真源，防护边界见第 8 节 |

---

## 2. 真源划分

| 数据 | 真源 | 同步方向 |
|---|---|---|
| 题目内容与结构 | 服务端答卷快照，进入考试时拉取一次 | 服务端 → 本地缓存，单向 |
| 答案与标记 | 本地 | 本地 → 服务端 |
| 模块计时与状态 | 本地 | 本地 → 服务端 |
| 事件流 | 本地队列 | 本地 → 服务端，按 `seq` 幂等 |
| 判分与报告 | 服务端 | 只读快照，不接受客户端上报的对错 |

答案与解析始终不下发（ADR-007）。本地缓存的是 `GET /attempts/:id/questions` 的响应，该响应已剔除 `correct` 与 `explanationHtml`。

---

## 3. 本地存储

数据库 `satmock-offline`，版本 1，对象仓库 `attempts`，主键 `attemptId`。

```jsonc
{
  "attemptId": "att_xxx",
  "schemaVersion": 1,
  "examTitle": "MVP 演示卷",
  "pauseOnExit": true,               // 套题的暂停策略，离线时由客户端自行执行
  "startedAtMs": 1764547000000,      // 考试开始时刻，事件耗时以此为基准

  // 离线渲染所需，来自 GET /attempts/:id/questions 的响应
  "sections": [ /* SnapshotSection[] */ ],
  "questions": { "q_1": { /* QuestionForStudent，不含答案 */ } },

  // 本地作答态
  "answers": { "q_1": { "choiceKey": "B", "flagged": false, "changeCount": 2 } },
  "moduleStates": [
    {
      "moduleId": "m_1",
      "status": "ACTIVE",            // PENDING | ACTIVE | SUBMITTED
      "startedAtMs": 1764547200000,
      "deadlineEpochMs": 1764549000000,
      "submittedAtMs": null,
      "pausedTotalMs": 0
    }
  ],
  "currentModuleId": "m_1",
  "questionIndex": 3,

  // 时钟与事件
  "clockOffsetMs": 120,              // 最近一次同步：serverNowMs − Date.now()
  "lastSeq": 42,
  "pendingEvents": [ /* ResponseEventInput[]，未确认送达的事件 */ ],

  // 暂停与交卷
  "pausedAtMs": null,                // 非空表示当前处于暂停中
  "pausedRemainingMs": null,         // 暂停那一刻冻结的剩余时间，暂停期间倒计时不再走
  "submittedAtMs": null,             // 非空表示本地已交卷
  "uploadedAtMs": null,              // 非空表示服务端已接收，可删除本地记录

  "updatedAtMs": 1764547260000
}
```

写入时机：

| 时机 | 写入内容 |
|---|---|
| 答案变更、标记变更 | 整条记录覆盖写 |
| 模块开始、模块结束 | 整条记录覆盖写 |
| 页面隐藏、页面显示 | `pausedAtMs` 与 `pausedTotalMs`，同时把暂停时间戳同步写一份到 `localStorage` |
| 事件入队、事件确认 | `pendingEvents` 与 `lastSeq` |
| 交卷 | `submittedAtMs` |

单条记录含题目内容，规模约 20–200KB。答案变更属于低频操作（人手点击），整条覆盖写的代价可以接受。

`localStorage` 只保留登录态（`satmock.auth`）、最近一次答卷标识与**暂停标记**（`satmock.pause.<attemptId>`），不承载作答数据。暂停标记是同步写入的，用来兜住「关闭页面时 IndexedDB 异步写来不及落盘」的情况。

---

## 4. 计时规则

### 4.1 模块截止时间

```
deadlineEpochMs = startedAtMs + durationSec * 1000 + pausedTotalMs
remainingMs     = max(0, deadlineEpochMs − (Date.now() + clockOffsetMs))
```

`clockOffsetMs` 来自最近一次与服务端的交互（`getAttemptQuestions`、`progress` 的 `serverNowMs`），持久化保存。离线期间沿用最后一次的值。

### 4.2 暂停

套题级开关 `pauseOnExit = true`（默认）时：

| 事件 | 本地行为 |
|---|---|
| 页面隐藏（`pagehide`、`visibilitychange` 到 hidden） | `pausedAtMs = now`，`pausedRemainingMs = 当前剩余时间`；同步写 `localStorage` 暂停标记；在线时向服务端发 `POST /attempts/:id/pause` |
| 页面重新可见 | `pausedTotalMs += now − pausedAtMs`，`deadlineEpochMs` 顺延同等时长，`pausedAtMs = null`，清除暂停标记，并上报 progress |
| 重新打开页面 | 先用暂停标记/本地记录把截止时间顺延，**再**上报 progress（顺序反了会把暂停时长抹掉） |
| 交卷 | 不累加暂停 |

暂停期间有三条硬规则：

1. 倒计时冻结在 `pausedRemainingMs`，不会继续走；
2. 超时结算跳过暂停中的模块，不会在后台自动交卷；
3. 重新进入时必须先恢复暂停时长再同步，否则服务端按旧的剩余时间把截止时间压回现在，暂停等于没发生。

`pauseOnExit = false` 时只记录页面隐藏时长用于诊断，不累加 `pausedTotalMs`，倒计时按真实流逝时间扣减；页面顶部会固定显示「严格计时：关闭或离开本页面后计时不会停止」。

### 4.2.1 关闭页面的确认弹窗

模块计时中关闭或刷新页面，浏览器会弹出原生确认（`beforeunload`）：

- 学生点「取消」，页面不关闭，计时不受影响；
- 学生确认离开，`pagehide` 紧接着触发，按上面的规则落暂停；
- 严格计时模式下弹窗只是拦一下误关，时间照常消耗。

浏览器不允许自定义这段文案，也无法在关闭前执行异步请求，所以弹窗只承担「拦一下」的作用，暂停的可靠性由本地暂停标记 + 重进时的顺延保证，不依赖关闭瞬间的网络请求。

### 4.3 超时

模块剩余时间到达 0：本地把该模块置为 `SUBMITTED`，记录 `submittedAtMs`，自动进入下一个 `PENDING` 模块并按该模块时长计算新的截止时间。全部模块结束后进入交卷界面。

暂停中的模块不参与超时结算，`pausedAtMs` 非空时直接跳过。

离线状态下这套流程不依赖任何网络请求。服务器在下次收到同步时按上报的模块状态修正。

### 4.4 时钟篡改

学生修改系统时间只会改变自己的剩余时间，影响范围限于本人成绩。系统不做时钟异常检测，此取舍记录在 ADR-022。

---

## 5. 同步协议

### 5.1 进度同步

```
PUT /attempts/:id/progress
{
  "moduleId": "m_2",
  "answers": [ { "questionId": "q_1", "choiceKey": "B", "flagged": false, "changeCount": 2 } ],
  "remainingMs": 812000,
  "pausedMs": 45000,
  "moduleStates": [
    { "moduleId": "m_1", "status": "SUBMITTED", "startedAtMs": 1764547000000, "submittedAtMs": 1764547900000 },
    { "moduleId": "m_2", "status": "ACTIVE",    "startedAtMs": 1764547900000, "submittedAtMs": null }
  ]
}
```

`remainingMs`、`pausedMs`、`moduleStates` 均为可选字段，老版本客户端不传时服务端维持原有行为。

服务端处理顺序：

1. 校验答卷归属与题目属于快照。
2. 写入答案，`changeCount` 取客户端与库中的较大值。
3. 按 `moduleStates` 写入模块状态（按快照顺序逐条应用）：
   - 服务器为 `PENDING` 且客户端上报 `ACTIVE` 或 `SUBMITTED` 的模块 → 激活，`startedAt` 取上报时间；`deadlineEpoch = startedAt + durationSec * 1000 + pausedTotalMs`。
   - 客户端上报 `SUBMITTED` 而服务器为 `PENDING` 或 `ACTIVE` → 置 `SUBMITTED`，写入 `submittedAt`。
   - 服务器已为 `SUBMITTED` 的模块不再改回。
   - 激活某个模块时，它的前序模块必须在本次上报后已全部 `SUBMITTED`，否则返回 409 `MODULE_ORDER_VIOLATION`。
4. 对当前 `moduleId`：若该模块为 `ACTIVE` 且未处于暂停，`deadlineEpoch = now + remainingMs`；`pausedTotalMs = max(库中值, pausedMs)`。
5. 结算其它已超时且本次未上报的模块。
6. 返回 `serverNowMs` 与全部 `moduleStates`。

上报时间戳只用于还原离线时间线：超过当前时间 60 秒的值被忽略，改用服务器当前时间。

客户端在收到响应后覆盖本地 `moduleStates`，并把 `serverNowMs` 写回 `clockOffsetMs`。服务器把某个模块判定为 `SUBMITTED` 而客户端仍为 `ACTIVE` 时，客户端接受服务器结论并跳到下一个模块。

### 5.2 事件同步

离线期间事件进入 `pendingEvents`。恢复网络后按批（每批最多 200 条）上传：

```
POST /attempts/:id/events
{ "events": [ { "seq": 43, "type": "answer_change", ... } ] }
```

服务端用 `(attemptId, seq)` 唯一键去重。客户端收到 `accepted` 后从 `pendingEvents` 删除对应批次，`lastSeq` 只在事件写入本地队列时递增，保证重传不重复。

### 5.3 交卷

```
POST /attempts/:id/submit
{
  "attemptId": "att_xxx",
  "answers": [ ... ],
  "moduleStates": [
    { "moduleId": "m_1", "status": "SUBMITTED", "startedAtMs": 1764547000000, "submittedAtMs": 1764547900000 }
  ],
  "clientSubmittedAtMs": 1764549100000
}
```

服务端在事务内采纳 `moduleStates`（写入 `startedAt`、`submittedAt`、`status`），把其余未结束模块置 `SUBMITTED`，然后判分。

客户端交卷流程：

1. 本地写入 `submittedAtMs`，界面进入"已交卷"。
2. 立即尝试上传；失败则保留记录，进入重试。
3. 重试间隔 2s、5s、15s、30s、60s，此后每 60s 一次；`online` 事件触发立即重试；重新打开应用时自动重试。
4. 上传成功：标记 `uploadedAtMs`，删除本地作答记录（保留 `submitQueued` 之外的最小信息用于展示），跳转报告页。
5. 上传成功但响应丢失：重放同一请求，服务端按已提交状态返回既有结果，客户端视为成功。

### 5.4 重试与背压

| 请求 | 离线时 | 联网后 |
|---|---|---|
| `progress` | 跳过，仅写本地 | 500ms 后合并一次最新状态上传 |
| `events` | 入队，不重试 | 每 2s 一批，直到清空 |
| `submit` | 入队 | 按 5.3 的间隔重试 |
| `getAttemptQuestions` | 跳过，用本地缓存 | 页面加载时同步一次 |

同步任务串行执行，不并发，避免同一答卷的多次写入互相覆盖。

---

## 6. PWA 外壳

### 6.1 manifest

`apps/web/public/manifest.webmanifest`：

```jsonc
{
  "name": "知悟翥 模考系统",
  "short_name": "知悟翥 模考",
  "description": "诊断性练习用的知悟翥 模考系统，支持离线作答",
  "start_url": "/student",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#1f2937",
  "icons": [
    { "src": "/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any maskable" }
  ]
}
```

`index.html` 标题同步为「知悟翥 模考系统」，`icon.svg` 为黑底白色宋体「翥」字图标。

### 6.2 Service Worker

`apps/web/public/sw.js`，缓存名 `satmock-shell-v1`。

| 请求 | 策略 | 理由 |
|---|---|---|
| `GET /api/*` | 直接走网络，失败返回 503 JSON | 接口数据由应用层写入 IndexedDB，交给缓存会产生陈旧数据 |
| `GET /api/static/question-images/*` | 缓存优先，后台更新 | 题目图片按内容哈希命名，内容不会变化；缓存后离线答卷仍能显示题图 |
| 导航请求（`mode: navigate`） | 网络优先，失败回退缓存 `/index.html` | 离线打开任意路由都能加载外壳 |
| `/assets/*`、`/icon.svg`、`/manifest.webmanifest` | 缓存优先，后台更新 | 构建产物的文件名带哈希，缓存安全 |
| 其它同源 GET | 网络优先，失败回退缓存 | 兜底 |

安装阶段预缓存 `/`、`/index.html`、`/manifest.webmanifest`、`/icon.svg`。激活阶段删除旧版本缓存。

注册时机：`main.tsx` 中仅在生产构建注册（`import.meta.env.PROD`），开发服务器不注册，避免 Vite 模块请求被缓存。

### 6.3 离线启动路径

```
断网 → 打开已安装应用 → SW 返回 index.html
     → React Router 落到 /student/attempts/:id
     → AttemptPage 读取 IndexedDB
     → 命中记录：直接渲染原模块、原题、原答案、原剩余时间
     → 未命中记录：显示"本地没有这场考试的缓存，请联网后重新进入"
```

### 6.4 静态托管的路径要求

Service Worker 的 scope 受脚本路径限制。`sw.js` 必须从站点根路径提供（`/sw.js`），API 托管前端静态文件时不能把它放到子路径下。

---

## 7. 验收

### 7.1 脚本

`pnpm accept:offline` 覆盖服务端协议：

| # | 检查 | 预期 |
|---|---|---|
| 1 | 只传 `moduleId` 与 `answers` 的旧载荷 | 200，行为与改造前一致 |
| 2 | `progress` 携带 `moduleStates` 激活第二个模块 | 该模块变 `ACTIVE`，第一个模块保持 `SUBMITTED` |
| 3 | `progress` 携带 `remainingMs` | 返回的 `deadlineEpochMs` 与上报剩余时间相差小于 5 秒 |
| 4 | `progress` 携带 `pausedMs` | 返回的模块状态包含累计暂停，`deadlineEpochMs` 相应顺延 |
| 5 | 已 `SUBMITTED` 的模块被上报为 `ACTIVE` | 服务器保持 `SUBMITTED` |
| 6 | `progress` 携带 `pausedMs` | `AttemptModuleState.pausedTotalMs` 记录累计值 |
| 7 | 上报当前模块之后尚未开始的模块为 `ACTIVE` | 409 `MODULE_ORDER_VIOLATION` |
| 8 | 上报不属于本套答卷的模块 | 400 `VALIDATION_FAILED` |
| 9 | `submit` 携带离线期间完成的 `moduleStates` | 库中 `startedAt`、`submittedAt` 与上报一致 |
| 10 | 同一 `submit` 重放两次 | 分数不变，库中仍只有一条答卷 |
| 11 | 断网期间产生的事件在恢复后补传 | `ResponseEvent` 无重复 `seq`，条数与上报一致 |

### 7.2 浏览器自动检查

`pnpm check:offline` 用无头 Chrome 与 CDP 跑完整链路，不依赖 Playwright：

```
生产构建 → vite preview（5175，代理 /api）→ 无头 Chrome
  1. manifest 与 sw.js 可访问
  2. 页面内登录、进入答卷、选择答案
  3. 断网 → 刷新 → 答案与倒计时恢复
  4. 断网等待模块超时 → 自动进入下一个模块
  5. 断网交卷 → 提示答卷保存在本机，服务端仍为 IN_PROGRESS
  6. 恢复网络 → 自动上传 → 服务端 SUBMITTED，分数与预期一致
  7. 断网打开 /student → 应用外壳可加载
  8. Service Worker 作用域为根路径
```

### 7.3 浏览器人工检查

| # | 操作 | 预期 |
|---|---|---|
| 1 | 进入考试后断开网络，继续作答 | 顶部显示"离线中"，答案与倒计时正常 |
| 2 | 离线状态下刷新页面 | 回到原模块原题，答案与剩余时间不丢 |
| 3 | 离线状态等待模块超时 | 自动进入下一个模块，答案锁定 |
| 4 | 离线状态交卷 | 显示"答卷已保存在本机，等待上传" |
| 5 | 恢复网络 | 60 秒内自动上传成功，老师端可见该答卷 |
| 6 | 断网后重新打开已安装的 PWA | 落到未完成的答卷 |
| 7 | 关闭"退出登录或关闭界面时暂停计时"后离线离开 | 倒计时按真实时间扣减 |

---

## 8. 取舍记录

| # | 取舍 | 理由 | 代价 |
|---|---|---|---|
| K1 | 客户端是计时与作答的真源，服务器按上报修正时间线 | 离线状态下没有别的选择；服务器保留最终判定与惰性结算 | 学生可以上报更大的剩余时间来延长考试。练习系统接受，报告不承载正式用途 |
| K2 | 事件离线排队但不做本地 JSONL | IndexedDB 已提供事务级持久化，再叠一层文件系统存储对浏览器没有意义 | 浏览器清理存储时事件全丢（与答案同命运） |
| K3 | 题目内容整条缓存 | 单条记录覆盖写实现简单，避免多表 join | 记录体积随题量增长，98 题的答卷约 200KB |
| K4 | 交卷重试在页面内完成 | Background Sync 在 Safari 不可用，且调试成本高 | 页面完全关闭且长时间不打开时，上传会被推迟到下次打开 |
| K5 | 离线期间登录态沿用持久化 token | 没有离线鉴权体系，且考试时长内 token 通常有效 | token 过期且断网时无法重新登录，学生需要等待网络恢复 |

---

## 9. 数据保留

| 数据 | 保留策略 |
|---|---|
| 本地答卷记录（未交卷） | 保留到交卷上传成功 |
| 本地答卷记录（已交卷未上传） | 保留到上传成功，最长 30 天 |
| 本地答卷记录（已上传） | 上传成功后删除，仅保留 `attemptId` 供跳转报告 |
| 本地事件队列 | 随记录一起删除 |
