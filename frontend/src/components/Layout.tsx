import React, { useState } from 'react';
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Button,
  Tooltip,
} from 'antd';
import {
  HomeOutlined,
  FileTextOutlined,
  MessageOutlined,
  UserOutlined,
  SettingOutlined,
  LogoutOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  AreaChartOutlined,
  BookOutlined,
  ShoppingOutlined,
  MoonOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { useThemeStore } from '../store/theme';

const { Sider, Content, Header } = Layout;

const menuItems = [
  { key: '/dashboard', icon: <HomeOutlined />, label: '仪表盘', roles: ['admin'] },
  { key: '/requirements', icon: <FileTextOutlined />, label: '需求管理', roles: ['admin', 'design_leader', 'designer'] },
  { key: '/my-requirements', icon: <FileTextOutlined />, label: '我的需求', roles: ['requester'] },
  { key: '/submit-requirement', icon: <ThunderboltOutlined />, label: '提交新需求', roles: ['requester', 'admin'] },
  { key: '/kanban', icon: <UnorderedListOutlined />, label: '任务看板', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/chat', icon: <MessageOutlined />, label: 'AI 对话', roles: ['requester', 'designer', 'design_leader', 'admin'] },
  { key: '/competitors', icon: <AreaChartOutlined />, label: '竞品库', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/assets', icon: <ShoppingOutlined />, label: '资产库', roles: ['designer', 'design_leader', 'admin'] },
  { key: '/users', icon: <UserOutlined />, label: '用户管理', roles: ['admin'] },
];

const AppLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { mode, toggleMode } = useThemeStore();
  const [collapsed, setCollapsed] = useState(false);
  const isDark = mode === 'dark';

  const filteredItems = menuItems.filter(item => item.roles.includes(user?.role || ''));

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

  return (
    <Layout className="min-h-screen bg-[#f5f5f7]">
      <Sider
        trigger={null}
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        width={240}
        collapsedWidth={72}
        className="glass-sidebar !border-r !border-[rgba(0,0,0,0.04)]"
        style={{ position: 'fixed', height: '100vh', left: 0, top: 0, zIndex: 50 }}
      >
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="flex items-center h-14 px-5 border-b border-[rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#1d1d1f] flex items-center justify-center">
                <BookOutlined className="text-white text-sm" />
              </div>
              {!collapsed && (
                <span className="text-[15px] font-semibold text-[#1d1d1f]">
                  DesignOS
                </span>
              )}
            </div>
          </div>

          {/* Navigation */}
          <div className="flex-1 py-3 px-2.5 overflow-y-auto">
            <Menu
              mode="inline"
              selectedKeys={[location.pathname]}
              onClick={({ key }) => navigate(key)}
              className="!bg-transparent !border-none"
              items={filteredItems.map(item => ({
                key: item.key,
                icon: (
                  <span className={`flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200 ${
                    location.pathname === item.key
                      ? 'text-[#4c1d95]'
                      : 'text-[#aeaeb2]'
                  }`}>
                    {item.icon}
                  </span>
                ),
                label: (
                  <span className={`font-medium text-[13px] transition-colors ${
                    location.pathname === item.key
                      ? 'text-[#1d1d1f]'
                      : 'text-[#6e6e73]'
                  }`}>
                    {item.label}
                  </span>
                ),
                className: `!rounded-xl !mb-0.5 !px-2 !py-1 !h-auto !leading-none transition-all duration-200 ${
                  location.pathname === item.key
                    ? '!bg-[#4c1d95]/8'
                    : 'hover:!bg-[rgba(0,0,0,0.03)]'
                }`,
              }))}
            />
          </div>

          {/* User Profile */}
          <div className="px-3 py-3 border-t border-[rgba(0,0,0,0.04)]">
            <Dropdown
              menu={{ items: userMenuItems, onClick: handleUserMenuClick }}
              placement="topRight"
              arrow
            >
              <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[rgba(0,0,0,0.03)] transition-colors cursor-pointer">
                <Avatar
                  size={32}
                  icon={<UserOutlined />}
                  className="!bg-[#4c1d95] !text-white"
                  style={{ fontSize: 14 }}
                />
                {!collapsed && (
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[#1d1d1f] truncate leading-tight">
                      {user?.displayName || user?.username}
                    </div>
                    <div className="text-[11px] text-[#aeaeb2] capitalize leading-tight">
                      {user?.role}
                    </div>
                  </div>
                )}
              </div>
            </Dropdown>
          </div>
        </div>
      </Sider>

      <Layout style={{ marginLeft: collapsed ? 72 : 240 }} className="transition-all duration-300">
        <Header className="glass-header !border-b !border-[rgba(0,0,0,0.04)] sticky top-0 z-40 flex items-center justify-between px-8 h-12">
          <span className="text-[13px] font-semibold text-[#1d1d1f]">
            {filteredItems.find(item => item.key === location.pathname)?.label || 'DesignOS'}
          </span>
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
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#4c1d95]/8">
              <div className="w-1.5 h-1.5 rounded-full bg-[#4c1d95] animate-pulse" />
              <span className="text-[11px] font-medium text-[#4c1d95]">AI 就绪</span>
            </div>
          </div>
        </Header>

        <Content className="p-6 min-h-[calc(100vh-48px)]">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
};

export default AppLayout;
