import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Tag, Space, Modal, Form, Input, Select, DatePicker, message } from 'antd';
import { PlusOutlined, EyeOutlined, UserAddOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

const Requirements: React.FC = () => {
  const navigate = useNavigate();
  const { user, isRequester, isAdmin, isDesignLeader } = useAuthStore();
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assigningRecord, setAssigningRecord] = useState<any>(null);
  const [leaderOptions, setLeaderOptions] = useState<{ value: string; label: string }[]>([]);
  const [designerOptions, setDesignerOptions] = useState<{ value: string; label: string }[]>([]);
  const [form] = Form.useForm();
  const [assignForm] = Form.useForm();

  const { data: requirements, isLoading } = useQuery({
    queryKey: ['requirements'],
    queryFn: async () => {
      const res = await api.get('/requirements');
      return res.data.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/requirements', data),
    onSuccess: () => {
      message.success('需求创建成功');
      setIsModalOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建失败');
    },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { id: string; designLeaderId?: string; designerId?: string }) =>
      api.patch(`/requirements/${data.id}/assign`, {
        designLeaderId: data.designLeaderId,
        designerId: data.designerId,
      }),
    onSuccess: () => {
      message.success('指派成功');
      setIsAssignModalOpen(false);
      assignForm.resetFields();
      setAssigningRecord(null);
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '指派失败');
    },
  });

  const statusColors: Record<string, string> = {
    draft: 'default',
    clarifying: 'processing',
    clarified: 'cyan',
    pending_review: 'warning',
    review_rejected: 'error',
    full_doc_ready: 'purple',
    designing: 'blue',
    design_review: 'orange',
    design_rejected: 'red',
    pending_acceptance: 'gold',
    completed: 'success',
    cancelled: 'default',
  };

  const statusTexts: Record<string, string> = {
    draft: '草稿',
    clarifying: 'AI澄清中',
    clarified: '已澄清',
    pending_review: '待初审',
    review_rejected: '初审退回',
    full_doc_ready: '全周期文档就绪',
    designing: '设计中',
    design_review: '设计审核中',
    design_rejected: '设计被退回',
    pending_acceptance: '待验收',
    completed: '已完成',
    cancelled: '已取消',
  };

  const handleAssign = (record: any) => {
    setAssigningRecord(record);
    // 初始选项：如果已有指派，显示当前人
    setLeaderOptions(
      record.design_leader_id && record.design_leader_name
        ? [{ value: record.design_leader_id, label: record.design_leader_name }]
        : []
    );
    setDesignerOptions(
      record.designer_id && record.designer_name
        ? [{ value: record.designer_id, label: record.designer_name }]
        : []
    );
    assignForm.setFieldsValue({
      designLeaderId: record.design_leader_id,
      designerId: record.designer_id,
    });
    setIsAssignModalOpen(true);
  };

  const searchUsers = async (role: string, keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/${role}?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({
      value: u.id,
      label: `${u.display_name}${u.tags ? ` (${u.tags.join(', ')})` : ''}`,
    }));
  };

  const handleAssignSubmit = (values: any) => {
    if (!assigningRecord) return;
    assignMutation.mutate({
      id: assigningRecord.id,
      designLeaderId: values.designLeaderId,
      designerId: values.designerId,
    });
  };

  const canAssign = (record: any) => {
    // Design Leader and Admin can assign any requirement
    if (isDesignLeader() || isAdmin()) {
      return record.status === 'full_doc_ready' && (!record.design_leader_id || !record.designer_id);
    }
    // Requester can only assign their own requirement
    if (isRequester() && record.requester_id === user?.id) {
      return record.status === 'full_doc_ready' && (!record.design_leader_id || !record.designer_id);
    }
    return false;
  };

  const columns = [
    { title: '标题', dataIndex: 'title', key: 'title' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Tag color={statusColors[status]}>{statusTexts[status] || status}</Tag>
      ),
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      key: 'priority',
      render: (p: string) => (
        <Tag color={p === 'urgent' ? 'red' : p === 'high' ? 'orange' : p === 'medium' ? 'blue' : 'default'}>
          {p === 'urgent' ? '紧急' : p === 'high' ? '高' : p === 'medium' ? '中' : '低'}
        </Tag>
      ),
    },
    { title: '需求方', dataIndex: 'requester_name', key: 'requester' },
    { title: '设计Leader', dataIndex: 'design_leader_name', key: 'leader' },
    { title: '设计师', dataIndex: 'designer_name', key: 'designer' },
    {
      title: '操作',
      key: 'action',
      render: (_: any, record: any) => (
        <Space>
          <Button icon={<EyeOutlined />} onClick={() => navigate(`/requirements/${record.id}`)}>
            查看
          </Button>
          {canAssign(record) && (
            <Button
              type="primary"
              icon={<UserAddOutlined />}
              onClick={() => handleAssign(record)}
            >
              指派
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">需求管理</h2>
        {(isRequester() || isAdmin()) && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}>
            新建需求
          </Button>
        )}
      </div>

      <Table
        columns={columns}
        dataSource={requirements}
        rowKey="id"
        loading={isLoading}
        pagination={{ pageSize: 10 }}
      />

      {/* Create Requirement Modal */}
      <Modal
        title="新建需求"
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending}
      >
        <Form form={form} onFinish={(values) => createMutation.mutate(values)} layout="vertical">
          <Form.Item name="title" label="需求标题" rules={[{ required: true }]}>
            <Input placeholder="请输入需求标题" />
          </Form.Item>
          <Form.Item name="description" label="需求描述">
            <Input.TextArea rows={3} placeholder="简要描述需求内容" />
          </Form.Item>
          <Form.Item name="priority" label="优先级" initialValue="medium">
            <Select options={[
              { value: 'low', label: '低' },
              { value: 'medium', label: '中' },
              { value: 'high', label: '高' },
              { value: 'urgent', label: '紧急' },
            ]} />
          </Form.Item>
          <Form.Item name="deadline" label="截止日期">
            <DatePicker className="w-full" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Assign Designers Modal */}
      <Modal
        title="指派设计师"
        open={isAssignModalOpen}
        onCancel={() => {
          setIsAssignModalOpen(false);
          assignForm.resetFields();
          setAssigningRecord(null);
        }}
        onOk={() => assignForm.submit()}
        confirmLoading={assignMutation.isPending}
      >
        <Form
          form={assignForm}
          onFinish={handleAssignSubmit}
          layout="vertical"
        >
          <Form.Item
            name="designLeaderId"
            label="设计Leader"
            rules={[{ required: true, message: '请选择设计Leader' }]}
          >
            <Select
              showSearch
              filterOption={false}
              placeholder="输入姓名搜索设计Leader"
              onSearch={async (val) => {
                const opts = await searchUsers('design_leader', val);
                setLeaderOptions(opts);
              }}
              options={leaderOptions}
              notFoundContent="请输入关键词搜索"
            />
          </Form.Item>
          <Form.Item
            name="designerId"
            label="设计师"
            rules={[{ required: true, message: '请选择设计师' }]}
          >
            <Select
              showSearch
              filterOption={false}
              placeholder="输入姓名搜索设计师"
              onSearch={async (val) => {
                const opts = await searchUsers('designer', val);
                setDesignerOptions(opts);
              }}
              options={designerOptions}
              notFoundContent="请输入关键词搜索"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Requirements;
