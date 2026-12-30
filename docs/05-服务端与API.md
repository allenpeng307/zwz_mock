# 05 · 服务端架构与 API 契约

> NestJS + Prisma + PostgreSQL。所有接口前缀 `/api`（见 `apps/api/src/main.ts`）。
> 无 Redis、无消息队列、无对象存储。10 人并发下这些都是负担而非收益。

---

## 1. 模块划分

```
apps/api/src/
├─ main.ts                     # bootstrap、全局 ValidationPipe、异常过滤器
├─ common/                     # 装饰器、守卫、拦截器、异常、zod→dto 桥
├─ modules/
│   ├─ auth/                   # 登录、刷新、改密、限流
│   ├─ student/                # 学生账号：列表、新建、改姓名/状态、重置密码
│   ├─ question/               # 题目、版本、标签、下线
│   ├─ media/                  # 图片上传、WebP 转码、按 sha256 提供
│   ├─ exam/                   # 套题、版本发布、短码、名单、考试入口
│   ├─ attempt/                # 加入、心跳、事件、交卷
│   ├─ scoring/                # 判分
│   ├─ stat/                   # QuestionStat 重算、套题统计
│   ├─ import/                 # 标准模板导入（两阶段）
│   ├─ audit/                  # 审计日志
│   └─ system/                 # 设置、客户端版本清单、健康检查
└─ jobs/                       # 进程内定时任务
```

### 1.1 定时任务（进程内，`@nestjs/schedule`）

| 任务 | 频率 | 内容 |
|---|---|---|
| 超时答卷结算 | 每 5 分钟 | `IN_PROGRESS` 且所有 module 已过 deadline → 转 `EXPIRED` |
| 统计重算 | 每小时 | 重算最近 24h 有变化题目的 `QuestionStat` |
| 清理 | 每日 03:00 | 30 天前的题包密文、过期短码复用、过期 token |
| 备份 | 每日 03:30 | 调 `pg_dump`（由 Task Scheduler 执行更可靠，见 07 章） |

> **单实例部署**，所以不需要分布式锁。若未来多实例，这些任务需要加 DB advisory lock。已在代码中预留 `withAdvisoryLock()` 包装。

---

## 2. 认证与授权

### 2.1 Token 策略

| 项 | 值 |
|---|---|
| Access Token | JWT，HS256，**滑动 1 小时**，含 `{ sub, role, iat, exp }` |
| 续期 | 每次已认证请求在响应头 `x-access-token` 返回新签发的 1 小时令牌，前端写入本地登录状态 |
| 空闲续期 | 学生在页面有交互操作时，前端每 10 分钟调用一次 `/auth/me` 续期 |
| 过期 | 连续 1 小时无操作且无请求后令牌过期，下一次请求返回 `401 TOKEN_EXPIRED`，前端清除登录状态并跳转登录页 |

`JWT_ACCESS_TTL_SECONDS` 默认 3600，部署环境变量需同步为 3600。

### 2.2 授权

- 全局 `JwtAuthGuard` + `@Public()` 白名单（登录、健康检查、客户端清单）
- 角色守卫 `@Roles('TEACHER','ADMIN')`
- **资源归属校验**在 service 层做，不依赖路由：
  - 学生访问 attempt → `attempt.studentId === user.id`
  - 老师操作套题 → 不按创建人过滤：多个教师账号共用同一份题库与套题列表，`Exam.createdById` 只作记录

---

## 3. API 清单

### 3.1 认证 `/auth`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/auth/login` | 公开 | `{username,password}` → `{accessToken,refreshToken,user,mustChangePassword}` |
| POST | `/auth/refresh` | 公开 | `{refreshToken}` → 新 access |
| POST | `/auth/logout` | 登录 | 吊销当前 refresh |
| POST | `/auth/change-password` | 登录 | `{oldPassword,newPassword}`，成功后吊销全部 refresh |
| GET | `/auth/me` | 登录 | 当前用户 |

### 3.2 学生 `/students`

