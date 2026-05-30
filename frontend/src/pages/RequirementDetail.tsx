import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Tag, Descriptions, Divider, Steps, Modal, Form, Select, Tabs, Empty, Popconfirm, message } from 'antd';
import {
  ArrowLeftOutlined, PlayCircleOutlined, CheckCircleOutlined, CloseCircleOutlined,
  RobotOutlined, FileTextOutlined, DownloadOutlined, UserAddOutlined, DeleteOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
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

const getDocumentPreview = (document: any) => {
  if (!document) return '';
  if (typeof document === 'string') return document;
  if (typeof document.content === 'string') return document.content;
  if (typeof document.report === 'string') return document.report;
  if (document.analysisDocument) {
    return [
      '# 全周期文档',
      '',
      '> 面向设计执行阶段的资源索引文档，用于把需求分析、竞品参考和组件资源串起来。',
      '',
      '## 一、文档摘要',
      '',
      '| 项目 | 内容 |',
      '| --- | --- |',
      `| 竞品参考 | ${document.competitorReferences?.length || 0} 个 |`,
      `| 组件推荐 | ${document.designAssets?.length || 0} 个 |`,
      `| 检索关键词 | ${document.searchKeywords?.length ? document.searchKeywords.join('、') : '暂无'} |`,
      `| 生成时间 | ${document.generatedAt ? new Date(document.generatedAt).toLocaleString() : '未知'} |`,
      '',
      '## 二、使用方式',
      '',
      '1. 先阅读 **AI 分析报告**，确认目标用户、核心场景和设计重点。',
      '2. 再查看 **竞品分析**，对比可参考的页面结构、交互模式和视觉表达。',
      '3. 最后查看 **组件推荐**，选择可复用组件或素材进入设计执行。',
      '',
      '## 三、后续动作',
      '',
      '- 若资源不足，请先补充竞品库或组件库。',
      '- 若关键词不准确，请回到需求描述或标签中补充更具体的信息。',
    ].join('\n');
  }
  return JSON.stringify(document, null, 2);
};

const hasDocument = (document: any) => {
  if (!document) return false;
  if (typeof document === 'string') return document.trim().length > 0;
  return Object.keys(document).length > 0;
};

const DocumentPreview: React.FC<{ document: any }> = ({ document }) => (
  <div className="markdown-body bg-[#f5f5f7] rounded-xl p-4 overflow-auto text-[13px] leading-relaxed text-[#1d1d1f]">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{getDocumentPreview(document)}</ReactMarkdown>
  </div>
);

const RequirementDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isRequester, isDesigner, isDesignLeader, isAdmin } = useAuthStore();
  const queryClient = useQueryClient();
  const [statusModal, setStatusModal] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [leaderOptions, setLeaderOptions] = useState<{ value: string; label: string }[]>([]);
  const [designerOptions, setDesignerOptions] = useState<{ value: string; label: string }[]>([]);
  const [statusForm] = Form.useForm();
  const [assignForm] = Form.useForm();

  const { data: requirement, isLoading } = useQuery({
    queryKey: ['requirement', id],
    queryFn: async () => { const res = await api.get(`/requirements/${id}`); return res.data.data; },
  });

  const statusMutation = useMutation({
    mutationFn: (status: string) => api.patch(`/requirements/${id}/status`, { status }),
    onSuccess: () => { message.success('状态更新成功'); setStatusModal(false); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '状态更新失败'); },
  });

  const generateAnalysisMutation = useMutation({
    mutationFn: () => api.post(`/requirements/${id}/generate-analysis`),
    onSuccess: () => { message.success('分析报告生成成功'); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '分析报告生成失败'); },
  });

  const generateFullCycleMutation = useMutation({
    mutationFn: () => api.post(`/requirements/${id}/generate-full-cycle`),
    onSuccess: () => { message.success('全周期文档生成成功'); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '全周期文档生成失败'); },
  });

  const startClarifyMutation = useMutation({
    mutationFn: async () => {
      if (!requirement) throw new Error('需求不存在');
      await api.patch(`/requirements/${id}/status`, { status: 'clarifying' });
      const sessionRes = await api.post('/chat/sessions', { requirementId: id, sessionType: 'clarification', title: `澄清：${requirement.title}` });
      return { session: sessionRes.data.data };
    },
    onSuccess: (data) => { message.success('AI澄清已启动'); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); navigate(`/chat/${id}?session=${data.session.id}`); },
    onError: (err: any) => { message.error(err.response?.data?.error || '启动AI澄清失败'); },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { designLeaderId?: string; designerId?: string }) => api.patch(`/requirements/${id}/assign`, data),
    onSuccess: () => { message.success('指派成功'); setIsAssignModalOpen(false); assignForm.resetFields(); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '指派失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/requirements/${id}`),
    onSuccess: () => {
      message.success('需求已删除');
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
      queryClient.invalidateQueries({ queryKey: ['my-requirements'] });
      navigate(isRequester() ? '/my-requirements' : '/requirements');
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

  const searchUsers = async (role: string, keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/${role}?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({ value: u.id, label: `${u.display_name}${u.tags ? ` (${u.tags.join(', ')})` : ''}` }));
  };

  const handleAssignSubmit = (values: any) => { assignMutation.mutate({ designLeaderId: values.designLeaderId, designerId: values.designerId }); };
  const canDelete = () => isAdmin() || (isRequester() && requirement?.requester_id === user?.id);

  const getAvailableActions = (status: string) => {
    const actions = [];
    if (isRequester() || isAdmin()) {
      if (status === 'draft') actions.push({ label: '开始AI澄清', value: 'start_clarify', icon: <PlayCircleOutlined /> });
      if (status === 'pending_acceptance') actions.push({ label: '验收通过', value: 'completed', icon: <CheckCircleOutlined /> });
    }
    if (isDesigner() || isAdmin()) {
      if (status === 'design_review') actions.push({ label: '设计被打回', value: 'design_rejected', icon: <CloseCircleOutlined /> });
    }
    if (isDesigner() || isDesignLeader() || isAdmin()) {
      if (status === 'full_doc_ready') actions.push({ label: '开始设计', value: 'designing', icon: <PlayCircleOutlined /> });
    }
    if (isDesignLeader() || isAdmin()) {
      if (status === 'design_review') actions.push({ label: '审核通过', value: 'pending_acceptance', icon: <CheckCircleOutlined /> });
      if (status === 'design_rejected') actions.push({ label: '重新提交审核', value: 'design_review', icon: <CheckCircleOutlined /> });
    }
    return actions;
  };

  const renderCompetitors = (items: any[] = []) => {
    if (items.length === 0) return <Empty description="暂无匹配竞品，请先生成全周期文档或维护竞品库" />;
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-[rgba(0,0,0,0.04)] bg-[#f5f5f7] overflow-hidden">
            {item.image_url && <img src={item.image_url} alt={item.name} className="h-32 w-full object-cover" />}
            <div className="p-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h4 className="font-semibold text-[14px] text-[#1d1d1f]">{item.name}</h4>
                {item.platform && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{item.platform}</span>}
              </div>
              <p className="text-[12px] text-[#6e6e73] leading-relaxed mb-2">{item.description || '暂无描述'}</p>
              <div className="flex flex-wrap gap-1">
                {item.tags?.map((tag: string) => <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{tag}</span>)}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderAssets = (items: any[] = []) => {
    if (items.length === 0) return <Empty description="暂无推荐组件，请先生成全周期文档或维护组件库" />;
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-[rgba(0,0,0,0.04)] bg-[#f5f5f7] overflow-hidden">
            {item.thumbnail_url && <img src={item.thumbnail_url} alt={item.name} className="h-32 w-full object-cover" />}
            <div className="p-4">
              <h4 className="font-semibold text-[14px] text-[#1d1d1f] mb-1">{item.name}</h4>
              <p className="text-[12px] text-[#6e6e73] mb-2">{item.type || item.file_type || '组件'}{item.metadata?.description ? ` · ${item.metadata.description}` : ''}</p>
              <div className="flex flex-wrap gap-1">
                {item.tags?.map((tag: string) => <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{tag}</span>)}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-6 h-6 rounded-full border-2 border-[#1d1d1f] border-t-transparent animate-spin" />
    </div>
  );

  if (!requirement) return (
    <div className="flex items-center justify-center h-64">
      <div className="text-center"><FileTextOutlined className="text-3xl text-[#aeaeb2]/30 mb-2" /><p className="text-[13px] text-[#6e6e73]">需求不存在</p></div>
    </div>
  );

  const steps = [
    { title: '创建', status: (requirement.status === 'draft' ? 'process' : 'finish') as 'wait' | 'process' | 'finish' | 'error' },
    { title: 'AI澄清', status: (requirement.status === 'clarifying' ? 'process' : ['clarified','pending_review','review_rejected','full_doc_ready','designing','design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '审核', status: (requirement.status === 'pending_review' ? 'process' : ['full_doc_ready','designing','design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '设计', status: (requirement.status === 'designing' ? 'process' : ['design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '验收', status: (requirement.status === 'pending_acceptance' ? 'process' : requirement.status === 'completed' ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
  ];

  return (
    <div className="animate-fade-in max-w-5xl">
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/requirements')}
        className="!rounded-full !h-8 !px-3 !mb-5 !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95] !text-[13px] !text-[#6e6e73]">返回列表</Button>

      <h1 className="text-[24px] font-semibold text-[#1d1d1f] mb-1">{requirement.title}</h1>
      <p className="text-[14px] text-[#6e6e73] mb-6">{requirement.description}</p>

      <Steps items={steps} className="mb-6" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Info Card */}
          <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-4">需求信息</h3>
            <Descriptions bordered column={2} className="!text-[13px]">
              <Descriptions.Item label="状态">
                <Tag className="tag-pill" style={{ backgroundColor: `${statusColors[requirement.status]}12`, color: statusColors[requirement.status] }}>{statusTexts[requirement.status]}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="优先级">
                {(() => { const c = priorityMap[requirement.priority] || priorityMap.medium; return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: c.bg, color: c.color }}>{c.label}</span>; })()}
              </Descriptions.Item>
              <Descriptions.Item label="需求方">{requirement.requester_name}</Descriptions.Item>
              <Descriptions.Item label="设计Leader">{requirement.design_leader_name || '未指派'}</Descriptions.Item>
              <Descriptions.Item label="设计师">{requirement.designer_name || '未指派'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{new Date(requirement.created_at).toLocaleString()}</Descriptions.Item>
            </Descriptions>

            <Divider className="!my-4 !border-[rgba(0,0,0,0.04)]" />

            <div className="flex gap-2 flex-wrap">
              {getAvailableActions(requirement.status).map((action) => (
                <Button key={action.value} type="primary" icon={action.icon}
                  loading={action.value === 'start_clarify' && startClarifyMutation.isPending}
                  onClick={() => { if (action.value === 'start_clarify') { startClarifyMutation.mutate(); } else { statusForm.setFieldsValue({ status: action.value }); setStatusModal(true); } }}
                  className="!rounded-full !h-9 !px-4 !bg-[#1d1d1f] !border-0 !font-medium !text-[13px] hover:!bg-[#333336]">{action.label}</Button>
              ))}
              {requirement.status === 'clarified' && (isDesigner() || isAdmin()) && (
                <Button onClick={() => generateAnalysisMutation.mutate()} loading={generateAnalysisMutation.isPending} icon={<RobotOutlined />}
                  className="!rounded-full !h-9 !px-4 !font-medium !text-[13px] !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]">生成分析报告</Button>
              )}
              {['pending_review', 'full_doc_ready'].includes(requirement.status) && (isDesigner() || isDesignLeader() || isAdmin()) && (
                <Button onClick={() => generateFullCycleMutation.mutate()} loading={generateFullCycleMutation.isPending} icon={<FileTextOutlined />}
                  className="!rounded-full !h-9 !px-4 !font-medium !text-[13px] !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]">{requirement.status === 'pending_review' ? '生成全周期文档' : '重新生成全周期文档'}</Button>
              )}
              {requirement.status === 'full_doc_ready' && (!requirement.design_leader_id || !requirement.designer_id) && (
                <Button type="primary" icon={<UserAddOutlined />}
                  onClick={() => {
                    setLeaderOptions(requirement.design_leader_id ? [{ value: requirement.design_leader_id, label: requirement.design_leader_name }] : []);
                    setDesignerOptions(requirement.designer_id ? [{ value: requirement.designer_id, label: requirement.designer_name }] : []);
                    assignForm.setFieldsValue({ designLeaderId: requirement.design_leader_id, designerId: requirement.designer_id });
                    setIsAssignModalOpen(true);
                  }}
                  className="!rounded-full !h-9 !px-4 !bg-[#4c1d95] !border-0 !font-medium !text-[13px] hover:!bg-[#3b0764]">指派设计师</Button>
              )}
              {canDelete() && (
                <Popconfirm
                  title="删除需求"
                  description="删除后不可恢复，确定继续吗？"
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deleteMutation.mutate()}
                >
                  <Button danger icon={<DeleteOutlined />} loading={deleteMutation.isPending}
                    className="!rounded-full !h-9 !px-4 !font-medium !text-[13px]">删除需求</Button>
                </Popconfirm>
              )}
            </div>
          </div>

          {(hasDocument(requirement.analysis_document) || hasDocument(requirement.full_cycle_document)) && (
            <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[15px] font-semibold text-[#1d1d1f]">需求文档</h3>
                <Button icon={<DownloadOutlined />} className="!rounded-full !h-7 !px-3 !text-[12px] !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]">导出</Button>
              </div>
              <Tabs
                items={[
                  {
                    key: 'analysis',
                    label: 'AI 分析报告',
                    children: hasDocument(requirement.analysis_document) ? <DocumentPreview document={requirement.analysis_document} /> : <Empty description="暂无 AI 分析报告" />,
                  },
                  {
                    key: 'fullCycle',
                    label: '全周期文档',
                    children: hasDocument(requirement.full_cycle_document) ? <DocumentPreview document={requirement.full_cycle_document} /> : <Empty description="暂无全周期文档" />,
                  },
                  {
                    key: 'competitors',
                    label: '竞品分析',
                    children: renderCompetitors(requirement.full_cycle_document?.competitorReferences),
                  },
                  {
                    key: 'assets',
                    label: '组件推荐',
                    children: renderAssets(requirement.full_cycle_document?.designAssets),
                  },
                ]}
              />
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-3">AI 对话</h3>
            <Button icon={<RobotOutlined />} onClick={() => navigate(`/chat/${id}`)} block
              className="!rounded-full !h-10 !bg-[#1d1d1f] !border-0 !text-white !font-medium !text-[13px] hover:!bg-[#333336]">进入AI对话</Button>
          </div>
          {requirement.design_preview_url && (
            <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
              <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-3">设计预览</h3>
              <img src={requirement.design_preview_url} alt="设计预览" className="w-full rounded-xl border border-[rgba(0,0,0,0.04)]" />
            </div>
          )}
        </div>
      </div>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">变更状态</span>} open={statusModal} onCancel={() => setStatusModal(false)} onOk={() => statusForm.submit()} confirmLoading={statusMutation.isPending}>
        <Form form={statusForm} onFinish={(values) => statusMutation.mutate(values.status)} layout="vertical" className="mt-4">
          <Form.Item name="status" label={<span className="text-[13px] font-medium text-[#1d1d1f]">新状态</span>} rules={[{ required: true }]}>
            <Select placeholder="选择新状态" options={Object.entries(statusTexts).map(([value, label]) => ({ value, label }))} className="!rounded-xl" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">指派设计师</span>} open={isAssignModalOpen}
        onCancel={() => { setIsAssignModalOpen(false); assignForm.resetFields(); }} onOk={() => assignForm.submit()} confirmLoading={assignMutation.isPending}>
        <Form form={assignForm} onFinish={handleAssignSubmit} layout="vertical" className="mt-4">
          <Form.Item name="designLeaderId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计Leader</span>} rules={[{ required: true }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setLeaderOptions(await searchUsers('design_leader', val)); }} options={leaderOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="designerId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计师</span>} rules={[{ required: true }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setDesignerOptions(await searchUsers('designer', val)); }} options={designerOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default RequirementDetail;
