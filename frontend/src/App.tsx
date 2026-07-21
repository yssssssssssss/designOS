import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import AppLayout from './components/Layout';
import { useAuthStore } from './store/auth';
import { useThemeStore } from './store/theme';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const DesignProjects = lazy(() => import('./pages/DesignProjects'));
const DesignProjectWorkspace = lazy(() => import('./pages/DesignProjectWorkspace'));
const ProjectPersonaToolEntry = lazy(() => import('./pages/ProjectPersonaToolEntry'));
const ProjectAestheticToolEntry = lazy(() => import('./pages/ProjectAestheticToolEntry'));
const ProjectVisionToolEntry = lazy(() => import('./pages/ProjectVisionToolEntry'));
const ProjectExperienceToolEntry = lazy(() => import('./pages/ProjectExperienceToolEntry'));
const ProjectToolRunList = lazy(() => import('./pages/ProjectToolRunList'));
const ProjectToolRunResult = lazy(() => import('./pages/ProjectToolRunResult'));
const ProjectMemoryManager = lazy(() => import('./pages/ProjectMemoryManager'));
const ProjectAgentActivity = lazy(() => import('./pages/ProjectAgentActivity'));
const ProjectSourceCenter = lazy(() => import('./pages/ProjectSourceCenter'));
const Requirements = lazy(() => import('./pages/Requirements'));
const MyRequirements = lazy(() => import('./pages/MyRequirements'));
const SubmitRequirement = lazy(() => import('./pages/SubmitRequirement'));
const RequirementDetail = lazy(() => import('./pages/RequirementDetail'));
const Kanban = lazy(() => import('./pages/Kanban'));
const AIChat = lazy(() => import('./pages/AIChat'));
const Users = lazy(() => import('./pages/Users'));
const CompetitorLibrary = lazy(() => import('./pages/CompetitorLibrary'));
const DesignAssetLibrary = lazy(() => import('./pages/DesignAssetLibrary'));
const RequirementDefinitions = lazy(() => import('./pages/RequirementDefinitions'));
const Skills = lazy(() => import('./pages/Skills'));
const Meetings = lazy(() => import('./pages/Meetings'));
const MeetingWorkspace = lazy(() => import('./pages/MeetingWorkspace'));
const MeetingCopilotLab = lazy(() => import('./pages/MeetingCopilotLab'));

const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuthStore();
  return token ? <>{children}</> : <Navigate to="/login" replace />;
};

const MeetingRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuthStore();
  return user && ['admin', 'design_leader', 'designer'].includes(user.role)
    ? <>{children}</>
    : <Navigate to="/my-requirements" replace />;
};

const DefaultRedirect: React.FC = () => {
  const { isRequester } = useAuthStore();
  if (isRequester()) {
    return <Navigate to="/my-requirements" replace />;
  }
  return <Navigate to="/projects" replace />;
};

