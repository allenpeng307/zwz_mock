import { z } from 'zod';
import { USER_STATUSES } from './enums';

const IsoTimeSchema = z.string();

// 班级组：老师维护成员名单，套题可以直接挂班级作为应考名单的一部分
export const ClassGroupSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  memberCount: z.number().int(),
  createdAt: IsoTimeSchema,
  updatedAt: IsoTimeSchema,
});
export type ClassGroup = z.infer<typeof ClassGroupSchema>;

export const ClassGroupListResponseSchema = z.strictObject({
  items: z.array(ClassGroupSchema),
});
export type ClassGroupListResponse = z.infer<typeof ClassGroupListResponseSchema>;

export const ClassListQuerySchema = z.strictObject({
  keyword: z.string().max(120).optional(),
});
export type ClassListQuery = z.infer<typeof ClassListQuerySchema>;

export const CreateClassRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
});
export type CreateClassRequest = z.infer<typeof CreateClassRequestSchema>;

export const UpdateClassRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
});
export type UpdateClassRequest = z.infer<typeof UpdateClassRequestSchema>;

export const DeleteClassResponseSchema = z.strictObject({
  id: z.string(),
});
export type DeleteClassResponse = z.infer<typeof DeleteClassResponseSchema>;

export const ClassMemberSchema = z.strictObject({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  status: z.enum(USER_STATUSES),
});
export type ClassMember = z.infer<typeof ClassMemberSchema>;

export const ClassMemberListResponseSchema = z.strictObject({
  items: z.array(ClassMemberSchema),
});
export type ClassMemberListResponse = z.infer<typeof ClassMemberListResponseSchema>;

export const AddClassMembersRequestSchema = z.strictObject({
  studentIds: z.array(z.string().min(1)).min(1).max(500),
});
export type AddClassMembersRequest = z.infer<typeof AddClassMembersRequestSchema>;

export const RemoveClassMemberResponseSchema = z.strictObject({
  classId: z.string(),
  studentId: z.string(),
});
export type RemoveClassMemberResponse = z.infer<typeof RemoveClassMemberResponseSchema>;

// 套题详情里展示已挂上的班级
export const ExamClassRefSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  memberCount: z.number().int(),
});
export type ExamClassRef = z.infer<typeof ExamClassRefSchema>;

export const SetExamClassesRequestSchema = z.strictObject({
  classIds: z.array(z.string().min(1)).max(200),
});
export type SetExamClassesRequest = z.infer<typeof SetExamClassesRequestSchema>;
