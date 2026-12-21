# 10 · MVP 方案 v2（可执行版）

> **本文档是 AI 开发时的执行依据。** 与 [01–09 章](./README.md)冲突时，**以本文档为准**。
> 01–09 描述的是"终局形态"，本文档描述"现在先做什么"。二者差异见第 2.3 节。

文档版本：**v3.1** · 2026-12-16

工期：**10.5 人日**（AI 实现），日历约 **2 周**（含你的验收与返工）

> **实现状态（2026-12-16）**：M0 至 M4 的验收脚本全部通过；M5 完成服务化、隧道、备份与离线检查。统一登录页 `/login` 使用动态沙丘壁纸与液态玻璃面板，学生主页复用同一套玻璃样式与折射滤镜，并提供右下角圆形壁纸开关；全站品牌统一为「知悟翥 模考系统」（黑底白字宋体「翥」字图标）。当前题库 57 题、全 R&W、无题图，H3（老师从零建题耗时）尚未实测。逐阶段状态见 [08 章第 0 节](./08-路线图与验收.md)。

---

## 0. v1 → v2 变更摘要

你在评审 v1 时判定"整体设计过于复杂，只是个给学生用的练习系统"。据此做了如下裁剪：

| 项 | v1 | v2 | 净变化 |
|---|---|---|---|
| 客户端形态 | Electron 桌面端 | **Web（浏览器）**，验收后再包 Electron | −3.5 人日 |
| 题包 | 加密 zip + manifest + contentKey + KEK | **删除该概念**，普通接口直接返回题目 | −2.0 人日 |
| 题目版本 | `QuestionVersion` 不可变版本表 | **删除**，改为「答卷快照」 | −0.5 人日 |
| 防作弊 | 全屏 kiosk / 切屏检测 / 禁右键 / 时钟异常 | **全部删除** | −1.0 人日 |
| 分节计时 | 保留 | **保留**（按你的选择） | 0 |
| 事件流 | 三层存储 + JSONL + seq 幂等 + outbox | **保留但轻量化**（内存攒批 + 一条唯一键） | −2.0 人日 |
| 部署 | NSSM 服务 + 备份 + 定时任务 | **单进程 `pnpm start`**，无定时任务（惰性结算） | −1.0 人日 |
| 应用数量 | 4 个 app | **2 个**（api + web） | −1.5 人日 |
| **合计** | 14.0 人日 | **10.5 人日** | **−3.5** |

> 注：v2 比"全砍"版本（8 人日）多 2.5 人日，全部花在你选择保留的**分节计时**与**事件流**上。

---

## 1. MVP 要验证什么

**这个版本的准确名字是「限时练习系统」，不是"模考系统"。**

| # | 假设 | 状态 |
|---|---|---|
| **H1** 加密题包 → 开考解密 → 客户端无答案 | **放弃验证**（加密已删）。但"客户端无答案"这半条仍然成立，见 3.4 |
| **H2** 断网 / 崩溃后答卷与时间无损恢复 | **转为离线优先**：断网可完整作答、切模块、交卷，刷新或崩溃后恢复到原模块原题原答案（见 [12 章](./12-离线优先与PWA.md)） |
| **H3** 老师能从零建 9 道题、组卷、发码，全程不碰命令行，耗时 < 40 分钟 | **主验证目标** |
| **H4** 学生在家打开链接就能考，不需要安装任何东西 | **新增**，这是 Web 化带来的核心体验假设 |

**如果 H3 不成立**（老师录题太慢），后面所有投入都要重新评估——这是本项目最大的产品风险。

---

## 2. 范围

### 2.1 做什么

```
老师：登录 → 建题（纯文本 4 选项）→ 组卷（2 section / 3 module / 分节计时）
      → 组完发短码 → 导入 2 个学生
                              ↓
学生：浏览器打开链接 → 登录 → 输短码 → 下载题目 → 逐 module 作答（每 module 独立倒计时）
      → module 提交后锁定 → 全部完成交卷
                              ↓
系统：服务器判分（按答卷快照）→ 老师看答卷详情 → 发布报告 → 学生看正确率 + 技能维度 + 错题
```

### 2.2 不做什么

| 砍掉 | 原因 |
|---|---|
| Electron 桌面端 | 验收后单独做（M6），界面代码零改动 |
| 题包 / 加密 / contentKey / KEK | 题目里没有答案，加密只防"提前看到题目"，而练习系统不怕这个 |
| 题目版本表 | 用「答卷快照」达到同样效果，更简单 |
| 全屏 / 切屏检测 / 禁右键 / 禁复制 | 练习系统不做监考 |
| 时钟异常检测 / 设备指纹 | 改系统时间最多多几分钟，可接受 |
| 断电级持久化（fsync / JSONL / 原子写） | 由浏览器 IndexedDB 承担本地持久化，见 [12 章](./12-离线优先与PWA.md) |
| 定时任务 / 服务化 / 自动备份 | 单进程运行，惰性结算超时 |
| 题目配图 / Asset | Phase 2 |
| xlsx 批量导入 | **MVP 验收通过后第 1 件事** |
| 暂停 / 加时 | Phase 2 |
| 区分度 / 跳过率 / 题目质量建议 | 样本量不足，算了也是噪声 |
| 用户管理界面 / 审计界面 / 导出 XLSX | Phase 2 |
| 审计日志表 | MVP 不建 |
| SPR 填空 / 自适应 / 刷题模式 | 二期 |

### 2.3 与 01–09 章的差异（重要）

01–09 章不是错的，只是描述终局。以下几点在 v2 中**已被推翻**，阅读 01–09 时请以本节为准：

| 01–09 章的说法 | v2 实际做法 |
|---|---|
| 客户端是 Electron（ADR-001） | Web 优先，Electron 推迟到 M6 |
| 题包加密 + contentKey + KEK（03 章全部） | **不适用**，题目直接由接口返回 |
| 题目不可变版本 `QuestionVersion`（02 章） | **改用答卷快照** `Attempt.snapshotJson` |
| 分 module 独立倒计时 + 暂停/加时 | 分节计时保留，**暂停/加时删掉** |
| 三层本地存储 + JSONL 事件流 | **改为 IndexedDB 单层本地真源 + 事件队列 + 交卷队列**（12 章、ADR-022） |
| 定时任务（考试时间窗口、超时结算） | **删掉**，改为惰性结算；考试不设时间窗口 |
| 4 个 app | **2 个**（api + web） |

