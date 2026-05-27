import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import AppLayout from './components/Layout';
import { useAuthStore } from './store/auth';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Requirements = lazy(() => import('./pages/Requirements'));
const MyRequirements = lazy(() => import('./pages/MyRequirements'));
const SubmitRequirement = lazy(() => import('./pages/SubmitRequirement'));
const RequirementDetail = lazy(() => import('./pages/RequirementDetail'));
const Kanban = lazy(() => import('./pages/Kanban'));
const AIChat = lazy(() => import('./pages/AIChat'));
const Users = lazy(() => import('./pages/Users'));
const CompetitorLibrary = lazy(() => import('./pages/CompetitorLibrary'));
const DesignAssetLibrary = lazy(() => import('./pages/DesignAssetLibrary'));

const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuthStore();
  return token ? <>{children}</> : <Navigate to="/login" replace />;
};

const DefaultRedirect: React.FC = () => {
  const { isRequester } = useAuthStore();
  if (isRequester()) {
    return <Navigate to="/my-requirements" replace />;
  }
  return <Navigate to="/requirements" replace />;
};

const App: React.FC = () => {
  return (
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#1677ff' } }}>
      <Suspense fallback={<div className="flex items-center justify-center h-screen">加载中...</div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<PrivateRoute><AppLayout /></PrivateRoute>}>
            <Route index element={<DefaultRedirect />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="requirements" element={<Requirements />} />
            <Route path="requirements/:id" element={<RequirementDetail />} />
            <Route path="my-requirements" element={<MyRequirements />} />
            <Route path="submit-requirement" element={<SubmitRequirement />} />
            <Route path="kanban" element={<Kanban />} />
            <Route path="chat/:requirementId?" element={<AIChat />} />
            <Route path="users" element={<Users />} />
            <Route path="competitors" element={<CompetitorLibrary />} />
            <Route path="assets" element={<DesignAssetLibrary />} />
          </Route>
        </Routes>
      </Suspense>
    </ConfigProvider>
  );
};

export default App;