const App: React.FC = () => {
  const { mode } = useThemeStore();
  const isDark = mode === 'dark';

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);

  const colors = {
    accent: isDark ? '#b6b3ff' : '#5e5ce6',
    accentHover: isDark ? '#c8c6ff' : '#4f46d9',
    bg: isDark ? '#101010' : '#f5f5f7',
    surface: isDark ? '#1c1c1e' : '#ffffff',
    surfaceElevated: isDark ? '#242426' : '#fbfbfd',
    surfaceMuted: isDark ? '#2c2c2e' : '#f5f5f7',
    text: isDark ? '#f5f5f7' : '#1d1d1f',
    textSecondary: isDark ? '#c7c7cc' : '#6e6e73',
    border: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
    borderSecondary: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.04)',
    action: isDark ? '#2c2c2e' : '#1d1d1f',
    actionHover: isDark ? '#3a3a3c' : '#333336',
    actionContrast: '#ffffff',
    shadow: isDark ? '0 18px 60px rgba(0,0,0,0.30)' : '0 1px 2px rgba(0,0,0,0.04), 0 8px 24px rgba(0,0,0,0.04)',
    shadowSecondary: isDark ? '0 24px 80px rgba(0,0,0,0.42)' : '0 2px 8px rgba(0,0,0,0.06), 0 14px 36px rgba(0,0,0,0.07)',
  };

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: colors.accent,
          colorSuccess: '#34c759',
          colorWarning: '#ff9f0a',
          colorError: '#ff3b30',
          colorInfo: colors.accent,
          borderRadius: 12,
          borderRadiusLG: 16,
          borderRadiusSM: 8,
          borderRadiusXS: 4,
          fontFamily: '"SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans SC", sans-serif',
          fontSize: 14,
          fontSizeLG: 16,
          controlHeight: 40,
          controlHeightLG: 48,
          controlHeightSM: 32,
          colorBgContainer: colors.surface,
          colorBgElevated: colors.surfaceElevated,
          colorBgLayout: colors.bg,
          colorText: colors.text,
          colorTextSecondary: colors.textSecondary,
          colorBorder: colors.border,
          colorBorderSecondary: colors.borderSecondary,
          boxShadow: colors.shadow,
          boxShadowSecondary: colors.shadowSecondary,
        },
        components: {
          Button: {
            borderRadius: 980,
            controlHeight: 40,
            controlHeightLG: 48,
            controlHeightSM: 32,
            paddingInline: 20,
            paddingInlineLG: 28,
            paddingInlineSM: 14,
            defaultBg: colors.surface,
            defaultColor: colors.text,
            defaultBorderColor: colors.border,
            primaryColor: colors.actionContrast,
            colorPrimary: colors.action,
            colorPrimaryHover: colors.actionHover,
          },
          Card: {
            borderRadius: 16,
            boxShadow: colors.shadow,
            boxShadowSecondary: colors.shadowSecondary,
          },
          Input: {
            borderRadius: 12,
            controlHeight: 44,
            controlHeightLG: 52,
          },
          Select: {
            borderRadius: 12,
            controlHeight: 44,
          },
          Modal: {
            borderRadius: 20,
            boxShadow: colors.shadowSecondary,
          },
          Table: {
            borderRadius: 16,
          },
          Menu: {
            borderRadius: 10,
          },
          Tag: {
            borderRadius: 9999,
          },
          Badge: {
            borderRadius: 9999,
          },
        },
      }}
    >
      <Suspense fallback={
        <div className="flex items-center justify-center h-screen bg-[var(--color-bg)]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-6 h-6 rounded-full border-2 border-[var(--color-text)] border-t-transparent animate-spin" />
            <span className="text-xs text-[var(--color-text-secondary)] font-medium">加载中...</span>
          </div>
        </div>
      }>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<PrivateRoute><AppLayout /></PrivateRoute>}>
            <Route index element={<DefaultRedirect />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="projects" element={<DesignProjects />} />
            <Route path="projects/:projectId" element={<DesignProjectWorkspace />} />
            <Route path="projects/:projectId/tools/persona/new" element={<ProjectPersonaToolEntry />} />
            <Route path="projects/:projectId/tools/aesthetic/new" element={<ProjectAestheticToolEntry />} />
            <Route path="projects/:projectId/tools/vision/new" element={<ProjectVisionToolEntry />} />
            <Route path="projects/:projectId/tools/experience/new" element={<ProjectExperienceToolEntry />} />
            <Route path="projects/:projectId/tools/runs" element={<ProjectToolRunList />} />
            <Route path="projects/:projectId/tools/runs/:runId" element={<ProjectToolRunResult />} />
            <Route path="projects/:projectId/memories" element={<ProjectMemoryManager />} />
            <Route path="projects/:projectId/agent-activity" element={<ProjectAgentActivity />} />
            <Route path="projects/:projectId/sources" element={<ProjectSourceCenter />} />
            <Route path="requirements" element={<Requirements />} />
            <Route path="requirements/:id" element={<RequirementDetail />} />
            <Route path="my-requirements" element={<MyRequirements />} />
            <Route path="submit-requirement" element={<SubmitRequirement />} />
            <Route path="kanban" element={<Kanban />} />
            <Route path="chat/:requirementId?" element={<AIChat />} />
            <Route path="users" element={<Users />} />
            <Route path="competitors" element={<CompetitorLibrary />} />
            <Route path="assets" element={<DesignAssetLibrary />} />
            <Route path="requirement-definitions" element={<RequirementDefinitions />} />
            <Route path="skills" element={<Skills />} />
            <Route path="meetings" element={<MeetingRoute><Meetings /></MeetingRoute>} />
            <Route path="meetings/:meetingId" element={<MeetingRoute><MeetingWorkspace /></MeetingRoute>} />
            <Route path="meeting-copilot-lab" element={<MeetingRoute><MeetingCopilotLab /></MeetingRoute>} />
          </Route>
        </Routes>
      </Suspense>
    </ConfigProvider>
  );
};

export default App;