**仍然有效且不可违反**的：答案不下发（ADR-007）、提交幂等、报告三个可见性开关放套题级（ADR-008）、服务端判分。

---

## 3. 数据模型（简化后）

共 **17 张表**（02 章为 20 张）。`ImportBatch` 记录每次题库导入的批次统计。

### 3.1 表清单

```prisma
// ---------- 身份 ----------
model User {
  id                 String   @id @default(cuid())
  role               Role                       // STUDENT | TEACHER | ADMIN
  username           String   @unique           // 存小写
  passwordHash       String                     // Node crypto.scrypt
  displayName        String
  status             UserStatus @default(ACTIVE)
  mustChangePassword Boolean  @default(false)   // MVP 简化：seed 账号不强制改密
  createdAt          DateTime @default(now())
}

// ---------- 题库（无版本表） ----------
model Question {
  id              String         @id @default(cuid())
  externalId      String?        @unique           // {考号}:{inclz2}:{题目 id}，用于幂等导入（见第 11 章）
  type            QuestionType   @default(SINGLE_CHOICE)
  status          QuestionStatus @default(DRAFT)   // DRAFT | ACTIVE | FLAGGED | RETIRED
  passageHtml     String?                          // ★ 阅读材料，Math 题可为空
  passagePlain    String?
  stemHtml        String                           // ★ 题目指令（如 "Which choice completes the text…"）
  stemPlain       String
  choices         Json                             // [{ key:"A", html:"..." }]
  answerKey       Json                             // { type:"single_choice", correct:"C" }
  explanationHtml String?
  skillDomain     String                           // ★ 8 个官方 domain 之一，必填
  skillSub        String?                          // ★ 二级知识点，可选
  difficulty      Int?
  sourceNote      String?
  importBatchId   String?
  sourceModuleId    String?                        // 所属真题 module，手工录入的题为空
  sourceOrder       Int?                           // 在真题 module 中的原始题号（ztsort）
  refCorrectRate    Int?                           // 原题库的正确率(%)，只作参照
  refSampleSize     Int?                           // 原题库的作答样本量
  refDiscrimination Float?                         // 原题库的区分度
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}

// ---------- 真题卷（导入的原始考号） ----------
model SourceExam {
  id         String   @id @default(cuid())
  externalId String   @unique                      // 考号 id，如 4075
  title      String                                // 如 Digital SAT Prep Test 1
  series     String?                               // 来源系列，如 Digital SAT Prep Test
  category   String?
}

model SourceModule {
  id            String @id @default(cuid())
  sourceExamId  String
  externalKey   String                             // 旧题库的 module id（inclz2），如 13
  subject       String                             // 读写 / 数学
  title         String                             // 如 Module 3 (Harder)
  orderIndex    Int
  questionCount Int
  refCorrectRate    Int?                           // 整组正确率(%)
  refMedianScore    Int?                           // 整组中位分
  refDiscrimination Float?                         // 整组区分度
  refLevel          Int?                           // 整组难度等级 1-5
  @@unique([sourceExamId, externalKey])
}

// 题目图片按内容哈希命名落盘，同一张图被多题引用时只存一份
model QuestionImage {
  questionId String
  file       String                                // 存储文件名 <md5>.<ext>
  md5        String
  ext        String
  byteSize   Int
  field      String                                // 出现位置：content / readingMaterial / option / contentPic / titlePic
  sourceUrl  String?
  @@id([questionId, file])
  @@index([md5])
}

// ---------- 导入批次 ----------
model ImportBatch {
  id            String   @id @default(cuid())
  sourceFile    String
  sourceLabel   String?
  totalCount    Int
  importedCount Int
  skippedCount  Int
  errorCount    Int
  createdAt     DateTime @default(now())
}

// ---------- 套题（可直接编辑，无版本表） ----------
model Exam {
  id                String   @id @default(cuid())
  title             String
  status            ExamStatus @default(DRAFT)      // DRAFT | READY
  code              String?  @unique                // 6 位 Crockford Base32，置 READY 时生成
  showResult        Boolean  @default(false)
  showCorrectAnswer Boolean  @default(false)
  showExplanation   Boolean  @default(false)
  publishedAt       DateTime?
  createdById       String
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
}

model ExamSection {
  id         String @id @default(cuid())
  examId     String
  title      String
  orderIndex Int
  @@unique([examId, orderIndex])
}

model ExamModule {
  id          String  @id @default(cuid())
  sectionId   String
  title       String
  orderIndex  Int
  durationSec Int
  allowReview Boolean @default(true)
  @@unique([sectionId, orderIndex])
}

model ExamModuleQuestion {
  id         String @id @default(cuid())
  moduleId   String
  questionId String
  orderIndex Int
  @@unique([moduleId, orderIndex])
}

// ---------- 应考名单（挂在套题上，长期有效） ----------
model ExamRoster {
  examId    String
  studentId String
  @@id([examId, studentId])
}

// ---------- 答卷 ----------
model Attempt {
  id            String        @id @default(cuid())
  examId        String
  studentId     String
  status        AttemptStatus @default(IN_PROGRESS)  // IN_PROGRESS | SUBMITTED | VOID
  startedAt     DateTime      @default(now())
  submittedAt   DateTime?
  rawScore      Int?
  maxScore      Int?
  perSection    Json?
  snapshot      Json                                // ★ 答卷快照，见 3.2
  @@unique([examId, studentId])
}

model AttemptModuleState {
  attemptId     String
  moduleId      String
  status        String   @default("PENDING")         // PENDING | ACTIVE | SUBMITTED | LOCKED
  startedAt     DateTime?
  deadlineEpoch BigInt?                              // 服务器时间戳（ms）
  submittedAt   DateTime?
  @@id([attemptId, moduleId])
}

model AttemptAnswer {
  attemptId  String
  questionId String
  choiceKey  String?
  flagged    Boolean @default(false)
  changeCount Int    @default(0)
  @@id([attemptId, questionId])
}

model ResponseEvent {
  id          BigInt   @id @default(autoincrement())
  attemptId   String
  seq         Int
  type        String                                  // 见 3.3
  moduleId    String?
  questionId  String?
  payload     Json?
  clientElapsedMs Int?
  serverRecvAt DateTime @default(now())
  @@unique([attemptId, seq])
}

// ---------- 派生 ----------
model QuestionStat {
  questionId      String   @id
  exposureCount   Int      @default(0)
  correctCount    Int      @default(0)
  choiceACount    Int      @default(0)
  choiceBCount    Int      @default(0)
  choiceCCount    Int      @default(0)
  choiceDCount    Int      @default(0)
  timeSampleCount Int      @default(0)
  medianTimeMs    Int?
  computedAt      DateTime @default(now())
}

model QuestionTimeBucket {
  questionId String
  bucketMs   Int
  count      Int    @default(0)
  @@id([questionId, bucketMs])
}

model SystemSetting {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt
}
```

