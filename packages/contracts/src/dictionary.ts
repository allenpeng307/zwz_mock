import { z } from 'zod';

// 查词服务只接受单个单词，首尾空白会先被去掉，中间不能含空白
export const DictionaryLookupQuerySchema = z.strictObject({
  word: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((value) => !/\s/.test(value), '一次只能查询一个单词'),
});
export type DictionaryLookupQuery = z.infer<typeof DictionaryLookupQuerySchema>;

export const DictionaryEntrySchema = z.strictObject({
  word: z.string(),
  phonetic: z.string().nullable(),
  definitions: z.array(z.string()),
});
export type DictionaryEntry = z.infer<typeof DictionaryEntrySchema>;

export const DictionaryLookupResponseSchema = z.strictObject({
  word: DictionaryEntrySchema,
  // 原词没有 prototype 字段时与 word 相同，表示原词本身就是基本形式
  prototype: DictionaryEntrySchema,
});
export type DictionaryLookupResponse = z.infer<typeof DictionaryLookupResponseSchema>;
