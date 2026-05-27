import React, { useState } from 'react';
import { Table, Button, Tag, Modal, Form, Input, Select, message } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';

const Users: React.FC = () => {
  const queryClient = useQueryClient();
  const [editModal, setEditModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [form] = Form.useForm();

  const { data: users, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const res = await api.get('/users');
      return res.data.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.patch(`/users/${id}`, data),
    onSuccess: () => {
      message.success('用户更新成功');
      setEditModal(false);
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const columns = [
    { title: '用户名', dataIndex: 'username', key: 'username' },
    { title: '显示名称', dataIndex: 'display_name', key: 'display_name' },
    { title: '邮箱', dataIndex: 'email', key: 'email' },
    {
      title: '角色',
      dataIndex: 'role',
      key: 'role',
      render: (role: string) => (
        <Tag color={role === 'admin' ? 'red' : role === 'design_leader' ? 'purple' : role === 'designer' ? 'blue' : 'green'}>
          {role === 'admin' ? '管理员' : role === 'design_leader' ? '设计Leader' : role === 'designer' ? '设计师' : '需求方'}
        </Tag>
      ),
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      render: (tags: string[]) => (
        <span>{tags?.map((tag) => <Tag key={tag}>{tag}</Tag>)}</span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'is_active',
      key: 'is_active',
      render: (active: boolean) => (
        <Tag color={active ? 'success' : 'default'}>{active ? '活跃' : '禁用'}</Tag>
      ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: any, record: any) => (
        <Button
          icon={<EditOutlined />}
          onClick={() => {
            setSelectedUser(record);
            form.setFieldsValue(record);
            setEditModal(true);
          }}
        >
          编辑
        </Button>
      ),
    },
  ];

  return (
    <div>
      <h2 className="text-2xl font-bold mb-6">用户管理</h2>
      <Table columns={columns} dataSource={users} rowKey="id" loading={isLoading} />

      <Modal
        title="编辑用户"
        open={editModal}
        onCancel={() => setEditModal(false)}
        onOk={() => form.submit()}
        confirmLoading={updateMutation.isPending}
      >
        <Form form={form} onFinish={(values) => updateMutation.mutate({ id: selectedUser.id, data: values })} layout="vertical">
          <Form.Item name="display_name" label="显示名称">
            <Input />
          </Form.Item>
          <Form.Item name="role" label="角色">
            <Select options={[
              { value: 'admin', label: '管理员' },
              { value: 'requester', label: '需求方' },
              { value: 'designer', label: '设计师' },
              { value: 'design_leader', label: '设计Leader' },
            ]} />
          </Form.Item>
          <Form.Item name="tags" label="标签">
            <Select mode="tags" placeholder="输入标签" />
          </Form.Item>
          <Form.Item name="is_active" label="状态">
            <Select options={[
              { value: true, label: '活跃' },
              { value: false, label: '禁用' },
            ]} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Users;