### 3.2 答卷快照（替代题目版本的核心机制）

**在 `join`（学生进入考试）时**，服务器把当时看到的全部题目内容复制进 `Attempt.snapshot`：

```jsonc
{
  "sections": [
    { "id": "sec1", "title": "Reading & Writing", "order": 1,
      "modules": [ { "id": "m1", "title": "Module 1", "order": 1,
                     "durationSec": 300, "allowReview": true,
                     "questions": ["q1","q2","q3"] } ] }
  ],
  "questions": {
    "q1": { "type":"SINGLE_CHOICE",
            "stemHtml":"<p>...</p>",
            "choices":[{"key":"A","html":"..."}],
            "correct":"C",                       // ← 只在服务端快照里，绝不下发
            "explanationHtml":"...",             // ← 同上
            "passageHtml":"<p>...</p>",          // 阅读材料，Math 题可为空
            "skillDomain":"INFORMATION_AND_IDEAS",
            "skillSub":"Command of Evidence" }
  }
}
```

**四条规则：**

1. `GET /attempts/:id/questions` 返回时**剔除** `correct` 与 `explanationHtml`
2. **判分只读快照**，不读 `Question` 表
3. **报告只读快照**，不读 `Question` 表
4. 事件流与统计按 `questionId` 关联，**不受题目后续编辑影响**（耗时类指标与内容无关）

> 这条设计使得"老师随时改题"与"历史成绩永远不变"可以同时成立，且不需要版本表。

### 3.3 事件类型（轻量版）

| type | payload | 用途 |
|---|---|---|
| `module_start` | `{}` | 计时起点 |
| `question_view` | `{}` | 停留时长计算 |
| `answer_change` | `{from:"B", to:"C"}` | 改动次数、选项迷惑度 |
| `flag_toggle` | `{value:true}` | 复查行为 |
| `module_submit` | `{auto:false}` | 交卷时刻 |
| `attempt_submit` | `{}` | 全场交卷 |
| `attempt_leave` | `{pauseOnExit:true\|false}` | 学生主动离开，记录当时的计时模式 |

**砍掉**：`window_blur` / `window_focus` / `clock_anomaly` / `strike_toggle` / `heartbeat`。

**每题耗时算法**（服务端计算）：
```
耗时(q) = 下一个 question_view 的 clientElapsedMs − 本 question_view 的 clientElapsedMs
最后一题 = module_submit.clientElapsedMs − 最后一次 question_view.clientElapsedMs
单题耗时上限截断为模块时长（防止学生开着页面去吃饭）
```

### 3.4 关于"客户端无答案"

虽然不做加密，但**答案依然不下发**：

- `GET /attempts/:id/questions` 的响应 schema 用 zod `strict()`，**出现 `correct` 字段直接 500**（自检）
- 学生按 F12 只能看到题干与选项
- 判分 100% 在服务端

这条是"免费的安全"，不增加任何复杂度，但保住了报告的可信度。

---

## 4. 技术栈（Web 版）

| 层 | 选择 | 说明 |
|---|---|---|
| 语言 | TypeScript | 全栈 |
| 后端 | NestJS + Prisma + PostgreSQL 17 | |
| 前端 | React 19 + Vite + Tailwind | |
| 后台 UI | Ant Design（与前端同一 app，`/admin` 路由懒加载） | |
| 状态 | Zustand | |
| 表单/校验 | zod（`packages/contracts` 唯一真源） | |
| 富文本 | **纯 `<textarea>` 输 HTML + 净化预览** | 不引入 Tiptap |
| HTML 净化 | `sanitize-html` | 白名单见 02 章 3.2 |
| 密码 | Node 内置 `crypto.scrypt` | 无 native 依赖 |
| 日志 | pino 写文件 | |
| E2E | Playwright（**只 1 条正常流程**） | |
| 仓库 | pnpm workspaces | 无 Turborepo |

**明确不引入**：Electron、electron-builder、TanStack Query、argon2、sharp、Tiptap、Bull/Redis、Docker。

---

## 5. 目录结构

