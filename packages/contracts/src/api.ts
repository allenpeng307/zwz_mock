import { z } from 'zod';
import {
  ATTEMPT_STATUSES,
  CHOICE_KEYS,
  ERROR_CODES,
  MY_ATTEMPT_STATUSES,
  QUESTION_STATUSES,
  ROLES,
  SKILL_DOMAINS,
  USER_STATUSES,
} from './enums';
import { ChoiceSchema, QuestionInputSchema, QuestionListItemSchema } from './question';
import { ExamDetailSchema, ExamDraftSchema, ExamSummarySchema } from './exam';
import { BankChoiceStatSchema } from './bank';
import { WrongPracticeSummarySchema } from './wrong-practice';

const IsoTimeSchema = z.string();

export const ApiErrorSchema = z.strictObject({
  ok: z.literal(false),
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.unknown().nullish(),
  traceId: z.string().nullish(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const HealthResponseSchema = z.strictObject({
  ok: z.literal(true),
  db: z.literal('up'),
  version: z.string(),
  uptimeSec: z.number().int(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const PublicUserSchema = z.strictObject({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: z.enum(ROLES),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const LoginRequestSchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.strictObject({
  accessToken: z.string(),
  user: PublicUserSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

// 学生账号由老师在后台维护：学生不能自行注册，账号密码与应考名单都以用户名为准
export const StudentListQuerySchema = z.strictObject({
  keyword: z.string().max(120).optional(),
  status: z.enum(USER_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type StudentListQuery = z.infer<typeof StudentListQuerySchema>;

export const StudentSchema = z.strictObject({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  status: z.enum(USER_STATUSES),
  createdAt: IsoTimeSchema,
  lastLoginAt: IsoTimeSchema.nullable(),
  // 该学生名下全部答卷数与已交卷数，用于判断能否直接停用账号
  attemptCount: z.number().int(),
  submittedCount: z.number().int(),
});
export type Student = z.infer<typeof StudentSchema>;

export const StudentListResponseSchema = z.strictObject({
  items: z.array(StudentSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type StudentListResponse = z.infer<typeof StudentListResponseSchema>;

// 登录时用户名统一转小写，创建时同样只接受小写可用的字符集
export const CreateStudentRequestSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(40),
  password: z.string().min(6).max(128),
});
export type CreateStudentRequest = z.infer<typeof CreateStudentRequestSchema>;

export const UpdateStudentRequestSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(40).optional(),
  status: z.enum(USER_STATUSES).optional(),
  // 只用于重置密码，留空表示不改
  password: z.string().min(6).max(128).optional(),
});
export type UpdateStudentRequest = z.infer<typeof UpdateStudentRequestSchema>;

// 学生首页的「我的套卷」：进行中的答卷排在前面，交卷后按交卷时间倒序
export const MyAttemptSchema = z.strictObject({
  attemptId: z.string(),
  examId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  status: z.enum(MY_ATTEMPT_STATUSES),
  startedAt: IsoTimeSchema,
  lastProgressAt: IsoTimeSchema.nullable(),
  submittedAt: IsoTimeSchema.nullable(),
  moduleTotal: z.number().int(),
  moduleDone: z.number().int(),
  answeredCount: z.number().int(),
  questionTotal: z.number().int(),
  rawScore: z.number().int().nullable(),
  maxScore: z.number().int().nullable(),
  // 报告发布且老师打开「展示成绩」后才能查看结果，未发布时分数不下发
  reportAvailable: z.boolean(),
  wrongQuestionCount: z.number().int(),
  analyzedWrongQuestionCount: z.number().int(),
  canRedoWrongQuestions: z.boolean(),
  redoBlockedReason: z.string().nullable(),
  latestPractice: WrongPracticeSummarySchema.nullable(),
});
export type MyAttempt = z.infer<typeof MyAttemptSchema>;

export const MyAttemptListResponseSchema = z.strictObject({
  items: z.array(MyAttemptSchema),
});
export type MyAttemptListResponse = z.infer<typeof MyAttemptListResponseSchema>;

export const CreateQuestionRequestSchema = QuestionInputSchema;
export const UpdateQuestionRequestSchema = QuestionInputSchema;

export const UpdateQuestionStatusRequestSchema = z.strictObject({
  status: z.enum(QUESTION_STATUSES),
});
export type UpdateQuestionStatusRequest = z.infer<typeof UpdateQuestionStatusRequestSchema>;

export const QuestionListQuerySchema = z.strictObject({
  status: z.enum(QUESTION_STATUSES).optional(),
  skillDomain: z.enum(SKILL_DOMAINS).optional(),
  questionType: z.string().max(120).optional(),
  knowledgePoint: z.string().max(160).optional(),
  difficulty: z.coerce.number().int().min(1).max(5).optional(),
  keyword: z.string().max(120).optional(),
  sortBy: z.enum(['createdAt', 'accuracy']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  // 逗号分隔的题目 id，组卷页用来补齐已选题目的展示信息
  ids: z.string().max(4000).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type QuestionListQuery = z.infer<typeof QuestionListQuerySchema>;

export const QuestionListResponseSchema = z.strictObject({
  items: z.array(QuestionListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type QuestionListResponse = z.infer<typeof QuestionListResponseSchema>;

export const CreateExamRequestSchema = z.strictObject({
  title: z.string().min(1).max(120),
  sourceLabel: z.string().min(1).max(80).optional(),
});
export type CreateExamRequest = z.infer<typeof CreateExamRequestSchema>;

export const SaveExamRequestSchema = ExamDraftSchema;

export const ExamListResponseSchema = z.strictObject({
  items: z.array(ExamSummarySchema),
});
export type ExamListResponse = z.infer<typeof ExamListResponseSchema>;

export type SaveExamRequest = z.infer<typeof SaveExamRequestSchema>;
export type ExamDetailResponse = z.infer<typeof ExamDetailSchema>;

export const UpdateExamReportSettingsRequestSchema = z.strictObject({
  showResult: z.boolean(),
  showCorrectAnswer: z.boolean(),
  showExplanation: z.boolean(),
});
export type UpdateExamReportSettingsRequest = z.infer<
  typeof UpdateExamReportSettingsRequestSchema
>;

export const RosterImportRequestSchema = z.strictObject({
  usernames: z.array(z.string().min(1).max(64)).min(1).max(500),
});
export type RosterImportRequest = z.infer<typeof RosterImportRequestSchema>;

export const RosterImportResultSchema = z.strictObject({
  added: z.number().int(),
  skipped: z.number().int(),
  notFound: z.array(z.string()),
});
export type RosterImportResult = z.infer<typeof RosterImportResultSchema>;

export const ExamEntryPreviewSchema = z.strictObject({
  examId: z.string(),
  examTitle: z.string(),
  code: z.string(),
  moduleCount: z.number().int(),
  questionCount: z.number().int(),
  totalSec: z.number().int(),
  iAmInRoster: z.boolean(),
  attemptId: z.string().nullable(),
  attemptStatus: z.string().nullable(),
  canJoinNow: z.boolean(),
  joinBlockedReason: z.string().nullable(),
});
export type ExamEntryPreview = z.infer<typeof ExamEntryPreviewSchema>;

export const JoinRequestSchema = z.strictObject({
  code: z.string().min(1).max(12),
});
export type JoinRequest = z.infer<typeof JoinRequestSchema>;

export const JoinResponseSchema = z.strictObject({
  attemptId: z.string(),
  resumed: z.boolean(),
});
export type JoinResponse = z.infer<typeof JoinResponseSchema>;

export const AttemptListItemSchema = z.strictObject({
  attemptId: z.string().nullable(),
  studentId: z.string(),
  username: z.string(),
  displayName: z.string(),
  status: z.string(),
  rawScore: z.number().int().nullable(),
  maxScore: z.number().int().nullable(),
  wrongQuestionCount: z.number().int(),
  analyzedWrongQuestionCount: z.number().int(),
  startedAt: IsoTimeSchema.nullable(),
  submittedAt: IsoTimeSchema.nullable(),
});
export type AttemptListItem = z.infer<typeof AttemptListItemSchema>;

export const AttemptListResponseSchema = z.strictObject({
  items: z.array(AttemptListItemSchema),
});
export type AttemptListResponse = z.infer<typeof AttemptListResponseSchema>;

export const ReportQuestionSchema = z.strictObject({
  questionId: z.string(),
  moduleTitle: z.string(),
  orderIndex: z.number().int(),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema).length(4),
  myChoiceKey: z.enum(CHOICE_KEYS).nullable(),
  correctChoiceKey: z.enum(CHOICE_KEYS).nullable(),
  explanationHtml: z.string().nullable(),
  isCorrect: z.boolean(),
  timeSpentMs: z.number().int().nullable(),
  changeCount: z.number().int(),
  flagged: z.boolean(),
});
export type ReportQuestion = z.infer<typeof ReportQuestionSchema>;

// 学生每次查看某道题的时间段，时间均相对考试开始
export const AttemptQuestionViewSchema = z.strictObject({
  startMs: z.number().int(),
  endMs: z.number().int().nullable(),
});
export type AttemptQuestionView = z.infer<typeof AttemptQuestionViewSchema>;

// 学生每次改答案的记录，atMs 相对考试开始，sinceViewMs 相对本次查看开始，questionElapsedMs 为本题累计停留
export const AttemptQuestionChangeSchema = z.strictObject({
  atMs: z.number().int(),
  fromChoice: z.enum(CHOICE_KEYS).nullable(),
  toChoice: z.enum(CHOICE_KEYS).nullable(),
  sinceViewMs: z.number().int().nullable(),
  questionElapsedMs: z.number().int().min(0),
});
export type AttemptQuestionChange = z.infer<typeof AttemptQuestionChangeSchema>;

// 单题在系统中的作答统计，复盘页底部小板块使用
export const AttemptReviewStatsSchema = z.strictObject({
  accuracy: z.number().nullable(),
  medianTimeMs: z.number().int().nullable(),
});
export type AttemptReviewStats = z.infer<typeof AttemptReviewStatsSchema>;

// 答卷复盘：老师始终拿到正确答案与解析，学生按报告开关裁剪
export const AttemptReviewQuestionSchema = ReportQuestionSchema.extend({
  views: z.array(AttemptQuestionViewSchema),
  changes: z.array(AttemptQuestionChangeSchema),
  skillDomain: z.enum(SKILL_DOMAINS),
  questionType: z.string().nullable(),
  knowledgePoint: z.string().nullable(),
  sourceNote: z.string().nullable(),
  difficulty: z.number().int().min(1).max(5).nullable(),
  stats: AttemptReviewStatsSchema,
  choiceStats: z.array(BankChoiceStatSchema),
  analysisHtml: z.string().nullable(),
});
export type AttemptReviewQuestion = z.infer<typeof AttemptReviewQuestionSchema>;

// 答卷的模块结构，用于按模块折叠展示逐题结果
export const AttemptReviewModuleSchema = z.strictObject({
  moduleId: z.string(),
  title: z.string(),
  sectionTitle: z.string(),
  durationSec: z.number().int(),
  timed: z.boolean(),
  questionIds: z.array(z.string()),
});
export type AttemptReviewModule = z.infer<typeof AttemptReviewModuleSchema>;

export const AttemptReviewSchema = z.strictObject({
  attemptId: z.string(),
  examId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  studentId: z.string(),
  username: z.string(),
  displayName: z.string(),
  status: z.enum(ATTEMPT_STATUSES),
  startedAt: IsoTimeSchema,
  submittedAt: IsoTimeSchema.nullable(),
  rawScore: z.number().int().nullable(),
  maxScore: z.number().int().nullable(),
  totalUsedMs: z.number().int().nullable(),
  published: z.boolean(),
  showResult: z.boolean(),
  showCorrectAnswer: z.boolean(),
  showExplanation: z.boolean(),
  footerText: z.string(),
  modules: z.array(AttemptReviewModuleSchema),
  questions: z.array(AttemptReviewQuestionSchema),
});
export type AttemptReview = z.infer<typeof AttemptReviewSchema>;

// 教师账号只由管理员维护：老师停用、改密、增删都走这一组接口
export const TeacherRoleSchema = z.enum(['TEACHER', 'ADMIN']);

export const TeacherListQuerySchema = z.strictObject({
  keyword: z.string().max(120).optional(),
  status: z.enum(USER_STATUSES).optional(),
  role: TeacherRoleSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type TeacherListQuery = z.infer<typeof TeacherListQuerySchema>;

export const TeacherSchema = z.strictObject({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: TeacherRoleSchema,
  status: z.enum(USER_STATUSES),
  createdAt: IsoTimeSchema,
  lastLoginAt: IsoTimeSchema.nullable(),
});
export type Teacher = z.infer<typeof TeacherSchema>;

export const TeacherListResponseSchema = z.strictObject({
  items: z.array(TeacherSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type TeacherListResponse = z.infer<typeof TeacherListResponseSchema>;

export const CreateTeacherRequestSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(40),
  password: z.string().min(6).max(128),
  role: TeacherRoleSchema.default('TEACHER'),
});
export type CreateTeacherRequest = z.infer<typeof CreateTeacherRequestSchema>;

export const UpdateTeacherRequestSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(40).optional(),
  status: z.enum(USER_STATUSES).optional(),
  role: TeacherRoleSchema.optional(),
  // 只用于重置密码，留空表示不改
  password: z.string().min(6).max(128).optional(),
});
export type UpdateTeacherRequest = z.infer<typeof UpdateTeacherRequestSchema>;

export const DeleteTeacherResponseSchema = z.strictObject({
  id: z.string(),
});
export type DeleteTeacherResponse = z.infer<typeof DeleteTeacherResponseSchema>;

// 管理员首页：只读统计，不触发任何结算
export const AdminOverviewSchema = z.strictObject({
  users: z.strictObject({
    students: z.number().int(),
    teachers: z.number().int(),
    admins: z.number().int(),
    disabled: z.number().int(),
  }),
  questions: z.strictObject({
    total: z.number().int(),
    active: z.number().int(),
    draft: z.number().int(),
    flagged: z.number().int(),
  }),
  exams: z.strictObject({
    total: z.number().int(),
    ready: z.number().int(),
    draft: z.number().int(),
    archived: z.number().int(),
  }),
  attempts: z.strictObject({
    total: z.number().int(),
    inProgress: z.number().int(),
    submitted: z.number().int(),
    today: z.number().int(),
  }),
  recentAttempts: z.array(
    z.strictObject({
      attemptId: z.string(),
      examTitle: z.string(),
      examCode: z.string().nullable(),
      studentName: z.string(),
      status: z.enum(ATTEMPT_STATUSES),
      submittedAt: IsoTimeSchema.nullable(),
      rawScore: z.number().int().nullable(),
      maxScore: z.number().int().nullable(),
    })
  ),
});
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;
