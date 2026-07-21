import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Tag, Space, Modal, Form, Input, Select, DatePicker, Popconfirm, message } from 'antd';
import { PlusOutlined, EyeOutlined, UserAddOutlined, DeleteOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';
import PersonRequirementGraph from '../components/PersonRequirementGraph';
import {
  getRequirementPriorityMeta,
  getRequirementStatusMeta,
  requirementPriorityOptions,
  requirementStatusOptions,
} from '../utils/requirementMeta';

type DesignerSelectOption = {
  value: string;
  label: string;
  designLeaderName?: string | null;
};

const Requirements: React.FC = () => {
  const navigate = useNavigate();
  const { isRequester, isAdmin } = useAuthStore();
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assigningRecord, setAssigningRecord] = useState<any>(null);
  const [designerOptions, setDesignerOptions] = useState<DesignerSelectOption[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>();
  const [priorityFilter, setPriorityFilter] = useState<string>();
  const [page, setPage] = useState(1);
  const [graphPersonId, setGraphPersonId] = useState<string | null>(null);
  const pageSize = 10;
  const [form] = Form.useForm();
  const [assignForm] = Form.useForm();
  const selectedAssignDesignerId = Form.useWatch('designerId', assignForm);

  const { data: requirementsResponse, isLoading } = useQuery({
    queryKey: ['requirements', { page, pageSize, search, statusFilter, priorityFilter }],
    queryFn: async () => {
      const res = await api.get('/requirements', {
        params: {
          page,
          limit: pageSize,
          q: search || undefined,
          status: statusFilter,
          priority: priorityFilter,
        },
      });
      return res.data;
    },
  });

  const requirements = requirementsResponse?.data || [];
  const requirementsMeta = requirementsResponse?.meta;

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
    mutationFn: (data: { id: string; designerId: string }) =>
      api.patch(`/requirements/${data.id}/assign`, { designerId: data.designerId }),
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
    setDesignerOptions(record.designer_id ? [{
      value: record.designer_id,
      label: record.designer_name,
      designLeaderName: record.design_leader_name,
    }] : []);
    assignForm.setFieldsValue({ designerId: record.designer_id });
    setIsAssignModalOpen(true);
  };

  const searchDesigners = async (keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/designer?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({
      value: u.id,
      label: `${u.display_name}${u.design_leader_name ? ` · ${u.design_leader_name}` : ''}`,
      designLeaderName: u.design_leader_name,
    }));
  };

  const handleAssignSubmit = (values: any) => {
    if (!assigningRecord) return;
    assignMutation.mutate({ id: assigningRecord.id, designerId: values.designerId });
  };

  const canAssign = (record: any) => Boolean(record.capabilities?.canAssign);
  const canDelete = (record: any) => Boolean(record.capabilities?.canDelete);
  const selectedAssignDesigner = designerOptions.find((item) => item.value === selectedAssignDesignerId);

  const renderPersonCell = (name?: string, personId?: string) => {
    if (!name || !personId) {
      return <span className="text-[13px] text-[#aeaeb2]">未指派</span>;
    }

    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setGraphPersonId(personId);
        }}
        className="max-w-[132px] truncate rounded-full px-2 py-1 text-left text-[13px] font-medium text-[#1d1d1f] transition hover:bg-[#f5f5f7] hover:text-[#4c1d95]"
        title={name}
      >
        {name}
      </button>
    );
  };

  const columns = [
    { title: '标题', dataIndex: 'title', key: 'title', render: (t: string, record: any) => (
      <div className="min-w-0">
        <span className="block truncate text-[13px] font-medium text-[#1d1d1f]">{t}</span>
        {record.design_project_name && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/projects/${record.design_project_id}`);
            }}
            className="mt-1 block max-w-[220px] truncate rounded-full bg-[#f5f5f7] px-2 py-0.5 text-left text-[11px] font-medium text-[#5e5ce6] hover:bg-[#ececf0]"
          >
            项目：{record.design_project_name}
          </button>
        )}
      </div>
    ) },
    { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => {
      const status = getRequirementStatusMeta(s);
      return <Tag className="tag-pill" style={{ backgroundColor: `${status.color}12`, color: status.color }}>{status.label}</Tag>;
    }},
    { title: '优先级', dataIndex: 'priority', key: 'priority', render: (p: string) => {
      const c = getRequirementPriorityMeta(p);
      return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: c.bg, color: c.color }}>{c.label}</span>;
    }},
    { title: '需求方', dataIndex: 'requester_name', key: 'requester', render: (_: string, record: any) => renderPersonCell(record.requester_name, record.requester_id) },
    { title: '设计Leader', dataIndex: 'design_leader_name', key: 'leader', render: (_: string, record: any) => renderPersonCell(record.design_leader_name, record.design_leader_id) },
    { title: '设计师', dataIndex: 'designer_name', key: 'designer', render: (_: string, record: any) => renderPersonCell(record.designer_name, record.designer_id) },
    { title: '操作', key: 'action', render: (_: any, record: any) => (
      <Space size={4}>
        <Button icon={<EyeOutlined />} onClick={() => navigate(`/requirements/${record.id}`)}
          className="btn-ghost !h-7 !px-3 !text-[12px]">查看</Button>
        {canAssign(record) && (
          <Button type="primary" icon={<UserAddOutlined />} onClick={() => handleAssign(record)}
            className="btn-primary !h-7 !px-3 !text-[12px]">指派</Button>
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
              className="btn-danger-ghost !h-7 !px-3 !text-[12px]">删除</Button>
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
            className="btn-primary !h-9 !px-5 !text-[13px]">新建需求</Button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_140px] gap-3">
          <Input.Search
            allowClear
            placeholder="搜索标题、描述、需求方或设计师"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="!rounded-full"
          />
          <Select
            allowClear
            placeholder="状态"
            value={statusFilter}
            onChange={(value) => { setStatusFilter(value); setPage(1); }}
            options={requirementStatusOptions}
            className="!rounded-xl"
          />
          <Select
            allowClear
            placeholder="优先级"
            value={priorityFilter}
            onChange={(value) => { setPriorityFilter(value); setPage(1); }}
            options={requirementPriorityOptions}
            className="!rounded-xl"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card overflow-hidden">
        <Table columns={columns} dataSource={requirements} rowKey="id" loading={isLoading}
          pagination={{
            current: page,
            pageSize,
            total: requirementsMeta?.total || 0,
            showSizeChanger: false,
            className: '!px-5 !pb-4',
            onChange: setPage,
          }}
          className="!border-none" />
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
            <Select options={requirementPriorityOptions} className="!rounded-xl" />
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
          <Form.Item name="designerId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计师</span>} rules={[{ required: true, message: '请选择' }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setDesignerOptions(await searchDesigners(val)); }} options={designerOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
          {selectedAssignDesigner && (
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2">
              <div className="text-[12px] text-[#6e6e73]">自动关联设计Leader</div>
              <div className="text-[13px] font-medium text-[#1d1d1f]">
                {selectedAssignDesigner.designLeaderName || '该设计师暂未配置归属Leader'}
              </div>
            </div>
          )}
        </Form>
      </Modal>

      <PersonRequirementGraph
        open={Boolean(graphPersonId)}
        personId={graphPersonId}
        onClose={() => setGraphPersonId(null)}
        onSelectPerson={setGraphPersonId}
        onOpenRequirement={(requirementId) => {
          setGraphPersonId(null);
          navigate(`/requirements/${requirementId}`);
        }}
      />
    </div>
  );
};

export default Requirements;