```
satmock/
├─ 启动开发环境.bat           # 双击入口：启动数据库与 API，按任意键停止
├─ pnpm-workspace.yaml
├─ packages/
│   ├─ contracts/
│   │   ├─ src/question.ts      # QuestionType / choices / answerKey
│   │   ├─ src/exam.ts          # 组卷草稿结构
│   │   ├─ src/attempt.ts       # SubmitPayload / ResponseEvent / AttemptStatus / Snapshot
│   │   ├─ src/api.ts           # 全部请求·响应 zod schema
│   │   └─ src/index.ts
│   └─ db/
│       ├─ prisma/schema.prisma
│       ├─ prisma/migrations/   # 迁移 SQL，提交进仓库
│       ├─ prisma/seed.ts       # 4 账号 + 3 边界题 + 1 套卷（含短码与名单）
│       └─ src/{client,password,seed-helpers,index}.ts
├─ apps/
│   ├─ api/
│   │   └─ src/modules/{auth,question,exam,attempt,scoring,report,stat,system}
│   └─ web/                     # Vite 开发服务器跑在 127.0.0.1:5174，/api 代理到 3000
│       ├─ public/{sw.js,manifest.webmanifest,icon.svg}  # PWA 外壳（见 12 章）
│       ├─ src/lib/apiClient.ts # ★ 唯一的网络出口（见 10 节）
│       ├─ src/lib/offline/     # IndexedDB 本地真源、同步器、交卷队列
│       ├─ src/components/{AdminLayout,RequireAuth,HtmlPreview}.tsx
│       ├─ src/pages/admin/{LoginPage,QuestionListPage,QuestionEditPage,ExamListPage,ExamEditPage}.tsx
│       └─ src/pages/student/   # M3 / M4 添加
├─ tools/                       # ★ 一次性数据工具与浏览器检查，禁止被 apps/* import
│   ├─ inspect-jsonl.mjs        # 题库体检（已实现，见 11 章 8.4）
│   ├─ import-legacy-jsonl.ts   # 第三方 jsonl → 标准 QuestionInput
│   ├─ offline-browser-check.mjs # 无头 Chrome 离线链路检查（见 12 章 7.2）
│   ├─ exam-archive-browser-check.mjs # 套题列表的归档、恢复与删除检查
│   └─ lib/{clean-html,report}.ts
└─ scripts/
    ├─ dev.ps1                 # 一键启动：数据库 + 构建 + API + 就绪探测
    ├─ dev-stop.ps1            # 停止 API、前端与数据库
    ├─ accept-m0.ps1           # M0 验收：数据库内容 + 全部接口检查
    ├─ accept-m1.ps1           # M1 验收：题库增改查 + 组卷校验 + 落库顺序
    ├─ accept-offline.ps1      # 离线协议验收：模块状态同步、暂停累计、交卷采纳（12 章 7 节）
├─ accept-archive.ps1      # 归档与删除验收：无答卷可删、有答卷只能归档、短码停止入场
    ├─ reset-db.ps1            # 迁移 + 种子 + 题库导入，一条命令重建演示环境
    ├─ api-smoke.ps1           # 健康检查与登录鉴权冒烟测试
    ├─ pg-paths.ps1            # 开发库路径；工作区路径含非 ASCII 字符时建立 ASCII 目录联接
    ├─ pg-bootstrap.ps1        # 下载并初始化开发库（127.0.0.1:5433）
    ├─ pg-start.ps1
    └─ pg-stop.ps1
```

---

## 6. API 清单（MVP 全部）

| 方法 | 路径 | 角色 | 说明 |
|---|---|---|---|
| POST | `/api/auth/login` | 公开 | 返回 accessToken（存 localStorage） |
| GET | `/api/auth/me` | 登录 | |
| GET | `/api/questions` | 老师 | 列表 + 筛选 |
| POST | `/api/questions` | 老师 | 建题 |
| PUT | `/api/questions/:id` | 老师 | **直接覆盖**（无版本） |
| PATCH | `/api/questions/:id/status` | 老师 | ACTIVE / FLAGGED / RETIRED |
| GET | `/api/exams?archived=1` | 老师 | 默认只列未归档；`archived=1` 列已归档 |
| GET | `/api/exams/bank` | 老师 | 系统组卷的题库视图：来源标签树 + 试卷/Module 统计 |
| GET | `/api/exams/bank/source` | 老师 | 真题卷列表：来源系列树 + 真题 module 与外部统计 |
| GET | `/api/exams/bank/source/:id` | 老师 | 单份真题卷：真题 module、题目、外部统计与本系统作答统计 |
| GET | `/api/exams/:id/bank` | 老师 | 单套系统组卷的 Module 与逐题作答统计 |
| GET | `/api/exams/:id` | 老师 | 含 section/module/question 结构、短码、名单与交卷进度 |
| POST | `/api/exams` | 老师 | 建卷 |
| PUT | `/api/exams/:id` | 老师 | 整体保存结构（JSON 提交） |
| POST | `/api/exams/:id/ready` | 老师 | 校验 + 置 READY，首次置就绪时生成短码 |
| PATCH | `/api/exams/:id/report-settings` | 老师 | 改三个报告展示开关 |
| POST | `/api/exams/:id/roster` | 老师 | 名单导入（按 username） |
| GET | `/api/exams/:id/attempts` | 老师 | 答卷列表 |
| GET | `/api/attempts/:id` | 老师 | 答卷复盘（逐题对错/耗时/改动轨迹/统计） |
| POST | `/api/exams/:id/publish-report` | 老师 | 发布报告 |
| POST | `/api/exams/:id/archive` | 老师 | 归档：隐藏、短码停止接受新入场，已有答卷与报告仍可读 |
| POST | `/api/exams/:id/restore` | 老师 | 取消归档 |
| DELETE | `/api/exams/:id` | 老师 | 永久删除；已有答卷时返回 409 `EXAM_HAS_ATTEMPTS` |
| GET | `/api/student/exam/:code` | 学生 | 套题预览（含我是否在名单/是否已考） |
| POST | `/api/student/join` | 学生 | 创建 Attempt + 写快照 |
| GET | `/api/attempts/:id/questions` | 学生 | 返回题目（**剔除答案**），含 module 结构与 deadline |
| POST | `/api/attempts/:id/events` | 学生 | 批量事件（幂等） |
| PUT | `/api/attempts/:id/progress` | 学生 | 保存答案 + module 状态（刷新恢复用） |
| POST | `/api/attempts/:id/submit` | 学生 | 交卷（幂等） |
| GET | `/api/attempts/:id/review` | 学生 | 答卷复盘（与老师端同构，受三开关 + 发布状态裁剪） |
| GET | `/api/attempts/mine` | 学生 | 首页「我的套卷」：状态、模块/答题进度、报告可见时才下发分数 |
| GET | `/api/students` | 老师 | 学生账号列表（状态筛选、用户名/姓名搜索、答卷数） |
| POST | `/api/students` | 老师 | 新建学生（用户名创建后不可改） |
| PATCH | `/api/students/:id` | 老师 | 改姓名、启停用、重置密码 |
| GET | `/api/health` | 公开 | |

