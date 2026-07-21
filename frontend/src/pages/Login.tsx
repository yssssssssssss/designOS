import React, { useEffect, useState } from 'react';
import { Button, Input, Form, message, Tooltip } from 'antd';
import { UserOutlined, LockOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';
import { useThemeStore } from '../store/theme';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();
  const { mode, toggleMode } = useThemeStore();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const isDark = mode === 'dark';

  useEffect(() => {
    form.setFieldsValue({ username: '', password: '' });
  }, [form]);

  const handleLogin = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      const res = await api.post('/auth/login', values);
      const { token, user } = res.data.data;
      setAuth(token, user);
      message.success('欢迎回来');
      navigate('/');
    } catch (err: any) {
      message.error(err.response?.data?.error || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center relative overflow-hidden">
      <Tooltip title={isDark ? '切换浅色模式' : '切换黑暗模式'}>
        <Button
          type="text"
          shape="circle"
          aria-label={isDark ? '切换浅色模式' : '切换黑暗模式'}
          icon={isDark ? <SunOutlined /> : <MoonOutlined />}
          onClick={toggleMode}
          className="absolute right-6 top-6 z-20 !w-9 !h-9 !min-w-9 !rounded-full !text-[var(--color-text-secondary)] hover:!text-[var(--color-accent)] hover:!bg-[var(--color-accent-soft)]"
        />
      </Tooltip>

      {/* 背景装饰 — Apple 风格柔和渐变球 */}
      <div className="absolute top-[-20%] right-[-10%] w-[800px] h-[800px] rounded-full bg-gradient-to-br from-[#4c1d95]/8 to-[#58a6ff]/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-15%] left-[-10%] w-[600px] h-[600px] rounded-full bg-gradient-to-tr from-[#a371f7]/6 to-[#4c1d95]/4 blur-[100px] pointer-events-none" />
      <div className="absolute top-[40%] left-[30%] w-[400px] h-[400px] rounded-full bg-gradient-to-br from-[#ff9f0a]/4 to-transparent blur-[80px] pointer-events-none" />

      <div className="relative z-10 w-full max-w-[380px] px-6">
        {/* Logo */}
        <div className="flex flex-col items-center mb-10">
          <div className="w-14 h-14 rounded-2xl bg-[#1d1d1f] flex items-center justify-center mb-5 shadow-elevated">
            <span className="text-white text-xl font-bold">D</span>
          </div>
          <h1 className="text-[28px] font-semibold text-[#1d1d1f] mb-1">
            DesignOS
          </h1>
          <p className="text-[13px] text-[#6e6e73]">AI 驱动的设计需求管理平台</p>
        </div>

        {/* Card */}
        <div className="bg-white/80 backdrop-blur-[40px] rounded-2xl shadow-card p-7 border border-[rgba(255,255,255,0.6)]">
          <Form
            form={form}
            onFinish={handleLogin}
            layout="vertical"
            requiredMark={false}
            initialValues={{ username: '', password: '' }}
            autoComplete="off"
          >
            <Form.Item
              name="username"
              rules={[{ required: true, message: '请输入用户名' }]}
              label={<span className="text-[13px] font-medium text-[#1d1d1f]">用户名</span>}
            >
              <Input
                prefix={<UserOutlined className="text-[#aeaeb2] mr-2" />}
                placeholder="请输入用户名"
                autoComplete="off"
                size="large"
                className="!rounded-xl !h-11 !bg-[#f5f5f7] !border-transparent !text-sm hover:!bg-[#ebebed] focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all"
              />
            </Form.Item>

            <Form.Item
              name="password"
              rules={[{ required: true, message: '请输入密码' }]}
              label={<span className="text-[13px] font-medium text-[#1d1d1f]">密码</span>}
            >
              <Input.Password
                prefix={<LockOutlined className="text-[#aeaeb2] mr-2" />}
                placeholder="请输入密码"
                autoComplete="new-password"
                size="large"
                className="!rounded-xl !h-11 !bg-[#f5f5f7] !border-transparent !text-sm hover:!bg-[#ebebed] focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all"
              />
            </Form.Item>

            <Form.Item className="mb-0 mt-6">
              <Button
                type="primary"
                htmlType="submit"
                loading={loading}
                block
                size="large"
                className="btn-primary !h-11 !text-sm"
              >
                登录
              </Button>
            </Form.Item>
          </Form>
        </div>

        {/* Footer */}
        <div className="mt-6 text-center">
          <p className="text-[11px] text-[#aeaeb2]">
            默认账号：admin / requester1 / designer1 / leader1（密码均为 1111）
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
