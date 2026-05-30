import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Tag, Space, Modal, Form, Input, Select, DatePicker, Popconfirm, message } from 'antd';
import { PlusOutlined, EyeOutlined, UserAddOutlined, DeleteOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

const statusColors: Record<string, string> = {
  draft: '#aeaeb2', clarifying: '#4c1d95', clarified: '#34c759',
  pending_review: '#ff9f0a', review_rejected: '#ff3b30', full_doc_ready: '#5856d6',
  designing: '#007aff', design_review: '#ff9f0a', design_rejected: '#ff3b30',
  pending_acceptance: '#ff9f0a', completed: '#34c759', cancelled: '#aeaeb2',
};

const statusTexts: Record<string, string> = {
  draft: '草稿', clarifying: 'AI澄清中', clarified: '已澄清',
  pending_review: '待初审', review_rejected: '初审退回', full_doc_ready: '全周期文档就绪',
  designing: '设计中', design_review: '设计审核中', design_rejected: '设计被退回',
  pending_acceptance: '待验收', completed: '已完成', cancelled: '已取消',
};

const priorityMap: Record<string, { bg: string; color: string; label: string }> = {
  urgent: { bg: '#ff3b3012', color: '#ff3b30', label: '紧急' },
  high: { bg: '#ff9f0a12', color: '#ff9f0a', label: '高' },
  medium: { bg: '#007aff12', color: '#007aff', label: '中' },
  low: { bg: '#aeaeb212', color: '#aeaeb2', label: '低' },
};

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
    onError: (err: any) => { message.error(err.response?.data?.error || '创建失败'); },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { id: string; designLeaderId?: string; designerId?: string }) =>
      api.patch(`/requirements/${data.id}/assign`, { designLeaderId: data.designLeaderId, designerId: data.designerId }),
    onSuccess: () => {
      message.success('指派成功');
      setIsAssignModalOpen(false);
      assignForm.resetFields();
      setAssigningRecord(null);
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '指派失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/requirements/${id}`),
    onSuccess: () => {
      message.success('需求已删除');
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

  const handleAssign = (record: any) => {
    setAssigningRecord(record);
    setLeaderOptions(record.design_leader_id ? [{ value: record.design_leader_id, label: record.design_leader_name }] : []);
    setDesignerOptions(record.designer_id ? [{ value: record.designer_id, label: record.designer_name }] : []);
    assignForm.setFieldsValue({ designLeaderId: record.design_leader_id, designerId: record.designer_id });
    setIsAssignModalOpen(true);
  };

  const searchUsers = async (role: string, keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/${role}?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({ value: u.id, label: `${u.display_name}${u.tags ? ` (${u.tags.join(', ')})` : ''}` }));
  };

  const handleAssignSubmit = (values: any) => {
    if (!assigningRecord) return;
    assignMutation.mutate({ id: assigningRecord.id, designLeaderId: values.designLeaderId, designerId: values.designerId });
  };

  const canAssign = (record: any) => {
    if (isDesignLeader() || isAdmin()) return record.status === 'full_doc_ready' && (!record.design_leader_id || !record.designer_id);
    if (isRequester() && record.requester_id === user?.id) return record.status === 'full_doc_ready' && (!record.design_leader_id || !record.designer_id);
    return false;
  };

  const canDelete = (record: any) => isAdmin() || (isRequester() && record.requester_id === user?.id);

  const columns = [
    { title: '标题', dataIndex: 'title', key: 'title', render: (t: string) => <span className="font-medium text-[#1d1d1f] text-[13px]">{t}</span> },
    { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => (
      <Tag className="tag-pill" style={{ backgroundColor: `${statusColors[s]}12`, color: statusColors[s] }}>{statusTexts[s] || s}</Tag>
    )},
    { title: '优先级', dataIndex: 'priority', key: 'priority', render: (p: string) => {
      const c = priorityMap[p] || priorityMap.medium;
      return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: c.bg, color: c.color }}>{c.label}</span>;
    }},
    { title: '需求方', dataIndex: 'requester_name', key: 'requester', render: (t: string) => <span className="text-[13px] text-[#6e6e73]">{t}</span> },
    { title: '设计Leader', dataIndex: 'design_leader_name', key: 'leader', render: (t: string) => <span className="text-[13px] text-[#6e6e73]">{t}</span> },
    { title: '设计师', dataIndex: 'designer_name', key: 'designer', render: (t: string) => <span className="text-[13px] text-[#6e6e73]">{t}</span> },
    { title: '操作', key: 'action', render: (_: any, record: any) => (
      <Space size={4}>
        <Button icon={<EyeOutlined />} onClick={() => navigate(`/requirements/${record.id}`)}
          className="!rounded-full !h-7 !px-3 !text-[12px] !font-medium !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]">查看</Button>
        {canAssign(record) && (
          <Button type="primary" icon={<UserAddOutlined />} onClick={() => handleAssign(record)}
            className="!rounded-full !h-7 !px-3 !text-[12px] !font-medium !bg-[#1d1d1f] !border-0 hover:!bg-[#333336]">指派</Button>
        )}
        {canDelete(record) && (
          <Popconfirm
            title="删除需求"
            description="删除后不可恢复，确定继续吗？"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => deleteMutation.mutate(record.id)}
          >
            <Button danger icon={<DeleteOutlined />} loading={deleteMutation.isPending}
              className="!rounded-full !h-7 !px-3 !text-[12px] !font-medium">删除</Button>
          </Popconfirm>
        )}
      </Space>
    )},
  ];

  return (
    <div className="animate-fade-in">
      <div className="flex justify-between items-center mb-5">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">需求管理</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">管理和追踪所有设计需求</p>
        </div>
        {(isRequester() || isAdmin()) && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}
            className="!rounded-full !h-9 !px-5 !bg-[#1d1d1f] !border-0 !font-medium !text-[13px] hover:!bg-[#333336] transition-all duration-200">新建需求</Button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card overflow-hidden">
        <Table columns={columns} dataSource={requirements} rowKey="id" loading={isLoading}
          pagination={{ pageSize: 10, className: '!px-5 !pb-4' }} className="!border-none" />
      </div>

      {/* Create Requirement Modal */}
      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">新建需求</span>}
        open={isModalOpen} onCancel={() => setIsModalOpen(false)} onOk={() => form.submit()}
        confirmLoading={createMutation.isPending}>
        <Form form={form} onFinish={(values) => createMutation.mutate(values)} layout="vertical" className="mt-4">
          <Form.Item name="title" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求标题</span>} rules={[{ required: true }]}>
            <Input placeholder="请输入需求标题" className="input-apple" />
          </Form.Item>
          <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求描述</span>}>
            <Input.TextArea rows={3} placeholder="简要描述需求内容" className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
          </Form.Item>
          <Form.Item name="priority" label={<span className="text-[13px] font-medium text-[#1d1d1f]">优先级</span>} initialValue="medium">
            <Select options={[{ value: 'low', label: '低' }, { value: 'medium', label: '中' }, { value: 'high', label: '高' }, { value: 'urgent', label: '紧急' }]} className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="deadline" label={<span className="text-[13px] font-medium text-[#1d1d1f]">截止日期</span>}>
            <DatePicker className="w-full !rounded-xl !h-11 !bg-[#f5f5f7] !border-transparent" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Assign Designers Modal */}
      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">指派设计师</span>}
        open={isAssignModalOpen} onCancel={() => { setIsAssignModalOpen(false); assignForm.resetFields(); setAssigningRecord(null); }}
        onOk={() => assignForm.submit()} confirmLoading={assignMutation.isPending}>
        <Form form={assignForm} onFinish={handleAssignSubmit} layout="vertical" className="mt-4">
          <Form.Item name="designLeaderId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计Leader</span>} rules={[{ required: true, message: '请选择' }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setLeaderOptions(await searchUsers('design_leader', val)); }} options={leaderOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="designerId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计师</span>} rules={[{ required: true, message: '请选择' }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setDesignerOptions(await searchUsers('designer', val)); }} options={designerOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Requirements;