共 **35 个接口**。

---

## 7. 里程碑与验收

> 每个里程碑结束时软件必须可运行。验收脚本由你执行，不需要看代码。

### M0 · 地基（1.5 人日）

**产出**：pnpm 工作区可构建 / `packages/contracts` 全量 zod schema / Prisma 17 表迁移 / 登录接口 / JWT / `seed.ts` / 健康检查 / pino 日志 / **`tools/import-legacy-jsonl.ts`（dry-run + `--commit`）**

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | `pnpm dev:start`（或双击根目录 `启动开发环境.bat`） | 输出 `Ready.`，数据库、API 与前端就绪 |
| 2 | `pnpm reset-db` | 打印：4 账号 / 57 题 / 1 套卷 / 2 条名单，无报错 |
| 3 | 浏览器打开 `http://localhost:3000/api/health` | `{"ok":true,"db":"up"}` |
| 4 | 用 psql 执行 `select count(*) from "Question";` | 57 |
| 5 | 登录接口用错误密码 | 返回 401，且不区分"用户不存在"与"密码错误" |
| 6 | `pnpm accept:m0` | 数据库 7 项 + 接口 11 项全部 PASS |

**契约冻结**：M0 后 `packages/contracts` 只许追加字段。

---

### M1 · 题库与组卷（1.5 人日）

**产出**：统一登录页 `/login`（`/admin/login` 重定向到 `/login`，管理员、老师、学生共用，动态壁纸 + 液态玻璃面板）、题目列表、题目编辑页、套题列表、套题编辑器（结构树 + 题池勾选 + 时长）、合法性校验、置 READY、套题归档与永久删除

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | `teacher/demo1234` 登录 `/login` | 进入 `/admin/questions`，看到 57 道题（54 道导入题 + 3 道边界题） |
| 2 | 新建题「2+2=?」A3/B4/C5/D6 答案 B 标签 Algebra | 列表出现，状态「草稿」 |
| 3 | 编辑该题把答案改 C，保存 | 列表**仍只有 1 条**；重进编辑页显示 C |
| 4 | 新建卷，加 1 module，不设时长 → 点「就绪」 | 阻断：「Module 未设置时长」 |
| 5 | 设 5 分钟，不选题 → 点「就绪」 | 阻断：「Module 没有题目」 |
| 6 | 选 3 题 → 点「就绪」 | 成功；套题变为只读（要改必须新建） |
| 7 | psql 查 `ExamModuleQuestion` | 3 行，`orderIndex` 为 1/2/3 |
| 8 | 列表点「归档」 | 该套题从默认列表消失；打开「显示已归档」后带「已归档」标记出现；学生用短码无法再入场 |
| 9 | 对没有答卷的套题点「删除」并确认 | 列表消失，`Exam` 及其分节/Module/选题/名单一并清除 |
| 10 | 对有答卷的套题点「删除」 | 按钮禁用，提示「已有答卷的套题只能归档，不能删除」 |
| 11 | 题库「真题卷」标签页 | 显示 `Digital SAT Prep Test 1`（考号 4075，54 题）→ `Module 1 (Routing)` 与 `Module 3 (Harder)`，题目带正确率/样本量两个外部统计 |
| 12 | 套题编辑器「添加 Module」→「套用真题 Module」 | 新 Module 含所选真题 module 的全部题目（27 道），按原始题号排序，计时为不计时 |
| 13 | `pnpm accept:m1` | 35 项检查全部 PASS |

#### M1.1 学生账号与首页（部署前最后一批）

**产出**：后台「学生」页（新增/编辑/启停用/重置密码）、`GET /attempts/mine`、学生首页短码查询板块与「我的套卷」板块（两个大板块复用登录页液态玻璃面板样式与折射特效）、动态壁纸与右下角圆形开关、全局统一的紫色可复制短码标签。

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 后台菜单点「学生」 | 表格列出 `stu01` / `stu02`，含状态、答卷（已交 / 全部）、最近登录 |
| 2 | 「新增学生」填用户名 `stu10`、姓名、初始密码 | 保存后列表出现 `stu10`，用户名自动转小写 |
| 3 | 用已存在的用户名再建一次 | 提示「用户名 xxx 已存在」，不产生第二个账号 |
| 4 | 编辑 `stu10` 改姓名并设为停用 | 列表姓名更新、状态变「停用」、操作按钮变「启用」；此时 `stu10` 登录返回 401 |
| 5 | 用学生账号调 `/api/students` | 返回 403 `ROLE_FORBIDDEN` |
| 6 | 学生登录 `/login` | 进入 `/student`；顶栏显示「知悟翥 模考系统」与黑底白字宋体「翥」字图标；主页默认显示动态壁纸，右下角圆形按钮可切换为条纹渐变静态背景；「输入试卷短码」与「我的套卷」两个板块的颜色、圆角、阴影和液态玻璃折射效果与登录页一致 |
| 7 | 输入短码查询 | 结果在搜索板块内、搜索栏下方直接展示，不出现独立板块；统计顺序为「模块数」「题数」「总时长」；紫色短码可点击复制；「开始/继续作答」与「查看报告」在浏览器新窗口打开 |
| 8 | 查看「我的套卷」卡片 | 按最近一次保存或交卷时间倒序；本机未上传记录显示橙色「本机未交卷」；每张卡片底部按钮对齐同一水平线，点击卡片正文不跳转，只有按钮在新窗口打开对应答卷或报告 |
| 9 | 报告未发布时 | 卡片按钮显示「报告未发布」且不可点击，接口也不下发分数 |
| 10 | 报告发布且开启「展示成绩」后 | 卡片显示「已交卷 / 得分 x / y」，按钮「查看报告 ↗」在新窗口打开报告 |

---

### M2 · 短码、名单与取题（1.0 人日）

