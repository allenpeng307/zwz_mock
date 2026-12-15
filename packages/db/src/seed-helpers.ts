import sanitizeHtml from 'sanitize-html';
import type { SkillDomain } from '@satmock/contracts';
import { prisma } from './client';
import { hashPassword } from './password';

export const DEMO_PASSWORD = 'demo1234';
export const DEMO_EXAM_TITLE = 'MVP 演示卷';
export const DEMO_EXAM_CODE = 'EXAM27';

export function toPlainText(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
}

type BaseUser = {
  username: string;
  displayName: string;
  role: 'STUDENT' | 'TEACHER' | 'ADMIN';
};

const BASE_USERS: BaseUser[] = [
  { username: 'admin', displayName: '系统管理员', role: 'ADMIN' },
  { username: 'teacher', displayName: '演示老师', role: 'TEACHER' },
  { username: 'stu01', displayName: '学生一号', role: 'STUDENT' },
  { username: 'stu02', displayName: '学生二号', role: 'STUDENT' },
];

export async function ensureBaseUsers() {
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const users = [];
  for (const user of BASE_USERS) {
    const record = await prisma.user.upsert({
      where: { username: user.username },
      update: {},
      create: {
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        passwordHash,
        status: 'ACTIVE',
        mustChangePassword: false,
      },
    });
    users.push(record);
  }
  return users;
}

type BoundaryQuestion = {
  externalId: string;
  passageHtml: string;
  stemHtml: string;
  choices: { key: 'A' | 'B' | 'C' | 'D'; html: string }[];
  correct: 'A' | 'B' | 'C' | 'D';
  explanationHtml: string;
  skillDomain: SkillDomain;
  questionType: string;
  knowledgePoint: string | null;
};

const BOUNDARY_QUESTIONS: BoundaryQuestion[] = [
  {
    externalId: 'boundary:long-passage',
    passageHtml:
      '<p>The deep-sea anglerfish occupies a niche that seems borrowed from fiction. In water more than a thousand meters deep, sunlight is entirely absent, and most of the animals that live there produce some form of light. The anglerfish takes this further: a modified fin ray rises above its head and ends in a small, glowing bulb. In the surrounding darkness, that bulb is the only visible object for meters in any direction. Smaller fish are drawn toward it, and the anglerfish closes its jaws before the prey understands what it has approached.</p>' +
      '<p>Researchers have found that the bulbs of some species house colonies of bacteria, and that the fish cannot manufacture light on its own. Deprived of those bacteria, the bulb goes dark. The relationship, then, is not a matter of the fish simply _____ its surroundings; it depends on a partnership the fish does not fully control.</p>',
    stemHtml: 'Which choice completes the text with the most logical and precise word or phrase?',
    choices: [
      { key: 'A', html: 'resembling' },
      { key: 'B', html: 'illuminating' },
      { key: 'C', html: 'escaping' },
      { key: 'D', html: 'predicting' },
    ],
    correct: 'B',
    explanationHtml:
      '<p>The blank describes what the fish would be doing to its surroundings if the light were its own. Because the light comes from bacteria rather than from the fish, the fish cannot be said to be lighting its surroundings by itself.</p>',
    skillDomain: 'RW_CRAFT_AND_STRUCTURE',
    questionType: 'Words in Context',
    knowledgePoint: 'Precise Word Meanings',
  },
  {
    externalId: 'boundary:html-entities',
    passageHtml:
      '<p>Water is often called the universal solvent, but its behavior at low temperatures is unusual. As water cools below 4 degrees Celsius, it begins to expand; by the time it freezes, its molecules have arranged themselves into a lattice that occupies more space than the liquid did. This is why ice floats.</p>' +
      '<p>The lattice is built around hydrogen bonds, each of which holds an H<sub>2</sub>O molecule at arm&rsquo;s length from its neighbors, _____ the density of the solid below that of the liquid.</p>',
    stemHtml: 'Which choice completes the text so that it conforms to the conventions of Standard English?',
    choices: [
      { key: 'A', html: 'keeping' },
      { key: 'B', html: 'keeps' },
      { key: 'C', html: 'kept' },
      { key: 'D', html: 'to keep &amp; to hold' },
    ],
    correct: 'A',
    explanationHtml:
      '<p>The underlined portion is part of a non-finite clause describing the effect of the hydrogen bonds. A participle is required, and the subject of that clause is the bonds, so the participle has no independent subject of its own.</p>',
    skillDomain: 'RW_STANDARD_ENGLISH_CONVENTIONS',
    questionType: 'Form, Structure, and Sense',
    knowledgePoint: 'Subject-Verb Agreement',
  },
  {
    externalId: 'boundary:long-choices',
    passageHtml:
      '<p>A team of researchers released 20,000 honeybees into a chamber and trained them to detect a specific odor. Bees that had learned the odor extended their proboscises toward a feeder; bees that had not did not. The team then repeated the procedure with four odors and found that the trained bees responded correctly in nearly every trial, including trials in which the target odor was presented alongside two unfamiliar odors. The researchers concluded that the bees&rsquo; performance was consistent enough to be used as a screening method.</p>',
    stemHtml: 'Which choice best describes the function of the last sentence in the text?',
    choices: [
      { key: 'A', html: 'It presents the hypothesis that the researchers set out to test before the trials began.' },
      { key: 'B', html: 'It questions the reliability of the procedures that the earlier sentences describe.' },
      { key: 'C', html: 'It explains how the chamber was constructed for the experiment described above.' },
      {
        key: 'D',
        html: 'It states the conclusion that the researchers drew from the results they had obtained, and it presents a practical application for the behavior that the experiment documented.',
      },
    ],
    correct: 'D',
    explanationHtml:
      '<p>The final sentence reports what the team concluded from the four-odor trials and names a use for the behavior, so it functions as a concluding statement of findings.</p>',
    skillDomain: 'RW_INFORMATION_AND_IDEAS',
    questionType: 'Central Ideas and Details',
    knowledgePoint: 'Main Ideas',
  },
];

