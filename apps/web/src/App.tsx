import { Spin } from 'antd';
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './components/AdminLayout';
import { RequireAuth } from './components/RequireAuth';
import { RequireRole } from './components/RequireRole';
import { StudentLayout } from './components/StudentLayout';
import { useAuthStore } from './lib/auth-store';
import { LoginPage } from './pages/admin/LoginPage';

const AdminHomePage = lazy(() =>
  import('./pages/admin/AdminHomePage').then((module) => ({ default: module.AdminHomePage }))
);
const TeacherManagePage = lazy(() =>
  import('./pages/admin/TeacherManagePage').then((module) => ({
    default: module.TeacherManagePage,
  }))
);
const ClassesPage = lazy(() =>
  import('./pages/admin/ClassesPage').then((module) => ({ default: module.ClassesPage }))
);

// 后台页面与学生答题页按路由拆包，学生只下载自己那几页，避免首屏背上整个后台
const AttemptBluebookPage = lazy(() =>
  import('./pages/student/AttemptBluebookPage').then((module) => ({
    default: module.AttemptBluebookPage,
  }))
);
const AttemptReportPage = lazy(() =>
  import('./pages/student/AttemptReportPage').then((module) => ({ default: module.AttemptReportPage }))
);
const ExamEntryPage = lazy(() =>
  import('./pages/student/ExamEntryPage').then((module) => ({ default: module.ExamEntryPage }))
);
const WrongQuestionListPage = lazy(() =>
  import('./pages/student/WrongQuestionListPage').then((module) => ({
    default: module.WrongQuestionListPage,
  }))
);
const WrongQuestionAnalysisPage = lazy(() =>
  import('./pages/student/WrongQuestionAnalysisPage').then((module) => ({
    default: module.WrongQuestionAnalysisPage,
  }))
);
const VocabularyBookPage = lazy(() =>
  import('./pages/student/VocabularyBookPage').then((module) => ({
    default: module.VocabularyBookPage,
  }))
);
const WrongPracticePage = lazy(() =>
  import('./pages/student/WrongPracticePage').then((module) => ({
    default: module.WrongPracticePage,
  }))
);
const WrongPracticeResultPage = lazy(() =>
  import('./pages/student/WrongPracticeResultPage').then((module) => ({
    default: module.WrongPracticeResultPage,
  }))
);
const AttemptReviewPage = lazy(() =>
  import('./pages/admin/AttemptReviewPage').then((module) => ({ default: module.AttemptReviewPage }))
);
const ExamEditPage = lazy(() =>
  import('./pages/admin/ExamEditPage').then((module) => ({ default: module.ExamEditPage }))
);
const ExamListPage = lazy(() =>
  import('./pages/admin/ExamListPage').then((module) => ({ default: module.ExamListPage }))
);
const QuestionBankPage = lazy(() =>
  import('./pages/admin/QuestionBankPage').then((module) => ({ default: module.QuestionBankPage }))
);
const QuestionEditPage = lazy(() =>
  import('./pages/admin/QuestionEditPage').then((module) => ({ default: module.QuestionEditPage }))
);
const StudentManagePage = lazy(() =>
  import('./pages/admin/StudentManagePage').then((module) => ({ default: module.StudentManagePage }))
);

function PageFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Spin tip="正在加载页面" size="large">
        <div className="h-16 w-40" />
      </Spin>
    </div>
  );
}

function AdminEntry() {
  const role = useAuthStore((state) => state.user?.role);
  return <Navigate to={role === 'ADMIN' ? '/admin/dashboard' : '/admin/questions'} replace />;
}

export default function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin/login" element={<Navigate to="/login" replace />} />
        <Route
          path="/student"
          element={
            <RequireAuth loginPath="/login">
              <RequireRole roles={['STUDENT']} fallbackPath="/admin/questions">
                <StudentLayout />
              </RequireRole>
            </RequireAuth>
          }
        >
          <Route index element={<ExamEntryPage />} />
          <Route path="attempts/:id" element={<AttemptBluebookPage />} />
          <Route path="attempts/:id/report" element={<AttemptReportPage />} />
          <Route path="wrong-questions" element={<WrongQuestionListPage />} />
          <Route
            path="wrong-questions/:attemptId/:questionId"
            element={<WrongQuestionAnalysisPage />}
          />
          <Route path="vocabulary" element={<VocabularyBookPage />} />
          <Route path="wrong-practices/:id" element={<WrongPracticePage />} />
          <Route path="wrong-practices/:id/result" element={<WrongPracticeResultPage />} />
        </Route>
        <Route
          path="/admin"
          element={
            <RequireAuth loginPath="/login">
              <RequireRole roles={['TEACHER', 'ADMIN']} fallbackPath="/student">
                <AdminLayout />
              </RequireRole>
            </RequireAuth>
          }
        >
          <Route index element={<AdminEntry />} />
          <Route
            path="dashboard"
            element={
              <RequireRole roles={['ADMIN']} fallbackPath="/admin/questions">
                <AdminHomePage />
              </RequireRole>
            }
          />
          <Route
            path="teachers"
            element={
              <RequireRole roles={['ADMIN']} fallbackPath="/admin/questions">
                <TeacherManagePage />
              </RequireRole>
            }
          />
          <Route path="questions" element={<QuestionBankPage />} />
          <Route
            path="questions/:id"
            element={
              <RequireRole roles={['ADMIN']} fallbackPath="/admin/questions">
                <QuestionEditPage />
              </RequireRole>
            }
          />
          <Route path="exams" element={<ExamListPage />} />
          <Route path="exams/:id" element={<ExamEditPage />} />
          <Route path="students" element={<StudentManagePage />} />
          <Route path="classes" element={<ClassesPage />} />
        </Route>
        {/* 答卷复盘在新窗口独立打开，不带后台侧边栏 */}
        <Route
          path="/admin/attempts/:attemptId/review"
          element={
            <RequireAuth loginPath="/login">
              <RequireRole roles={['TEACHER', 'ADMIN']} fallbackPath="/student">
                <AttemptReviewPage />
              </RequireRole>
            </RequireAuth>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  );
}
