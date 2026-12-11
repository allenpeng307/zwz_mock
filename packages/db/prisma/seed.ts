import { prisma } from '../src/client';
import { buildDemoExam, ensureBaseUsers, ensureBoundaryQuestions, DEMO_PASSWORD } from '../src/seed-helpers';

async function main() {
  const users = await ensureBaseUsers();
  const boundary = await ensureBoundaryQuestions();
  const demo = await buildDemoExam();

  const counts = {
    users: await prisma.user.count(),
    questions: await prisma.question.count(),
    exams: await prisma.exam.count(),
    roster: await prisma.examRoster.count(),
  };

  console.log('账号：', users.map((u) => `${u.username}(${u.role})`).join(', '));
  console.log('统一密码：', DEMO_PASSWORD);
  console.log('边界题：', boundary.length, '道');
  console.log('演示卷：', demo.examTitle, `${demo.questionCount} 题 / ${demo.durationSec} 秒`);
  console.log('演示卷短码：', demo.code);
  console.log('应考名单：', demo.rosterCount, '人');
  console.log('表内数量：', JSON.stringify(counts));
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    await prisma.$disconnect();
    throw error;
  });
