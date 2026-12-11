import { randomInt } from 'node:crypto';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';

// Crockford Base32：去掉 I、L、O、U，避免手抄短码时混淆
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 6;

export function normalizeExamCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}

export async function allocateExamCode(prisma: PrismaService): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let code = '';
    for (let index = 0; index < CODE_LENGTH; index += 1) {
      code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    }
    const existing = await prisma.client.exam.findUnique({
      where: { code },
      select: { id: true },
    });
    if (!existing) return code;
  }
  throw new ApiException('INTERNAL', '短码生成失败，请重试', 500);
}