**产出**：套题置就绪时生成短码（长期有效、无时间窗口）、名单导入、学生按短码预览套题、join + **答卷快照写入**、取题接口（剔除答案）、惰性超时结算

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 把组好的卷置为就绪 | 生成 6 位短码，套题列表可见 |
| 2 | 在套题页导入 `stu01`、`stu02` | 「成功 2 条」 |
| 3 | 用 stu01 输入短码（小写带空格） | 在搜索板块下方展示套题名、模块数、题数、总时长；「开始/继续作答」按钮可点 |
| 4 | 点「开始」 | 在新窗口进入答题页，第 1 题正常显示 |
| 5 | psql 查 `Attempt.snapshot` | **是完整快照**，含 `correct` 字段 |
| 6 | 用浏览器 F12 看 `/attempts/:id/questions` 的响应 | **响应体里搜不到 `correct`、搜不到解析文本** |
| 7 | 老师改这道题的正确答案为 A，然后刷新学生答题页 | 题目内容**不变**（读的是快照） |
| 8 | 直接用 stu02 访问 stu01 的 attempt 接口 | 403 |
| 9 | 同一学生再次输入短码 | 继续未完成的答卷，不新建 |

> 第 6 步是"客户端无答案"的直接验证，**必测**。

---

### M3 · 学生答题页（3.5 人日）★ 最大块

**产出**

- 答题页布局：左侧阅读材料（独立滚动）、右侧题干与选项、底部题号计数与上一题/下一题
- 答题进度卡片：点底部的题号计数弹出，每题一个方块（已作答蓝色、未作答白色），点击跳转对应题目，标记待回看的题带红旗标
- Mark for Review：当前题可标记/取消标记，标记状态随答案一起保存在本地与服务端，卡片与按钮同步显示
- 分节计时：每 module 独立倒计时、到点自动提交并锁定；退出登录或关闭页面默认暂停计时，关闭该选项后为严格计时模式
- **离线优先**：题目、答案、模块状态、事件队列写入 IndexedDB；断网可继续作答、切模块、交卷
- **刷新恢复**：重新打开自动回到原 module 与原题，答案与剩余时间不丢（断网时同样成立）
- 事件采集（本地队列，30 秒或 20 条 flush；断网时排队，联网补传）
- 交卷接口（幂等）+ 服务端判分（只读快照）+ section 汇总；断网交卷进入本机队列并按间隔重试上传
- 交卷确认页（列出未答题）
- 首次进入的加载进度（读取本机缓存、下载答题数据、写入本机），失败可原地重试
- 页头显示套卷名称、当前 module 名称与紫色短码标签（点击可复制短码）
- 离开按钮：按计时模式给出提示，确认后写入 `attempt_leave` 事件并关闭页面
- PWA：manifest、Service Worker 外壳缓存、离线启动（12 章）

**验收脚本 A（正常流程）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 学生登录 → 输短码（小写带空格） | 正确识别 |
| 2 | 进入 Module 1 | 顶部「Module 1 · 05:00」倒计时 |
| 3 | 选几个答案，用底部上一题/下一题来回切 | 答案保持；已答/未答状态正确 |
| 4 | Module 1 时间到 | 自动提交，进入 Module 2；Module 1 无法再进入 |
| 5 | 进到 `allowReview=false` 的 Math Module | Back 不可用，只能 Next |
| 6 | 全部做完 → 交卷 | 显示「已提交」 |
| 7 | 答第 1 题后点「Mark for Review」，再点底部 `Question 1 / N` | 卡片里第 1 格为蓝色并带红旗标，第 2 格为白色 |
| 8 | 点卡片里第 5 格 | 跳到第 5 题，卡片关闭 |
| 9 | 刷新页面后再打开卡片 | 蓝色与红旗标仍在 |

**验收脚本 B（刷新恢复）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 答到 Module 2 第 2 题，记下倒计时（如 03:41） | — |
| 2 | 按 F5 刷新页面 | 回到同 module 同一题，**答案全在**，倒计时 03:3x（误差 < 5 秒） |
| 3 | 清空 localStorage 后刷新 | 回到 Module 1 第 1 题（明确降级，可接受） |

**验收脚本 C（事件与耗时）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 在某题停留约 20 秒再切走 | psql 查 `ResponseEvent`，该题有 `question_view` |
| 2 | 把答案从 B 改成 C | 该题 `AttemptAnswer.changeCount = 1` |
| 3 | DevTools 断网后再答题 | 页面不报错；恢复网络后事件补传成功 |

**验收脚本 D（退出暂停计时与关闭确认）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 默认配置（可暂停），答题中关闭页面 | 浏览器弹出确认；点「取消」，页面不关，计时不受影响 |
| 2 | 确认关闭，30 秒后重新进入 | 顶部显示「计时已暂停，回到本页面后继续」；剩余时间与离开时一致（扣掉重新进入的加载时间，误差 < 5 秒） |
| 3 | 暂停期间原本的截止时间已过 | 模块不被标记超时，回来后继续按剩余时间作答 |
| 4 | 暂停后不返回，直接查询答卷 | 模块保持运行中状态，不会被自动结束；`pausedTotalMs` 不为 0 |
| 5 | 关闭「退出登录或关闭界面时暂停计时」，重复关闭再进入 | 顶部常驻「严格计时：关闭或离开本页面后计时不会停止」；剩余时间按实际流逝扣除 |
| 6 | 暂停状态下直接刷新页面 | 重进后剩余时间不减少，暂停时长计入 `pausedTotalMs` |

**验收脚本 E（离线作答与交卷，见 12 章 7 节）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 进入考试后断开网络，继续作答 | 顶部显示「离线中」，答案与倒计时正常 |
| 2 | 离线状态下刷新页面 | 回到原模块原题，答案与剩余时间不丢 |
| 3 | 离线状态等待模块超时 | 自动进入下一个模块，上一模块锁定 |
| 4 | 离线状态交卷 | 显示「答卷已保存在本机，等待上传」 |
| 5 | 恢复网络 | 60 秒内自动上传成功，老师端可见该答卷 |
| 6 | 断网后重新打开已安装的 PWA | 落到未完成的答卷 |
| 7 | 回放同一份交卷请求 | 后台仍只有 1 条答卷，分数不变 |

