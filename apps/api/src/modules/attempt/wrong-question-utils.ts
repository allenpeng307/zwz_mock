import type { AttemptSnapshot, SnapshotQuestion } from '@satmock/contracts';
import { flattenSnapshotQuestions } from './attempt-report';

export function wrongQuestionIdsOf(
  snapshot: AttemptSnapshot,
  answerByQuestion: Map<string, string | null>
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of flattenSnapshotQuestions(snapshot)) {
    if (seen.has(item.questionId)) continue;
    seen.add(item.questionId);
    const question = snapshot.questions[item.questionId];
    if (!question) {
      throw new Error(`答卷快照缺少题目 ${item.questionId}`);
    }
    const myChoice = answerByQuestion.get(item.questionId) ?? null;
    if (myChoice === question.correct) continue;
    ids.push(item.questionId);
  }
  return ids;
}

export function buildWrongPracticeSnapshot(
  source: AttemptSnapshot,
  questionIds: string[]
): AttemptSnapshot {
  const questions: Record<string, SnapshotQuestion> = {};
  for (const questionId of questionIds) {
    const question = source.questions[questionId];
    if (!question) {
      throw new Error(`答卷快照缺少题目 ${questionId}`);
    }
    questions[questionId] = question;
  }
  return {
    schemaVersion: 1,
    pauseOnExit: false,
    sections: [
      {
        id: 'wrong-practice-section',
        title: '错题重做',
        orderIndex: 1,
        modules: [
          {
            id: 'wrong-practice-module',
            title: '错题练习',
            orderIndex: 1,
            durationSec: 0,
            allowReview: true,
            timed: false,
            questionIds: [...questionIds],
          },
        ],
      },
    ],
    questions,
  };
}
