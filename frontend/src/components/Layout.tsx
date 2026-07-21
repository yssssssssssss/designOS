import React, { useState } from 'react';
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Button,
  Drawer,
  Tooltip,
} from 'antd';
import {
  HomeOutlined,
  FileTextOutlined,
  UserOutlined,
  SettingOutlined,
  LogoutOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  AreaChartOutlined,
  AudioOutlined,
  BookOutlined,
  AppstoreOutlined,
  ShoppingOutlined,
  MoonOutlined,
  MenuOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  ProjectOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { useThemeStore } from '../store/theme';
import { useMediaQuery } from '../hooks/useMediaQuery';
import api from '../utils/api';

const { Sider, Content, Header } = Layout;

const menuItems = [
  { key: '/projects', icon: <ProjectOutlined />, label: '项目', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/dashboard', icon: <HomeOutlined />, label: '仪表盘', roles: ['admin', 'design_leader'] },
  { key: '/requirements', icon: <FileTextOutlined />, label: '需求管理', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/requirement-definitions', icon: <BookOutlined />, label: '需求定义', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/skills', icon: <AppstoreOutlined />, label: 'Skill 管理', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/meetings', icon: <AudioOutlined />, label: '会议', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/my-requirements', icon: <FileTextOutlined />, label: '我的需求', roles: ['requester'] },
  { key: '/submit-requirement', icon: <ThunderboltOutlined />, label: '提交新需求', roles: ['requester', 'admin'] },
  { key: '/kanban', icon: <UnorderedListOutlined />, label: '任务看板', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/competitors', icon: <AreaChartOutlined />, label: '竞品库', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/assets', icon: <ShoppingOutlined />, label: '资产库', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/users', icon: <UserOutlined />, label: '用户管理', roles: ['admin'] },
];

type LayoutProject = {
  id: string;
  name: string;
  stage: 'before_design' | 'designing' | 'after_design';
  requirement_count: number;
};

const projectStageLabels: Record<LayoutProject['stage'], string> = {
  before_design: '设计前',
  designing: '设计中',
  after_design: '设计后',
};

const AppLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { mode, toggleMode, sidebarHidden, toggleSidebar } = useThemeStore();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 767px)');
  const isDark = mode === 'dark';
  const isProjectsPage = location.pathname === '/projects';
  const selectedProjectId = new URLSearchParams(location.search).get('projectId');
  const showSider = !isMobile && !sidebarHidden;

  const filteredItems = menuItems.filter(item => item.roles.includes(user?.role || ''));

  const { data: projectsResponse } = useQuery({
    queryKey: ['layout-design-projects'],
    queryFn: async () => {
      const res = await api.get('/design-projects', { params: { page: 1, limit: 8 } });
      return res.data;
    },
    enabled: isProjectsPage && Boolean(user && ['admin', 'design_leader', 'designer'].includes(user.role)),
  });

  const layoutProjects: LayoutProject[] = projectsResponse?.data || [];

  const userMenuItems = [
    { key: 'profile', icon: <UserOutlined />, label: '个人资料' },
    { key: 'settings', icon: <SettingOutlined />, label: '设置' },
    { type: 'divider' as const },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
  ];

  const handleUserMenuClick = ({ key }: { key: string }) => {
    if (key === 'logout') {
      logout();
      navigate('/login');
    }
  };

  const handleNavigate = (key: string) => {
    navigate(key);
    setMobileNavOpen(false);
  };

  const renderMenu = () => (
    <Menu
      mode="inline"
      selectedKeys={[filteredItems.find(item => location.pathname === item.key || location.pathname.startsWith(`${item.key}/`))?.key || location.pathname]}
      onClick={({ key }) => handleNavigate(key)}
      className="!bg-transparent !border-none"
      items={filteredItems.map(item => ({
        key: item.key,
        icon: (
          <span className={`flex items-center justify-center w-7 h-7 rounded-lg transition-colors duration-200 ${
            (location.pathname === item.key || location.pathname.startsWith(`${item.key}/`))
              ? 'text-[var(--color-text)]'
              : 'text-[var(--color-text-tertiary)]'
          }`}>
            {item.icon}
          </span>
        ),
        label: (
          <span className={`font-medium text-[13px] transition-colors ${
            (location.pathname === item.key || location.pathname.startsWith(`${item.key}/`))
              ? 'text-[var(--color-text)]'
              : 'text-[var(--color-text-secondary)]'
          }`}>
            {item.label}
          </span>
        ),
        className: `!rounded-xl !mb-0.5 !px-2 !py-1 !h-auto !leading-none transition-colors duration-200 ${
          (location.pathname === item.key || location.pathname.startsWith(`${item.key}/`))
            ? '!bg-[var(--color-surface-muted)]'
            : 'hover:!bg-[var(--color-surface-muted)]'
        }`,
      }))}
    />
  );

  const renderProjectShortcuts = () => {
    if (!isProjectsPage || collapsed) return null;

    return (
      <div className="mt-4 border-t border-[var(--color-border)] pt-4">
        <div className="mb-2 px-2 text-[11px] font-semibold text-[var(--color-text-tertiary)]">
          最近项目
        </div>
        <div className="space-y-1">
          {layoutProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-3 text-[12px] text-[var(--color-text-secondary)]">
              暂无项目
            </div>
          ) : (
            layoutProjects.map((project) => {
              const active = project.id === selectedProjectId || (!selectedProjectId && project.id === layoutProjects[0]?.id);
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => navigate(`/projects?projectId=${project.id}`)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                    active ? 'bg-[var(--color-surface-muted)]' : 'hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">{project.name}</div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--color-text-secondary)]">
                    <span>{projectStageLabels[project.stage]}</span>
                    <span>{project.requirement_count} 需求</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          block
          onClick={() => navigate('/projects?createProject=1')}
          className="btn-primary !mt-3 !h-9 !px-3 !text-[13px]"
        >
          新建项目
        </Button>
      </div>
    );
  };

  const renderBrand = (compact = collapsed) => (
    <div className="flex items-center gap-2.5">
      <div className="w-8 h-8 rounded-lg bg-[var(--color-action)] flex items-center justify-center">
        <BookOutlined className="text-[var(--color-action-contrast)] text-sm" />
      </div>
      {!compact && (
        <span className="text-[15px] font-semibold text-[var(--color-text)]">
          DesignOS
        </span>
      )}
    </div>
  );

  const renderUserProfile = (compact = collapsed) => (
    <Dropdown
      menu={{ items: userMenuItems, onClick: handleUserMenuClick }}
      placement="topRight"
      arrow
    >
      <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer">
        <Avatar
          size={32}
          icon={<UserOutlined />}
          className="!bg-[var(--color-surface-muted)] !text-[var(--color-text-secondary)]"
          style={{ fontSize: 14 }}
        />
        {!compact && (
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-[var(--color-text)] truncate leading-tight">
              {user?.displayName || user?.username}
            </div>
            <div className="text-[11px] text-[var(--color-text-tertiary)] capitalize leading-tight">
              {user?.role}
            </div>
          </div>
        )}
      </div>
    </Dropdown>
  );

  return (
    <Layout className="min-h-screen bg-[var(--color-bg)]">
      {showSider && (
        <Sider
          trigger={null}
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          width={240}
          collapsedWidth={72}
          className="glass-sidebar !border-r !border-[var(--color-border)]"
          style={{ position: 'fixed', height: '100vh', left: 0, top: 0, zIndex: 50 }}
        >
          <div className="flex flex-col h-full">
            <div className="flex items-center h-14 px-5 border-b border-[var(--color-border)]">
              {renderBrand()}
            </div>

            <div className="flex-1 py-3 px-2.5 overflow-y-auto">
              {renderMenu()}
              {renderProjectShortcuts()}
            </div>

            <div className="px-3 py-3 border-t border-[var(--color-border)]">
              {renderUserProfile(collapsed)}
            </div>
          </div>
        </Sider>
      )}

      <Drawer
        placement="left"
        width={280}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        className="md:hidden"
        styles={{ body: { padding: 0 } }}
      >
        <div className="flex flex-col h-full bg-[var(--color-surface)]">
          <div className="flex items-center h-14 px-5 border-b border-[var(--color-border)]">
            {renderBrand(false)}
          </div>
          <div className="flex-1 py-3 px-2.5 overflow-y-auto">
            {renderMenu()}
          </div>
          <div className="px-3 py-3 border-t border-[var(--color-border)]">
            {renderUserProfile(false)}
          </div>
        </div>
      </Drawer>

      <Layout style={{ marginLeft: showSider ? (collapsed ? 72 : 240) : 0 }} className="transition-[margin-left] duration-300">
        <Header className="glass-header !border-b !border-[var(--color-border)] sticky top-0 z-40 flex items-center justify-between px-4 md:px-8 h-12">
          <div className="flex items-center gap-2 min-w-0">
            {isMobile ? (
              <Button
                type="text"
                shape="circle"
                aria-label="打开导航菜单"
                icon={<MenuOutlined />}
                onClick={() => setMobileNavOpen(true)}
                className="!w-8 !h-8 !min-w-8 !rounded-full !text-[var(--color-text-secondary)] hover:!text-[var(--color-accent)] hover:!bg-[var(--color-accent-soft)]"
              />
            ) : (
              <Tooltip title={sidebarHidden ? '展开侧边栏' : '隐藏侧边栏'}>
                <Button
                  type="text"
                  shape="circle"
                  aria-label={sidebarHidden ? '展开侧边栏' : '隐藏侧边栏'}
                  icon={sidebarHidden ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={toggleSidebar}
                  className="!w-8 !h-8 !min-w-8 !rounded-full !text-[var(--color-text-secondary)] hover:!text-[var(--color-accent)] hover:!bg-[var(--color-accent-soft)]"
                />
              </Tooltip>
            )}
            <span className="text-[13px] font-semibold text-[var(--color-text)] truncate">
              {filteredItems.find(item => location.pathname === item.key || location.pathname.startsWith(`${item.key}/`))?.label || 'DesignOS'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Tooltip title={isDark ? '切换浅色模式' : '切换黑暗模式'}>
              <Button
                type="text"
                shape="circle"
                aria-label={isDark ? '切换浅色模式' : '切换黑暗模式'}
                icon={isDark ? <SunOutlined /> : <MoonOutlined />}
                onClick={toggleMode}
                className="!w-8 !h-8 !min-w-8 !rounded-full !text-[var(--color-text-secondary)] hover:!text-[var(--color-accent)] hover:!bg-[var(--color-accent-soft)]"
              />
            </Tooltip>
            <div className="hidden sm:inline-flex ai-pill">
              <span className="ai-pill-dot animate-pulse" />
              <span>AI 就绪</span>
            </div>
          </div>
        </Header>

        <Content className={`${isProjectsPage ? 'h-[calc(100vh-48px)] overflow-hidden' : 'min-h-[calc(100vh-48px)]'} p-4 md:p-6`}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
};

export default AppLayout;