export async function ensureBoundaryQuestions() {
  const teacher = await prisma.user.findUniqueOrThrow({ where: { username: 'teacher' } });
  const created = [];
  for (const item of BOUNDARY_QUESTIONS) {
    const record = await prisma.question.upsert({
      where: { externalId: item.externalId },
      update: {},
      create: {
        externalId: item.externalId,
        type: 'SINGLE_CHOICE',
        status: 'ACTIVE',
        passageHtml: item.passageHtml,
        passagePlain: toPlainText(item.passageHtml),
        stemHtml: item.stemHtml,
        stemPlain: toPlainText(item.stemHtml),
        choices: item.choices,
        answerKey: { type: 'single_choice', correct: item.correct },
        explanationHtml: item.explanationHtml,
        skillDomain: item.skillDomain,
        questionType: item.questionType,
        knowledgePoint: item.knowledgePoint,
        sourceNote: 'AI 原创，用于验证界面边界',
        createdById: teacher.id,
      },
    });
    created.push(record);
  }
  return created;
}

export async function buildDemoExam() {
  const teacher = await prisma.user.findUniqueOrThrow({ where: { username: 'teacher' } });
  const students = await prisma.user.findMany({
    where: { role: 'STUDENT' },
    orderBy: { username: 'asc' },
  });

  const questions = await prisma.question.findMany({
    where: { status: 'ACTIVE' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  if (questions.length === 0) {
    throw new Error('题库中没有 ACTIVE 状态的题目，无法组卷');
  }

  const existing = await prisma.exam.findFirst({ where: { title: DEMO_EXAM_TITLE } });
  if (existing) {
    await prisma.attempt.deleteMany({ where: { examId: existing.id } });
    await prisma.exam.delete({ where: { id: existing.id } });
  }

  const durationSec = questions.length * 60;
  const now = new Date();

  const exam = await prisma.exam.create({
    data: {
      title: DEMO_EXAM_TITLE,
      sourceLabel: '高阶模拟题库 A',
      status: 'READY',
      code: DEMO_EXAM_CODE,
      publishedAt: now,
      showResult: true,
      showCorrectAnswer: true,
      showExplanation: true,
      createdById: teacher.id,
      roster: {
        create: students.map((student) => ({ studentId: student.id })),
      },
      sections: {
        create: [
          {
            title: 'Reading & Writing',
            orderIndex: 1,
            modules: {
              create: [
                {
                  title: 'Module 1',
                  orderIndex: 1,
                  durationSec,
                  allowReview: true,
                  questions: {
                    create: questions.map((question, index) => ({
                      questionId: question.id,
                      orderIndex: index + 1,
                    })),
                  },
                },
              ],
            },
          },
        ],
      },
    },
  });

  return {
    examId: exam.id,
    examTitle: exam.title,
    questionCount: questions.length,
    durationSec,
    code: exam.code,
    rosterCount: students.length,
  };
}
