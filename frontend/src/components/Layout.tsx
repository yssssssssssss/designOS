import React from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Menu, Avatar, Dropdown, Badge } from 'antd';
import {
  DashboardOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  MessageOutlined,
  TeamOutlined,
  LogoutOutlined,
  UserOutlined,
  PlusOutlined,
  UnorderedListOutlined,
  ShopOutlined,
  BoxPlotOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '../store/auth';

const { Header, Sider, Content } = Layout;

const AppLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, clearAuth, isRequester, isAdmin, isDesignLeader } = useAuthStore();

  const getMenuItems = () => {
    if (isRequester()) {
      return [
        { key: '/my-requirements', icon: <UnorderedListOutlined />, label: '我的需求' },
        { key: '/submit-requirement', icon: <PlusOutlined />, label: '提交新需求' },
      ];
    }
    const items: any[] = [
      { key: '/requirements', icon: <FileTextOutlined />, label: '需求管理' },
      { key: '/kanban', icon: <AppstoreOutlined />, label: '看板视图' },
      { key: '/chat', icon: <MessageOutlined />, label: 'AI助手' },
    ];
    // 资源库入口（所有设计师角色可见）
    items.push({
      key: 'resources',
      icon: <BoxPlotOutlined />,
      label: '资源库',
      children: [
        { key: '/competitors', icon: <ShopOutlined />, label: '竞品库' },
        { key: '/assets', icon: <BoxPlotOutlined />, label: '设计资产' },
      ],
    });
    if (isAdmin()) {
      items.push({ key: '/users', icon: <TeamOutlined />, label: '用户管理' });
      items.unshift({ key: '/dashboard', icon: <DashboardOutlined />, label: '数据概览' });
    }
    if (isDesignLeader()) {
      items.unshift({ key: '/dashboard', icon: <DashboardOutlined />, label: '数据概览' });
    }
    return items;
  };

  const menuItems = getMenuItems();

  const handleLogout = () => {
    clearAuth();
    navigate('/login');
  };

  const userMenuItems = [
    { key: 'profile', label: user?.displayName, disabled: true },
    { key: 'divider', type: 'divider' as const },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: handleLogout },
  ];

  return (
    <Layout className="min-h-screen bg-surface-secondary">
      <Sider
        theme="light"
        width={220}
        className="fixed left-0 top-0 h-full z-50 shadow-lg"
        style={{ background: '#fff' }}
      >
        {/* Logo */}
        <div className="h-16 flex items-center px-5 border-b border-gray-100">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center mr-3">
            <span className="text-white font-bold text-sm">D</span>
          </div>
          <h1 className="text-lg font-bold text-gray-800 tracking-tight">DesignOS</h1>
        </div>

        {/* Menu */}
        <div className="py-4 px-3">
          <p className="text-xs font-medium text-gray-400 px-3 mb-2 uppercase tracking-wider">
            {isRequester() ? '需求方' : '工作台'}
          </p>
          <Menu
            mode="inline"
            selectedKeys={[location.pathname]}
            items={menuItems}
            onClick={({ key }) => navigate(key)}
            className="border-r-0 bg-transparent"
            style={{ borderRight: 'none' }}
          />
        </div>

        {/* Bottom info */}
        <div className="absolute bottom-0 left-0 right-0 p-4 border-t border-gray-100">
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <Badge status="success" />
            <span>系统运行正常</span>
          </div>
        </div>
      </Sider>

      <Layout style={{ marginLeft: 220 }}>
        <Header className="bg-white flex items-center justify-between px-6 sticky top-0 z-40 border-b border-gray-100 h-14">
          <div className="text-sm text-gray-500">
            {/* Breadcrumb could go here */}
          </div>
          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
            <div className="flex items-center gap-3 cursor-pointer hover:bg-gray-50 px-3 py-1.5 rounded-lg transition-colors">
              <Avatar
                size="small"
                icon={<UserOutlined />}
                src={user?.avatarUrl}
                className="bg-primary-100 text-primary"
              />
              <div className="flex flex-col">
                <span className="text-sm font-medium text-gray-700 leading-none">{user?.displayName}</span>
                <span className="text-xs text-gray-400 mt-0.5">{user?.role === 'requester' ? '产品经理' : user?.role === 'design_leader' ? '设计Leader' : user?.role === 'designer' ? '设计师' : '管理员'}</span>
              </div>
            </div>
          </Dropdown>
        </Header>
        <Content className="p-6 min-h-[calc(100vh-56px)]">
          <div className="max-w-6xl mx-auto">
            <Outlet />
          </div>
        </Content>
      </Layout>
    </Layout>
  );
};

export default AppLayout;