老师管理学生账号：学生不能自行注册，账号与应考名单都以用户名为准。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/students` | 老师/管理员 | 分页、按状态筛选、按用户名/姓名搜索；返回答卷数与已交卷数 |
| POST | `/students` | 老师/管理员 | `{username,displayName,password}`，用户名统一转小写 |
| PATCH | `/students/:id` | 老师/管理员 | 改姓名、启停用、重置密码（`password` 留空表示不改） |

多教师场景下这些账号是**全局共享**的：任何 `TEACHER`/`ADMIN` 账号都能维护同一份学生名单。接口只操作 `role = STUDENT` 的用户，老师账号不会被误停用；也没有物理删除（停用即可，历史答卷仍保留）。

### 3.3 题库 `/questions`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/questions` | 老师 | 筛选：type/status/skillTag/关键字（关键字匹配题干、阅读材料、题型、知识点与外部 id） |
| GET | `/questions/:id` | 老师 | 含全部版本 |
| POST | `/questions` | 管理员 | 创建题目 + 版本 1 |
| PUT | `/questions/:id` | 管理员 | 修改题目 |
| PATCH | `/questions/:id/status` | 管理员 | `ACTIVE` / `FLAGGED`（有问题，统计排除）/ `RETIRED`（下线，不可再选） |
| GET | `/questions/:id/stat` | 老师 | 正确率、中位用时、样本量 |

**规则**：`RETIRED` 的题不可被新套题选中，但历史答卷引用它不受影响（答卷读的是快照）。

### 3.4 学生错题本 `/wrong-questions`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/wrong-questions` | 学生 | 已交卷且报告可查看的套卷错题列表；支持关键字、状态、套卷、题型、知识点筛选与排序分页 |
| GET | `/wrong-questions/:attemptId/:questionId/analysis` | 学生 | 读取本人错题分析 HTML |
| PUT | `/wrong-questions/:attemptId/:questionId/analysis` | 学生 | 保存净化后的错题分析 HTML；清空内容时删除记录 |

错题列表与错题分析都要求答卷属于当前学生、已交卷、报告已发布且开启展示成绩；非错题拒绝保存与分析。

### 3.5 媒体 `/media`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/media` | 老师 | multipart 上传图片 → 转 WebP → 按 sha256 去重 → `{assetId,sha256,width,height}` |
| GET | `/media/:sha256` | 见下 | 返回图片二进制，`Cache-Control: public, max-age=31536000, immutable` |

**媒体访问控制**：同一图片可以被不同套题复用。一期简化为"登录即可访问"，但**文件名是 sha256 不可枚举**。已考完套题的图片无需保密（题目本身已在报告里可见，若开启）。

导入工具落盘的题目图片放在项目根目录 `data/uploads/question-images/`，按内容哈希命名，由 API 以 `/api/static/question-images/<md5>.<ext>` 提供，响应头为 `Cache-Control: public, max-age=31536000, immutable`。图片路径同时写入题目的 HTML，学生端与老师端共用同一个地址；Service Worker 对该路径采用缓存优先，离线答卷时仍能显示题图。

### 3.5 套题 `/exams`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/exams` | 老师 | 列表 |
| GET | `/exams/:id` | 老师 | 含最新草稿版本结构 |
| POST | `/exams` | 老师 | 创建（含 sections/modules/questions 一次性提交） |
| PUT | `/exams/:id/draft` | 老师 | **保存草稿**（未发布版本，可反复覆盖） |
| POST | `/exams/:id/publish` | 老师 | 草稿 → 新 `ExamVersion`，返回 `{examVersionId, version, totalSec, questionCount}` |
| POST | `/exams/:id/clone` | 老师 | 复制为新套题 |
| GET | `/exams/:id/validate` | 老师 | 校验：空 module、题数不一致、时长缺失、题目已下线 |

> 草稿与版本分离：`Exam` 只有一条"当前草稿"（可直接存 JSON，不入 `ExamVersion` 表）；
> 发布时才展开成 `ExamVersion + ExamSection + ExamModule + ExamModuleQuestion` 的规范化结构。
> 这样老师反复编辑不会产生大量垃圾版本。

### 3.5.1 题库 `/exams/bank`

