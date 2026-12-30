import {
  AdminOverviewSchema,
  ApiErrorSchema,
  AttemptListResponseSchema,
  AttemptQuestionsResponseSchema,
  AttemptReviewSchema,
  BankExamDetailSchema,
  BankListResponseSchema,
  ClassGroupListResponseSchema,
  ClassGroupSchema,
  ClassMemberListResponseSchema,
  CreateTeacherRequestSchema,
  DeleteClassResponseSchema,
  DeleteExamResponseSchema,
  DeleteTeacherResponseSchema,
  DictionaryLookupResponseSchema,
  EventsAckSchema,
  ExamDetailSchema,
  ExamEntryPreviewSchema,
  ExamListResponseSchema,
  JoinResponseSchema,
  LoginResponseSchema,
  ModuleStateForStudentSchema,
  MyAttemptListResponseSchema,
  ProgressAckSchema,
  PublicUserSchema,
  QuestionListResponseSchema,
  QuestionSchema,
  QuestionTaxonomyResponseSchema,
  RemoveClassMemberResponseSchema,
  RosterImportResultSchema,
  SaveRosterVocabularyEntryResponseSchema,
  SaveWrongPracticeProgressResponseSchema,
  SaveWrongQuestionAnalysisRequestSchema,
  SourceBankListResponseSchema,
  SourceExamDetailSchema,
  StudentListResponseSchema,
  StudentSchema,
  SubmitResultSchema,
  TeacherListResponseSchema,
  TeacherSchema,
  UpdateTeacherRequestSchema,
  VocabularyEntryListResponseSchema,
  VocabularyEntrySchema,
  WrongPracticeResultSchema,
  WrongPracticeSessionSchema,
  WrongQuestionAnalysisSchema,
  WrongQuestionListResponseSchema,
  type AdminOverview,
  type AttemptQuestionsResponse,
  type AttemptReview,
  type BankQuery,
  type ClassGroup,
  type ClassGroupListResponse,
  type ClassMemberListResponse,
  type CreateClassRequest,
  type DeleteClassResponse,
  type EventsAck,
  type ExamDetail,
  type ExamDraft,
  type ExamEntryPreview,
  type JoinResponse,
  type ModuleStateForStudent,
  type ProgressAck,
  type ProgressPayload,
  type QuestionInput,
  type QuestionListQuery,
  type QuestionStatus,
  type ResponseEventBatch,
  type StudentListQuery,
  type SubmitPayload,
  type SubmitResult,
  type CreateTeacherRequest,
  type DeleteTeacherResponse,
  type Teacher,
  type TeacherListQuery,
  type TeacherListResponse,
  type UpdateTeacherRequest,
  type UpdateExamReportSettingsRequest,
  type UpdateStudentRequest,
  type CreateStudentRequest,
  type SaveRosterVocabularyEntryRequest,
  type SaveVocabularyEntryRequest,
  type SaveWrongPracticeProgressRequest,
  type SaveWrongQuestionAnalysisRequest,
  type SubmitWrongPracticeRequest,
  type VocabularyEntryListQuery,
  type WrongQuestionListQuery,
} from '@satmock/contracts';
import type { z } from 'zod';
import { useAuthStore } from './auth-store';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions<T> = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema: z.ZodType<T>;
};

async function request<T>(path: string, options: RequestOptions<T>): Promise<T> {
  const token = useAuthStore.getState().token;
  const response = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  // 服务端在每次已认证请求上签发续期令牌，通过响应头回传
  const renewedToken = response.headers.get('x-access-token');
  if (renewedToken) {
    useAuthStore.getState().setToken(renewedToken);
  }

  const payload: unknown = await response.json();

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError('INTERNAL', `请求失败（HTTP ${response.status}）`, response.status, parsed.error.issues);
    }
    if (response.status === 401 && token) {
      useAuthStore.getState().clear();
    }
    throw new ApiError(parsed.data.code, parsed.data.message, response.status, parsed.data.details);
  }

  return options.schema.parse(payload);
}

function toQueryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const api = {
  login: (username: string, password: string) =>
    request('/auth/login', {
      method: 'POST',
      body: { username, password },
      schema: LoginResponseSchema,
    }),

  me: () => request('/auth/me', { schema: PublicUserSchema }),

  listQuestions: (query: QuestionListQuery) =>
    request(`/questions${toQueryString({ ...query })}`, { schema: QuestionListResponseSchema }),

  getQuestion: (id: string) => request(`/questions/${id}`, { schema: QuestionSchema }),

  questionTaxonomy: () => request('/questions/taxonomy', { schema: QuestionTaxonomyResponseSchema }),

  createQuestion: (input: QuestionInput) =>
    request('/questions', { method: 'POST', body: input, schema: QuestionSchema }),

  updateQuestion: (id: string, input: QuestionInput) =>
    request(`/questions/${id}`, { method: 'PUT', body: input, schema: QuestionSchema }),

  updateQuestionStatus: (id: string, status: QuestionStatus) =>
    request(`/questions/${id}/status`, { method: 'PATCH', body: { status }, schema: QuestionSchema }),

  lookupDictionary: (word: string) =>
    request(`/dictionary${toQueryString({ word })}`, {
      schema: DictionaryLookupResponseSchema,
    }),

  listVocabularyEntries: (query: VocabularyEntryListQuery) =>
    request(`/vocabulary-entries${toQueryString({ ...query })}`, {
      schema: VocabularyEntryListResponseSchema,
    }),

  saveVocabularyEntry: (dto: SaveVocabularyEntryRequest) =>
    request('/vocabulary-entries', {
      method: 'POST',
      body: dto,
      schema: VocabularyEntrySchema,
    }),

  saveRosterVocabularyEntry: (dto: SaveRosterVocabularyEntryRequest) =>
    request('/vocabulary-entries/roster', {
      method: 'POST',
      body: dto,
      schema: SaveRosterVocabularyEntryResponseSchema,
    }),

  listExams: (archived = false, keyword = '') =>
    request(
      `/exams${toQueryString({ archived: archived ? 1 : undefined, keyword: keyword || undefined })}`,
      { schema: ExamListResponseSchema }
    ),

  listBank: (query: BankQuery) =>
    request(`/exams/bank${toQueryString({ ...query })}`, { schema: BankListResponseSchema }),

  getBankDetail: (id: string) => request(`/exams/${id}/bank`, { schema: BankExamDetailSchema }),

  listSourceBank: (keyword?: string) =>
    request(`/exams/bank/source${toQueryString({ keyword: keyword?.trim() || undefined })}`, {
      schema: SourceBankListResponseSchema,
    }),

  getSourceBankDetail: (id: string) =>
    request(`/exams/bank/source/${id}`, { schema: SourceExamDetailSchema }),

  getExam: (id: string) => request(`/exams/${id}`, { schema: ExamDetailSchema }),

  archiveExam: (id: string) =>
    request(`/exams/${id}/archive`, { method: 'POST', schema: ExamDetailSchema }),

  restoreExam: (id: string) =>
    request(`/exams/${id}/restore`, { method: 'POST', schema: ExamDetailSchema }),

  deleteExam: (id: string) =>
    request(`/exams/${id}`, { method: 'DELETE', schema: DeleteExamResponseSchema }),

  createExam: (title: string) =>
    request('/exams', { method: 'POST', body: { title }, schema: ExamDetailSchema }),

  saveExam: (id: string, draft: ExamDraft) =>
    request(`/exams/${id}`, { method: 'PUT', body: draft, schema: ExamDetailSchema }),

  readyExam: (id: string) => request(`/exams/${id}/ready`, { method: 'POST', schema: ExamDetailSchema }),

  updateExamReportSettings: (id: string, dto: UpdateExamReportSettingsRequest) =>
    request(`/exams/${id}/report-settings`, { method: 'PATCH', body: dto, schema: ExamDetailSchema }),

  publishExamReport: (id: string) =>
    request(`/exams/${id}/publish-report`, { method: 'POST', schema: ExamDetailSchema }),

  importRoster: (id: string, usernames: string[]) =>
    request(`/exams/${id}/roster`, {
      method: 'POST',
      body: { usernames },
      schema: RosterImportResultSchema,
    }),

  removeRosterStudent: (id: string, studentId: string): Promise<ExamDetail> =>
    request(`/exams/${id}/roster/${studentId}`, {
      method: 'DELETE',
      schema: ExamDetailSchema,
    }),

  listExamAttempts: (id: string) =>
    request(`/exams/${id}/attempts`, { schema: AttemptListResponseSchema }),

  listStudents: (query: StudentListQuery) =>
    request(`/students${toQueryString({ ...query })}`, { schema: StudentListResponseSchema }),

  createStudent: (dto: CreateStudentRequest) =>
    request('/students', { method: 'POST', body: dto, schema: StudentSchema }),

  updateStudent: (id: string, dto: UpdateStudentRequest) =>
    request(`/students/${id}`, { method: 'PATCH', body: dto, schema: StudentSchema }),

  adminOverview: (): Promise<AdminOverview> =>
    request('/admin/overview', { schema: AdminOverviewSchema }),

  listTeachers: (query: TeacherListQuery): Promise<TeacherListResponse> =>
    request(`/teachers${toQueryString({ ...query })}`, { schema: TeacherListResponseSchema }),

  createTeacher: (dto: CreateTeacherRequest): Promise<Teacher> =>
    request('/teachers', { method: 'POST', body: dto, schema: TeacherSchema }),

  updateTeacher: (id: string, dto: UpdateTeacherRequest): Promise<Teacher> =>
    request(`/teachers/${id}`, { method: 'PATCH', body: dto, schema: TeacherSchema }),

  deleteTeacher: (id: string): Promise<DeleteTeacherResponse> =>
    request(`/teachers/${id}`, { method: 'DELETE', schema: DeleteTeacherResponseSchema }),

  listClasses: (keyword?: string): Promise<ClassGroupListResponse> =>
    request(`/classes${toQueryString({ keyword: keyword || undefined })}`, {
      schema: ClassGroupListResponseSchema,
    }),

  createClass: (dto: CreateClassRequest): Promise<ClassGroup> =>
    request('/classes', { method: 'POST', body: dto, schema: ClassGroupSchema }),

  renameClass: (id: string, dto: CreateClassRequest): Promise<ClassGroup> =>
    request(`/classes/${id}`, { method: 'PATCH', body: dto, schema: ClassGroupSchema }),

  deleteClass: (id: string): Promise<DeleteClassResponse> =>
    request(`/classes/${id}`, { method: 'DELETE', schema: DeleteClassResponseSchema }),

  listClassMembers: (id: string, keyword?: string): Promise<ClassMemberListResponse> =>
    request(`/classes/${id}/members${toQueryString({ keyword: keyword || undefined })}`, {
      schema: ClassMemberListResponseSchema,
    }),

  addClassMembers: (id: string, studentIds: string[]): Promise<ClassMemberListResponse> =>
    request(`/classes/${id}/members`, {
      method: 'POST',
      body: { studentIds },
      schema: ClassMemberListResponseSchema,
    }),

  removeClassMember: (id: string, studentId: string) =>
    request(`/classes/${id}/members/${studentId}`, {
      method: 'DELETE',
      schema: RemoveClassMemberResponseSchema,
    }),

  setExamClasses: (id: string, classIds: string[]): Promise<ExamDetail> =>
    request(`/exams/${id}/classes`, {
      method: 'PUT',
      body: { classIds },
      schema: ExamDetailSchema,
    }),

  listMyAttempts: () => request('/attempts/mine', { schema: MyAttemptListResponseSchema }),

  getAttemptReview: (attemptId: string): Promise<AttemptReview> =>
    request(`/attempts/${attemptId}`, { schema: AttemptReviewSchema }),

  getStudentReview: (attemptId: string): Promise<AttemptReview> =>
    request(`/attempts/${attemptId}/review`, { schema: AttemptReviewSchema }),

  listWrongQuestions: (query: WrongQuestionListQuery) =>
    request(`/wrong-questions${toQueryString({ ...query })}`, {
      schema: WrongQuestionListResponseSchema,
    }),

  getWrongQuestionAnalysis: (attemptId: string, questionId: string) =>
    request(`/wrong-questions/${attemptId}/${questionId}/analysis`, {
      schema: WrongQuestionAnalysisSchema,
    }),

  saveWrongQuestionAnalysis: (
    attemptId: string,
    questionId: string,
    dto: SaveWrongQuestionAnalysisRequest
  ) =>
    request(`/wrong-questions/${attemptId}/${questionId}/analysis`, {
      method: 'PUT',
      body: dto,
      schema: WrongQuestionAnalysisSchema,
    }),

  startWrongPractice: (sourceAttemptId: string) =>
    request('/wrong-question-practices', {
      method: 'POST',
      body: { sourceAttemptId },
      schema: WrongPracticeSessionSchema,
    }),

  getWrongPractice: (practiceId: string) =>
    request(`/wrong-question-practices/${practiceId}`, {
      schema: WrongPracticeSessionSchema,
    }),

  saveWrongPracticeProgress: (
    practiceId: string,
    dto: SaveWrongPracticeProgressRequest
  ) =>
    request(`/wrong-question-practices/${practiceId}/progress`, {
      method: 'PUT',
      body: dto,
      schema: SaveWrongPracticeProgressResponseSchema,
    }),

  submitWrongPractice: (practiceId: string, dto: SubmitWrongPracticeRequest) =>
    request(`/wrong-question-practices/${practiceId}/submit`, {
      method: 'POST',
      body: dto,
      schema: WrongPracticeResultSchema,
    }),

  getWrongPracticeResult: (practiceId: string) =>
    request(`/wrong-question-practices/${practiceId}/result`, {
      schema: WrongPracticeResultSchema,
    }),

  previewExam: (code: string) =>
    request(`/student/exam/${encodeURIComponent(code)}`, { schema: ExamEntryPreviewSchema }),

  joinExam: (code: string) =>
    request('/student/join', { method: 'POST', body: { code }, schema: JoinResponseSchema }),

  getAttemptQuestions: (attemptId: string): Promise<AttemptQuestionsResponse> =>
    request(`/attempts/${attemptId}/questions`, { schema: AttemptQuestionsResponseSchema }),

  startModule: (attemptId: string, moduleId: string): Promise<ModuleStateForStudent> =>
    request(`/attempts/${attemptId}/modules/${moduleId}/start`, {
      method: 'POST',
      schema: ModuleStateForStudentSchema,
    }),

  saveProgress: (attemptId: string, payload: ProgressPayload): Promise<ProgressAck> =>
    request(`/attempts/${attemptId}/progress`, {
      method: 'PUT',
      body: payload,
      schema: ProgressAckSchema,
    }),

  sendEvents: (attemptId: string, payload: ResponseEventBatch): Promise<EventsAck> =>
    request(`/attempts/${attemptId}/events`, {
      method: 'POST',
      body: payload,
      schema: EventsAckSchema,
    }),

  pauseAttempt: async (id: string, token?: string): Promise<void> => {
    const authToken = token ?? useAuthStore.getState().token;
    await fetch(`/api/attempts/${id}/pause`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      keepalive: true,
    });
  },

  submitAttempt: (payload: SubmitPayload): Promise<SubmitResult> =>
    request(`/attempts/${payload.attemptId}/submit`, {
      method: 'POST',
      body: payload,
      schema: SubmitResultSchema,
    }),
};
