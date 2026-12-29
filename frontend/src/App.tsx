import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import DailyMissionHall from './pages/student/DailyMissionHall';
import LoginPage from './pages/LoginPage';
import AdminDashboard from './pages/admin/AdminDashboard';
import { lazy, Suspense, useEffect } from 'react';

import ErrorBoundary from './components/ErrorBoundary';
import { GlobalTimerWidget } from './components/GlobalTimerWidget';
import { SaveStatusBanner } from './components/SaveStatusBanner';
import { signOutDevice, useFamilyRole, wasSignedIn } from './lib/familyAuth';

const StudentApp = lazy(() => import('./pages/student/StudentApp'));
const HistoryStoryHall = lazy(() => import('./pages/student/HistoryStoryHall'));

function App() {
  const role = useFamilyRole();
  const checking = <p role="status" style={{ padding: 24 }}>正在确认登录状态…</p>;

  useEffect(() => {
    // 旧版的本机标记谁都能伪造，已作废
    localStorage.removeItem('leon_admin_auth');
  }, []);

  // 没登录：任何网址都只显示登录页，不加载学习内容
  const signedIn = role === 'child' || role === 'parent' || (role === 'loading' && wasSignedIn());

  return (
    <ErrorBoundary>
      <Router>
        {!signedIn ? (
          role === 'loading' ? checking : <LoginPage currentRole={role} />
        ) : (
          <>
            <SaveStatusBanner />
            <Routes>
              {/* Frontend Learning App: Daily Mission Dashboard is now Home */}
              <Route path="/" element={<DailyMissionHall />} />
              <Route path="/mission" element={<Navigate to="/" replace />} />
              <Route path="/practice" element={
                <Suspense fallback={<p role="status" style={{ padding: 24 }}>正在打开每日刷题训练中心…</p>}>
                  <StudentApp />
                </Suspense>
              } />
              <Route path="/history" element={
                <Suspense fallback={<p role="status">正在打开故事书架…</p>}>
                  <HistoryStoryHall />
                </Suspense>
              } />

              {/* Independent Admin Backend */}
              <Route path="/admin" element={
                role === 'loading' ? checking :
                role === 'parent' ?
                <Navigate to="/admin/dashboard" replace /> :
                <LoginPage currentRole={role} />
              } />
          
              <Route path="/admin/dashboard/*" element={
                role === 'loading' ? checking :
                role === 'parent' ?
                <AdminDashboard onLogout={() => void signOutDevice()} /> :
                <Navigate to="/admin" replace />
              } />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <GlobalTimerWidget />
          </>
        )}
      </Router>
    </ErrorBoundary>
  );
}

export default App;
