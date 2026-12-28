import { prisma } from '@satmock/db';

async function main() {
  const missing = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Question"
    WHERE "questionNo" IS NULL OR "questionNo" = ''
    ORDER BY "createdAt" ASC, "id" ASC
  `;
  if (missing.length === 0) {
    console.log('没有缺失题号的题目');
    return;
  }
  for (const row of missing) {
    await prisma.$executeRaw`
      UPDATE "Question"
      SET "questionNo" = 'S' || lpad(nextval('question_question_no_seq')::text, 5, '0')
      WHERE "id" = ${row.id}
    `;
  }
  console.log(`已为 ${missing.length} 道题目补充题号`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