**验收脚本 F（归档与删除）**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 删除一套没有答卷的套题 | 200；`Exam`、`ExamSection`、`ExamRoster`、`ExamModuleQuestion` 全部清除 |
| 2 | 删除一套已有答卷的套题 | 409 `EXAM_HAS_ATTEMPTS`；套题原样保留 |
| 3 | 归档后查默认列表与 `?archived=1` | 默认列表不含它，`archived=1` 含它 |
| 4 | 归档后用短码入场 | 409 `EXAM_ARCHIVED`；预览显示「本套题已归档，请联系老师」 |
| 5 | 归档后保存结构、置就绪、导入名单、改报告开关 | 全部 409 `EXAM_ARCHIVED` |
| 6 | 归档后查看答卷列表 | 200，数据仍可读 |
| 7 | 恢复后重新入场 | 复用原有答卷，不新建 |

表格 1–7 由 `pnpm accept:archive` 覆盖；界面上的归档、恢复、删除三个动作由 `pnpm check:archive` 用无头 Chrome 检查。

---

### M4 · 判分结果与报告（2.0 人日）

**产出**

- 老师：答卷列表、答卷详情（逐题对错/耗时/改动次数/做题轨迹）
- 报告发布 + 三开关生效
- 学生报告页：总正确率、Section、技能维度、错题回顾
- `QuestionStat` 更新（曝光次数、正确次数、各选项次数、中位用时）

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 交卷时断网，再恢复 | 显示重试，最终成功；后台答卷 `SUBMITTED` |
| 2 | 连点两次交卷 / 重放同一请求 | 后台仍只有 1 条答卷，分数不变 |
| 3 | 老师打开答卷详情 | 逐题：我的答案 / 正确答案 / 耗时 / 改动次数 |
| 4 | 三开关全关 → 发布报告 → 学生查看 | 「报告已发布，但本场不展示成绩」 |
| 5 | 只开 `showResult` | 看到正确率与技能维度；错题只显示"你选了 B"，**看不到正确答案** |
| 6 | 再开 `showCorrectAnswer` | 错题显示正确答案 |
| 7 | 未发布报告时学生直接访问报告页 | 「报告尚未发布」 |
| 8 | **手工核对**：seed 答案 + 你的作答 → 自己算正确率 | 与页面数字**完全一致** |
| 9 | psql 查 `QuestionStat` | `exposureCount` / `correctCount` / 选项次数 / `medianTimeMs` 与手工计算一致 |

> 第 8 步必须你手算一遍。统计无法被人工验证 = 报告不可信。

---

### M5 · 部署与交付（1.0 人日）

**产出**：单进程 `pnpm start`（API 托管前端静态文件，`sw.js` 位于根路径）/ Cloudflare Tunnel 配置步骤 / 1 条 Playwright 正常流程 E2E / `README-运行.md`（≤20 行命令）/ PWA 安装与离线启动检查 / 已知问题清单

**验收**

| # | 操作 | 预期 |
|---|---|---|
| 1 | `pnpm test:e2e` | 1 条用例通过 |
| 2 | 手机 4G 打开 `https://exam.你的域名/` | 能登录、能答题（**H4 验证**） |
| 3 | 停掉 PostgreSQL，访问首页 | 显示「服务暂时不可用」，不是白屏 |
| 4 | 按 `README-运行.md` 在新机器从零装一遍 | 30 分钟内能看到登录页 |
| 5 | 安装为 PWA 后断网打开 | 应用外壳可加载，未完成的答卷可继续作答 |

---

## 8. 种子数据

### 8.1 账号（密码统一 `demo1234`）

`admin`(ADMIN) / `teacher`(TEACHER) / `stu01`(STUDENT) / `stu02`(STUDENT)

> 生产环境另由运维直接写入高权限管理员 `admin_allen`（角色 `ADMIN`）供测试与应急运维使用，不在种子脚本中创建；重建生产库后需要重新创建，密码不写入仓库文档。

### 8.2 演示卷「MVP 演示卷」（已定：用真实题库）

```
└─ Section 1 "Reading & Writing"
    └─ Module 1   57 题 / 57 分钟 / allowReview = true     ← 54 道导入题 + 3 道边界题
```

演示卷由 `buildDemoExam()` 用**全部 ACTIVE 题目**重建，因此导入几个 module 就是多少题（当前 57 题 / 3420 秒）。

一次完整回归约 **57 分钟**。3 道 AI 原创边界题（8.3）并入同一模块，在同一次回归里覆盖 UI 上限。

### 8.3 3 道边界题（AI 原创，已并入演示卷，用于测 UI 上限）

| # | 标签 | 专门用于验证 |
|---|---|---|
| B1 | Craft and Structure | 超长 passage（约 800 字）→ 左栏独立滚动、双滚动条互不影响 |
| B2 | Standard English Conventions | 选项含 `<sub>` / `<sup>` / `&amp;` → HTML 白名单 |
| B3 | Information and Ideas | 正确答案是 D 且单个选项 200 字 → 换行、不默认选 A |

### 8.4 真实题库导入

`data/legacy/questions-4075-11.jsonl`（27 题 / `Module 1 (Routing)`）与 `data/legacy/questions.jsonl`（27 题 / `Module 3 (Harder)`）通过 `tools/import-legacy-jsonl.ts` 导入。
**字段映射、清洗规则、校验清单、幂等策略见 [11-题库导入规范.md](./11-题库导入规范.md)。**

导入时按 `__meta__` 建立真题卷与真题 module：

- `SourceExam`：考号 `4075` → `Digital SAT Prep Test 1`，来源系列 `Digital SAT Prep Test`
- `SourceModule`：`inclz2=11` → `Module 1 (Routing)`，第 1 个 module，外部统计 84% / 中位分 89 / 区分度 0.48 / 难度等级 3；`inclz2=13` → `Module 3 (Harder)`，第 3 个 module，外部统计 74% / 中位分 81 / 区分度 0.61 / 难度等级 4
- 题目：`externalId = 4075:11:143770` 或 `4075:13:143824`，`sourceOrder` 取 `ztsort`，逐题外部统计写入 `refCorrectRate` / `refSampleSize` / `refDiscrimination`
- 图片：读取同目录 `images.jsonl`，按 md5 落盘到 `data/uploads/question-images/`，并把题目 HTML 里的 `img src` 改写成 `/api/static/question-images/<md5>.<ext>`

