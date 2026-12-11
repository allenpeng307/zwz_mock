import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './components/AdminLayout';
import { RequireAuth } from './components/RequireAuth';
import { RequireRole } from './components/RequireRole';
import { StudentLayout } from './components/StudentLayout';
import { AttemptReviewPage } from './pages/admin/AttemptReviewPage';
import { ExamEditPage } from './pages/admin/ExamEditPage';
import { ExamListPage } from './pages/admin/ExamListPage';
import { LoginPage } from './pages/admin/LoginPage';
import { QuestionBankPage } from './pages/admin/QuestionBankPage';
import { QuestionEditPage } from './pages/admin/QuestionEditPage';
import { StudentManagePage } from './pages/admin/StudentManagePage';
import { AttemptPage } from './pages/student/AttemptPage';
import { AttemptReportPage } from './pages/student/AttemptReportPage';
import { ExamEntryPage } from './pages/student/ExamEntryPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/admin/login" element={<LoginPage />} />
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
        <Route path="attempts/:id" element={<AttemptPage />} />
        <Route path="attempts/:id/report" element={<AttemptReportPage />} />
      </Route>
      <Route
        path="/admin"
        element={
          <RequireAuth loginPath="/admin/login">
            <RequireRole roles={['TEACHER', 'ADMIN']} fallbackPath="/student">
              <AdminLayout />
            </RequireRole>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/admin/questions" replace />} />
        <Route path="questions" element={<QuestionBankPage />} />
        <Route path="questions/:id" element={<QuestionEditPage />} />
        <Route path="exams" element={<ExamListPage />} />
        <Route path="exams/:id" element={<ExamEditPage />} />
        <Route path="students" element={<StudentManagePage />} />
      </Route>
      {/* 答卷复盘在新窗口独立打开，不带后台侧边栏 */}
      <Route
        path="/admin/attempts/:attemptId/review"
        element={
          <RequireAuth loginPath="/admin/login">
            <RequireRole roles={['TEACHER', 'ADMIN']} fallbackPath="/student">
              <AttemptReviewPage />
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
