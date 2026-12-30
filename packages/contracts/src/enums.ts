export const ROLES = ['STUDENT', 'TEACHER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const QUESTION_TYPES = ['SINGLE_CHOICE', 'SPR'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_STATUSES = ['DRAFT', 'ACTIVE', 'FLAGGED', 'RETIRED'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const EXAM_STATUSES = ['DRAFT', 'READY'] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

export const ATTEMPT_STATUSES = ['IN_PROGRESS', 'SUBMITTED', 'VOID'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const WRONG_PRACTICE_STATUSES = ['IN_PROGRESS', 'SUBMITTED'] as const;
export type WrongPracticeStatus = (typeof WRONG_PRACTICE_STATUSES)[number];

export const MY_ATTEMPT_STATUSES = ['IN_PROGRESS', 'SUBMITTED', 'REVIEWED', 'VOID'] as const;
export type MyAttemptStatus = (typeof MY_ATTEMPT_STATUSES)[number];

export const MODULE_STATES = ['PENDING', 'ACTIVE', 'SUBMITTED', 'LOCKED'] as const;
export type ModuleState = (typeof MODULE_STATES)[number];

export const RESPONSE_EVENT_TYPES = [
  'module_start',
  'question_view',
  'answer_change',
  'flag_toggle',
  'module_submit',
  'attempt_submit',
  'attempt_leave',
] as const;
export type ResponseEventType = (typeof RESPONSE_EVENT_TYPES)[number];

export const CHOICE_KEYS = ['A', 'B', 'C', 'D'] as const;
export type ChoiceKey = (typeof CHOICE_KEYS)[number];

export const SKILL_DOMAINS = [
  'RW_INFORMATION_AND_IDEAS',
  'RW_CRAFT_AND_STRUCTURE',
  'RW_EXPRESSION_OF_IDEAS',
  'RW_STANDARD_ENGLISH_CONVENTIONS',
  'MATH_ALGEBRA',
  'MATH_ADVANCED_MATH',
  'MATH_PROBLEM_SOLVING_AND_DATA_ANALYSIS',
  'MATH_GEOMETRY_AND_TRIGONOMETRY',
] as const;
export type SkillDomain = (typeof SKILL_DOMAINS)[number];

export const SKILL_DOMAIN_LABELS: Record<SkillDomain, string> = {
  RW_INFORMATION_AND_IDEAS: 'Information and Ideas',
  RW_CRAFT_AND_STRUCTURE: 'Craft and Structure',
  RW_EXPRESSION_OF_IDEAS: 'Expression of Ideas',
  RW_STANDARD_ENGLISH_CONVENTIONS: 'Standard English Conventions',
  MATH_ALGEBRA: 'Algebra',
  MATH_ADVANCED_MATH: 'Advanced Math',
  MATH_PROBLEM_SOLVING_AND_DATA_ANALYSIS: 'Problem-Solving and Data Analysis',
  MATH_GEOMETRY_AND_TRIGONOMETRY: 'Geometry and Trigonometry',
};

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'ROLE_FORBIDDEN',
  'NOT_FOUND',
  'NOT_IN_ROSTER',
  'ALREADY_SUBMITTED',
  'ATTEMPT_VOIDED',
  'EXAM_NOT_READY',
  'EXAM_ARCHIVED',
  'EXAM_HAS_ATTEMPTS',
  'MODULE_CLOSED',
  'MODULE_ORDER_VIOLATION',
  'RATE_LIMITED',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