题库由两个并列的套题概念组成：导入的**真题卷**（`SourceExam` → `SourceModule` → `Question`）与老师**系统组卷**的套题（`Exam` → `ExamSection` → `ExamModule` → `Question`）。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/exams/bank` | 老师 | 系统组卷的题库视图：来源标签树 + 试卷/Module 统计 |
| GET | `/exams/:id/bank` | 老师 | 单套系统组卷的 Module 与题目（含逐题作答统计） |
| GET | `/exams/bank/source` | 老师 | 真题卷列表：来源系列树 + 真题 module 与外部统计 |
| GET | `/exams/bank/source/:id` | 老师 | 单份真题卷：真题 module、题目、外部统计与我们的作答统计 |

`BankQuestion.refStats` 是原题库自带的逐题统计（正确率、样本量），`BankQuestion.stats` 是本系统已交卷答卷的统计（题目正确率与中位用时来自 `QuestionStat`）。两者分开展示；导入器只将原题库逐题统计写入 `Question.ref*`，生产存量题目由 `pnpm stats:backfill` 从原始 jsonl 换算写入 `QuestionStat` 并与本系统答卷统计叠加。原题库的区分度与难度等级仍保存在数据库字段中，界面不再展示。

`/questions`、`/exams/bank`、`/exams/bank/source` 的 `keyword` 搜索都包含阅读材料文本；题库与题池题目卡片折叠时显示一行阅读材料预览，展开后隐藏该行。

### 3.6 套题考试入口 `/exams`

短码、应考名单与三个报告开关都挂在套题上。套题置为就绪时生成短码，此后长期有效，没有开考时间、结束时间与进入宽限。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/exams` | 老师 | 列表（状态、短码、应考人数、已交卷数） |
| GET | `/exams/:id` | 老师 | 详情（结构 + 短码 + 名单人数 + 交卷进度） |
| POST | `/exams/:id/ready` | 老师 | 校验 + 置就绪；首次置就绪时生成短码，**幂等** |
| PATCH | `/exams/:id/report-settings` | 老师 | `{showResult,showCorrectAnswer,showExplanation}` |
| POST | `/exams/:id/roster` | 老师 | 批量导入应考名单（按用户名，返回未匹配项） |
| DELETE | `/exams/:id/roster/:studentId` | 老师 | 移出名单 |
| POST | `/exams/:id/publish-report` | 老师 | 发布报告 |
| GET | `/exams/:id/attempts` | 老师 | 答卷列表（状态、分数、异常标记） |
| GET | `/exams/:id/stat` | 老师 | 套题统计（题均分、技能维度、异常汇总） |
| GET | `/exams/:id/export` | 老师 | 导出 XLSX |

套题在草稿与就绪状态均可维护应考名单和关联班级（归档后禁止修改）；应考名单详情返回单独加入的学生列表 `rosterStudents`，支持按用户名导入、移出单个学生以及按班级整组加入或移除。

### 3.7 学生考试路径 `/student`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/student/exam/:code` | 学生 | 预览套题：标题、题数、总时长、我是否在名单、我是否已考过 |
| POST | `/student/join` | 学生 | `{code}` → 创建/返回 `Attempt`。校验名单 + 已提交状态 |
| GET | `/attempts/:id` | 学生 | 我的答卷状态（含 moduleStates、deadline） |
| PUT | `/attempts/:id/progress` | 学生 | 心跳：`{moduleId, remainingMs, lastSeq}` |
| POST | `/attempts/:id/events` | 学生 | 批量上报事件（幂等），body 上限 256KB |
| POST | `/attempts/:id/submit` | 学生 | 提交答卷（幂等，见 4.2） |
| POST | `/attempts/:id/abandon` | 学生 | 放弃（不推荐使用，仅 UI 隐藏入口） |
| GET | `/attempts/:id/review` | 学生 | 答卷复盘（与老师端同构，受三个开关 + 发布时间裁剪） |
| GET | `/attempts/mine` | 学生 | 我的套卷卡片：状态、模块/答题进度、得分（仅在报告可见时返回）、能否查看报告 |

