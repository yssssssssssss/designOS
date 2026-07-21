import React, { useState } from 'react';
import { Table, Button, Modal, Form, Input, Select, message } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';

const roleConfig: Record<string, { bg: string; color: string; label: string }> = {
  admin: { bg: '#ff3b3012', color: '#ff3b30', label: '管理员' },
  design_leader: { bg: '#5856d612', color: '#5856d6', label: '设计Leader' },
  designer: { bg: '#007aff12', color: '#007aff', label: '设计师' },
  requester: { bg: '#4c1d9512', color: '#4c1d95', label: '需求方' },
};

const Users: React.FC = () => {
  const queryClient = useQueryClient();
  const [editModal, setEditModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [leaderOptions, setLeaderOptions] = useState<{ value: string; label: string }[]>([]);
  const [form] = Form.useForm();
  const watchedRole = Form.useWatch('role', form);

  const { data: users, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => { const res = await api.get('/users'); return res.data.data; },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.patch(`/users/${id}`, data),
    onSuccess: () => { message.success('用户更新成功'); setEditModal(false); setLeaderOptions([]); queryClient.invalidateQueries({ queryKey: ['users'] }); },
  });

  const columns = [
    { title: '用户名', dataIndex: 'username', key: 'username', render: (t: string) => <span className="font-medium text-[#1d1d1f] text-[13px]">{t}</span> },
    { title: '显示名称', dataIndex: 'display_name', key: 'display_name', render: (t: string) => <span className="text-[13px] text-[#1d1d1f]">{t}</span> },
    { title: '邮箱', dataIndex: 'email', key: 'email', render: (e: string) => <span className="text-[13px] text-[#6e6e73]">{e}</span> },
    {
      title: '角色', dataIndex: 'role', key: 'role',
      render: (role: string) => {
        const rc = roleConfig[role] || roleConfig.requester;
        return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: rc.bg, color: rc.color }}>{rc.label}</span>;
      },
    },
    {
      title: '归属Leader',
      dataIndex: 'design_leader_name',
      key: 'design_leader',
      render: (_: string, record: any) => (
        record.role === 'designer'
          ? <span className="text-[13px] text-[#1d1d1f]">{record.design_leader_name || '未配置'}</span>
          : <span className="text-[13px] text-[#aeaeb2]">-</span>
      ),
    },
    {
      title: '标签', dataIndex: 'tags', key: 'tags',
      render: (tags: string[]) => (
        <div className="flex flex-wrap gap-1">
          {tags?.map((tag) => (
            <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{tag}</span>
          ))}
        </div>
      ),
    },
    {
      title: '状态', dataIndex: 'is_active', key: 'is_active',
      render: (active: boolean) => (
        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${active ? 'bg-[#34c759]/10 text-[#34c759]' : 'bg-[#aeaeb2]/10 text-[#aeaeb2]'}`}>
          {active ? '活跃' : '禁用'}
        </span>
      ),
    },
    {
      title: '操作', key: 'action',
      render: (_: any, record: any) => (
        <Button icon={<EditOutlined />} onClick={() => openEditModal(record)}
          className="btn-ghost !h-7 !px-3 !text-[12px]">编辑</Button>
      ),
    },
  ];

  const searchLeaders = async (keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/design_leader?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({ value: u.id, label: `${u.display_name}${u.tags ? ` (${u.tags.join(', ')})` : ''}` }));
  };

  const openEditModal = (record: any) => {
    setSelectedUser(record);
    setLeaderOptions(record.design_leader_id ? [{ value: record.design_leader_id, label: record.design_leader_name }] : []);
    form.setFieldsValue({
      ...record,
      designLeaderId: record.design_leader_id,
    });
    setEditModal(true);
  };

  const handleUpdateUser = (values: any) => {
    const payload = { ...values };
    if (payload.role !== 'designer') {
      delete payload.designLeaderId;
    }
    updateMutation.mutate({ id: selectedUser.id, data: payload });
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-5">
        <h2 className="text-[22px] font-semibold text-[#1d1d1f]">用户管理</h2>
        <p className="text-[13px] text-[#6e6e73] mt-0.5">管理系统用户及其权限</p>
      </div>
      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card overflow-hidden">
        <Table columns={columns} dataSource={users} rowKey="id" loading={isLoading}
          pagination={{ pageSize: 10, className: '!px-5 !pb-4' }} className="!border-none" />
      </div>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">编辑用户</span>}
        open={editModal} onCancel={() => { setEditModal(false); setLeaderOptions([]); }} onOk={() => form.submit()} confirmLoading={updateMutation.isPending}>
        <Form form={form} onFinish={handleUpdateUser} layout="vertical" className="mt-4">
          <Form.Item name="display_name" label={<span className="text-[13px] font-medium text-[#1d1d1f]">显示名称</span>}>
            <Input className="input-apple" />
          </Form.Item>
          <Form.Item name="role" label={<span className="text-[13px] font-medium text-[#1d1d1f]">角色</span>}>
            <Select options={[
              { value: 'admin', label: '管理员' }, { value: 'requester', label: '需求方' },
              { value: 'designer', label: '设计师' }, { value: 'design_leader', label: '设计Leader' },
            ]} className="!rounded-xl" />
          </Form.Item>
          {watchedRole === 'designer' && (
            <Form.Item name="designLeaderId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">归属设计Leader</span>} rules={[{ required: true, message: '请选择归属设计Leader' }]}>
              <Select showSearch filterOption={false} placeholder="输入姓名搜索"
                onSearch={async (value) => { setLeaderOptions(await searchLeaders(value)); }}
                options={leaderOptions}
                notFoundContent="请输入关键词搜索"
                className="!rounded-xl" />
            </Form.Item>
          )}
          <Form.Item name="tags" label={<span className="text-[13px] font-medium text-[#1d1d1f]">标签</span>}>
            <Select mode="tags" placeholder="输入标签" className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="is_active" label={<span className="text-[13px] font-medium text-[#1d1d1f]">状态</span>}>
            <Select options={[{ value: true, label: '活跃' }, { value: false, label: '禁用' }]} className="!rounded-xl" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Users;