四条要点：

1. **passage 与 stem 是两个字段**（`passageHtml` / `stemHtml`），源数据里分别叫 `readingMaterial` / `content`
2. **技能标签两级**：`skillDomain`（官方 8 domain）+ `skillSub`（二级知识点），从 `qtype` / `knowledges[].knowledge` 映射
3. **`externalId` 唯一 + `ON CONFLICT DO NOTHING`**，同一文件重复导入不产生重复题，也不覆盖手工修改
4. **导入时外部统计与本系统统计分开**：原题库的 `cratepercent` / `cotdone` / `discrimination` 在导入时写入 `Question.ref*`，不写 `QuestionStat`；生产存量题目的答题统计由 `pnpm stats:backfill` 从原始 jsonl 回填到 `QuestionStat` 并与本系统已交卷答卷统计叠加

> ⚠️ 目前导入的是 **2 个 module / 54 题（全 R&W）**，无 Math、无其它 module，**组不出完整 98 题模考卷**。详见 11 章第 9 节。

---

## 9. 契约冻结清单

| 文件 | 内容 | 为什么不能改 |
|---|---|---|
| `contracts/src/attempt.ts` | `SubmitPayload` / `ResponseEvent` / `AttemptSnapshot` | 快照与事件格式。改了历史答卷无法渲染 |
| `contracts/src/question.ts` | `answerKey` / `choices` 结构 | 判分依据 |
| `contracts/src/api.ts` | 全部请求响应 schema | 前后端唯一对接点 |
| `prisma/schema.prisma` | 16 张表 | 改要写迁移 |

追加而不改语义的情况例外：`AttemptQuestionsResponse.examCode`（页头显示短码）与事件类型 `attempt_leave`（离开记录）都是新增字段与新枚举值，历史快照与历史答卷不受影响。

---

## 10. Electron 包装预留（M6）

虽然 MVP 不做桌面端，但**必须现在就为它留好接口**，否则验收后要改一大堆页面。

**要求**：`apps/web/src/lib/apiClient.ts` 是**全应用唯一的网络出口**。

```ts
// 现在：浏览器实现
export const apiClient: ApiClient = {
  login: (dto) => http.post('/api/auth/login', dto),
  getQuestions: (attemptId) => http.get(`/api/attempts/${attemptId}/questions`),
  // ...
};
```

**规则**：
- 任何页面、任何组件**禁止**直接调用 `fetch` / `axios`
- 所有请求必须经过 `apiClient`
- 类型由 `packages/contracts` 提供

验收后做 Electron 时，只需**新增一个 IPC 实现替换这一个文件**，页面代码零改动。这一条现在花 0.2 人日，将来省 2 人日。

---

## 11. 开发执行约定（给 AI）

1. 严格按 M0→M5 顺序，每个里程碑结束**停下来等验收**，不并行开下一个
2. **契约先行**：先写 `contracts` 里的 schema，再写实现
3. 不引入第 4 节"明确不引入"的依赖
4. 每个里程碑结束必须 `pnpm -r build` 通过
5. **不允许假数据、不允许跳过判分、不允许把答案下发到前端**
6. 注释用中文，只解释"为什么"
7. 每个后端 module 附 `README.md`：干什么、涉及哪几张表、出错查什么
8. 涉及数据模型或交互的选择，**停下来问**

---

## 12. 工期

| 里程碑 | 人日 | 累计 |
|---|---|---|
| M0 地基（含真实题库导入脚本） | 2.0 | 2.0 |
| M1 题库与组卷 | 1.5 | 3.5 |
| M2 短码与取题 | 1.0 | 4.5 |
| M3 学生答题页 | 3.5 | 8.0 |
| M4 交卷判分报告 | 2.0 | 10.0 |
| M5 部署交付 | 1.0 | 11.0 |
| **MVP 合计** | **11.0** | 日历约 **2–2.5 周** |
| M6 Electron 包装（验收后） | 2.0–3.0 | — |

---

## 13. 技术债登记

| # | 妥协 | MVP 做法 | 何时偿还 |
|---|---|---|---|
| D1 | 无后台导入器（UI） | 只有命令行脚本 `tools/import-legacy-jsonl.ts`，老师不能自己在网页上传 | **MVP 通过后第 1 件事** |
| D2 | 无题目图片 | 全文本题 | Phase 2 |
| D3 | 无桌面端 | 浏览器 | M6 |
| D4 | 无断网续考 | 已偿还：IndexedDB 本地真源 + 交卷队列 + PWA 外壳（12 章） | — |
| D5 | 无防作弊 | 不检测 | 若做真模考则补 |
| D6 | 无暂停/加时 | — | Phase 2 |
| D7 | 无用户管理界面 | seed 脚本 | Phase 2 |
| D8 | 事件可丢失 | 内存攒批，断网超时则丢 | 可接受（统计用） |
| D9 | 无定时任务 | 惰性结算 module 超时 | 可接受 |
| D10 | 无分段导出 | — | Phase 2 |

---

## 14. 变更记录

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-11-17 | v1.0 | 初稿（Electron + 加密题包 + 版本表，14 人日） |
| 2026-11-17 | v2.0 | 依评审意见裁剪：改 Web、删加密与题包概念、删题目版本改答卷快照、删防作弊；保留分节计时与事件流。10.5 人日 |
| 2026-12-01 | v3.0 | 转为离线优先 + PWA：IndexedDB 本地真源、客户端计时、交卷队列、Service Worker 外壳；偿还技术债 D4。新增 12 章与 ADR-022/023 |
| 2026-12-16 | v3.1 | 统一登录页 `/login` 与「知悟翥 模考系统」品牌（黑底白字宋体「翥」图标）；学生首页复用登录页液态玻璃面板与折射特效，加入动态壁纸与右下角开关；短码预览内嵌搜索板块、统计顺序调整、套题卡片按钮底部对齐，作答与报告均在新窗口打开；补充生产高权限账号 `admin_allen` 说明 |