### 3.8 系统 `/system`

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/health` | 公开 | `{ok, db:"up", version, uptime}` |
| GET | `/client/manifest` | 公开 | 客户端最新版本清单 |
| GET | `/system/settings` | 管理员 | 读取设置 |
| PUT | `/system/settings` | 管理员 | 写入设置 |
| GET | `/system/audit` | 管理员 | 审计日志查询 |
| POST | `/system/backup` | 管理员 | 手动触发 `pg_dump` |

---

## 4. 幂等与并发控制

### 4.1 事件上报幂等

```
POST /attempts/:id/events
body: { events: [{seq, type, ...}] }
```

服务端：`INSERT ... ON CONFLICT (attemptId, seq) DO NOTHING`，返回 `{accepted, duplicates}`。

**不要**用"先查再插"——10 个并发请求会撞唯一键报错。直接 `ON CONFLICT DO NOTHING`。

### 4.2 交卷幂等

| 客户端请求 | 服务端状态 | 响应 |
|---|---|---|
| 首次 | `IN_PROGRESS` | 判分 → `SUBMITTED`/`UPLOADED` → 200 |
| 重试（网络超时） | `SUBMITTED` | 200，返回已有结果（**不重复判分**） |
| 重试（已判分但客户端没收到） | `UPLOADED` | 200，返回已有结果 |
| 已被作废 | `VOID` | 409 `ATTEMPT_VOIDED` |

用 DB 事务 + `UPDATE ... WHERE status='IN_PROGRESS'` 的行数判断，天然互斥，不需要额外锁。

### 4.3 开考并发

`POST /student/join` 在事务内：

```sql
-- 依赖 Attempt @@unique([examId, studentId]) 兜底
INSERT INTO Attempt (...) VALUES (...) ON CONFLICT DO NOTHING;
-- 若冲突，读取已有记录判断状态
```

学生在两台机器上同时点"开始"→ 只有一台拿到 `IN_PROGRESS`，另一台收到"该答卷已在另一设备开始"。

### 4.4 短码生成

`POST /exams/:id/ready` 在置为就绪时生成短码。

- 幂等键：`Exam.code IS NOT NULL` 直接返回已有结果
- 分配时用 `Exam.code @unique` 兜底，撞车重新取样
- 短码只与套题绑定，不随批次变化

---

## 5. 错误码

统一响应结构：

```json
{ "ok": false, "code": "NOT_IN_ROSTER", "message": "你不在本套题的应考名单中", "details": {} }
```

| HTTP | code | 场景 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | zod 校验失败，`details` 含字段级错误 |
| 401 | `TOKEN_EXPIRED` / `UNAUTHORIZED` | 客户端据此触发刷新或重新登录 |
| 403 | `NOT_IN_ROSTER` | 不在应考名单 |
| 403 | `ROLE_FORBIDDEN` | 角色不足 |
| 404 | `NOT_FOUND` | |
| 409 | `ALREADY_SUBMITTED` | 重复交卷（幂等返回 200，此码仅用于状态冲突） |
| 409 | `PACKAGE_MISMATCH` | 题包 hash 与服务端不一致 → 客户端应重新下载 |
| 409 | `ATTEMPT_VOIDED` | 答卷已作废 |
| 409 | `ALREADY_STARTED_ELSEWHERE` | 已在另一设备开始 |
| 409 | `EXAM_NOT_READY` | 套题未就绪 |
| 429 | `RATE_LIMITED` | 带 `Retry-After` |
| 500 | `INTERNAL` | 不泄露堆栈，traceId 写日志 |

**客户端处理约定**：`403` 与 `409` 必须给出**人类可读的中文原因**，因为学生只会看到弹窗，看不到错误码。

---

## 6. 判分流程（详细）

```
POST /attempts/:id/submit
  ↓
1. 事务开启，SELECT ... FOR UPDATE 锁 attempt 行
2. 校验 status='IN_PROGRESS'，否则返回已有结果
3. 校验 attempt 归属与答卷状态
4. 校验 events 幂等写入（ON CONFLICT DO NOTHING）
5. 合并 answers → 覆盖 AttemptAnswer（以提交内容为准）
6. 计算异常标记：
   - 事件 seq 空洞 → SEQ_GAP
   - 提交时间 > 最后 deadline + 120s → SUBMIT_LATE
   - blur 累计 > 10min → AWAY_LONG
   - deviceFingerprint 与开考记录不同 → DEVICE_CHANGED
7. 取 examVersion 下所有 ExamModuleQuestion + answerKey
8. 逐题比对，统计 rawScore / maxScore / perSection
9. UPDATE Attempt (status='SUBMITTED', submittedAt, rawScore...)
10. 事务提交
11. 异步（不阻塞响应）：增量更新 QuestionStat、写审计
```

**判分绝不依赖客户端上报的对错。** 客户端也不上报对错。

---

## 7. 输入校验约定

- 所有请求体/查询参数用 `packages/contracts` 里的 zod schema
- 全局 `ZodValidationPipe`：失败抛 `VALIDATION_FAILED`，`details` 为 `zod.flatten()`
- **路径参数 id 不做格式校验**（cuid 由 Prisma 查不到自然 404）
- 富文本 HTML 入库前走服务端白名单净化（`sanitize-html`），白名单与 02 章 3.2 一致
- 上传文件：仅 `image/png|jpeg|webp`，≤ 5MB，用 `sharp` 转 WebP 并校验实际像素尺寸上限 4000×4000

---

## 8. 日志与可观测性

| 项 | 做法 |
|---|---|
| 结构化日志 | `pino`，JSON 行，写 `logs/api-{date}.log`，按天轮转，保留 30 天 |
| 请求日志 | 方法、路径、状态、耗时、userId、traceId；**不记录 body**（含密码）与 token |
| 敏感字段 | pino redact：`password, newPassword, oldPassword, accessToken, refreshToken, contentKey` |
| 错误追踪 | 全局异常过滤器记录堆栈到日志文件，响应只给 traceId |
| 健康检查 | `/health` 供 Cloudflare Tunnel 与人工巡检 |

> 单机部署不做 Prometheus/Grafana。看日志、看 `/health`、看后台首页的"系统状态"卡片（磁盘剩余、今日答卷数、最近备份时间）即可。
