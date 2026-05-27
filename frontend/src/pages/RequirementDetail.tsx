import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card, Descriptions, Tag, Button, Steps, Tabs, Timeline,
  Modal, Form, Input, Select, message, Divider, Row, Col, Image,
} from 'antd';
import {
  ArrowLeftOutlined, MessageOutlined,
  CheckCircleOutlined, CloseCircleOutlined, PlayCircleOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

const RequirementDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isRequester, isDesigner, isDesignLeader, isAdmin } = useAuthStore();
  const queryClient = useQueryClient();
  const [statusModal, setStatusModal] = useState(false);
  const [changeModal, setChangeModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);
  const [leaderOptions, setLeaderOptions] = useState<{ value: string; label: string }[]>([]);
  const [designerOptions, setDesignerOptions] = useState<{ value: string; label: string }[]>([]);
  const [statusForm] = Form.useForm();
  const [changeForm] = Form.useForm();
  const [assignForm] = Form.useForm();

  const { data: requirement, isLoading } = useQuery({
    queryKey: ['requirement', id],
    queryFn: async () => {
      const res = await api.get(`/requirements/${id}`);
      return res.data.data;
    },
    enabled: !!id,
  });

  const statusMutation = useMutation({
    mutationFn: (data: any) => api.patch(`/requirements/${id}/status`, data),
    onSuccess: () => {
      message.success('状态更新成功');
      setStatusModal(false);
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
  });

  const changeMutation = useMutation({
    mutationFn: (data: any) => api.post(`/requirements/${id}/changes`, data),
    onSuccess: () => {
      message.success('变更提交成功');
      setChangeModal(false);
      changeForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { designLeaderId?: string; designerId?: string }) =>
      api.patch(`/requirements/${id}/assign`, data),
    onSuccess: () => {
      message.success('指派成功');
      setAssignModal(false);
      assignForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '指派失败');
    },
  });

  const generateAnalysisMutation = useMutation({
    mutationFn: () => api.post(`/requirements/${id}/generate-analysis`),
    onSuccess: () => {
      message.success('分析报告生成成功');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
  });

  const generateFullCycleMutation = useMutation({
    mutationFn: () => api.post(`/requirements/${id}/generate-full-cycle`),
    onSuccess: () => {
      message.success('全周期文档生成成功');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
  });

  // 开始AI澄清：调用AI分析并跳转对话页
  const startClarifyMutation = useMutation({
    mutationFn: async () => {
      if (!requirement) throw new Error('需求不存在');
      // 1. 调用AI分析（检索历史相似需求、生成待确认项）
      const analyzeRes = await api.post('/requirements/clarify-session', {
        title: requirement.title,
        description: requirement.description,
        tags: requirement.tags || [],
      });
      // 2. 更新需求状态为 clarifying
      await api.patch(`/requirements/${id}/status`, { status: 'clarifying' });
      // 3. 创建聊天会话
      const sessionRes = await api.post('/chat/sessions', {
        requirementId: id,
        sessionType: 'clarification',
        title: `澄清：${requirement.title}`,
      });
      return { analyze: analyzeRes.data.data, session: sessionRes.data.data };
    },
    onSuccess: (data) => {
      message.success('AI澄清已启动，正在跳转对话...');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      // 跳转到AI对话页
      navigate(`/chat/${id}?session=${data.session.id}`);
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '启动AI澄清失败');
    },
  });

  const statusColors: Record<string, string> = {
    draft: 'default', clarifying: 'processing', clarified: 'cyan',
    pending_review: 'warning', review_rejected: 'error', full_doc_ready: 'purple',
    designing: 'blue', design_review: 'orange', design_rejected: 'red',
    pending_acceptance: 'gold', completed: 'success', cancelled: 'default',
  };

  const statusTexts: Record<string, string> = {
    draft: '草稿', clarifying: 'AI澄清中', clarified: '已澄清',
    pending_review: '待初审', review_rejected: '初审退回', full_doc_ready: '全周期文档就绪',
    designing: '设计中', design_review: '设计审核中', design_rejected: '设计被退回',
    pending_acceptance: '待验收', completed: '已完成', cancelled: '已取消',
  };

  const getAvailableActions = (status: string) => {
    const actions = [];
    if (isRequester() || isAdmin()) {
      if (status === 'draft') actions.push({ label: '开始AI澄清', value: 'start_clarify', icon: <PlayCircleOutlined /> });
      if (status === 'pending_acceptance') actions.push({ label: '验收通过', value: 'completed', icon: <CheckCircleOutlined /> });
    }
    if (isDesigner() || isAdmin()) {
      if (status === 'pending_review') actions.push({ label: '初审通过', value: 'full_doc_ready', icon: <CheckCircleOutlined /> });
      if (status === 'full_doc_ready') actions.push({ label: '开始设计', value: 'designing', icon: <PlayCircleOutlined /> });
      if (status === 'design_review') actions.push({ label: '设计被打回', value: 'design_rejected', icon: <CloseCircleOutlined /> });
    }
    if (isDesignLeader() || isAdmin()) {
      if (status === 'design_review') actions.push({ label: '审核通过', value: 'pending_acceptance', icon: <CheckCircleOutlined /> });
      if (status === 'design_rejected') actions.push({ label: '重新提交审核', value: 'design_review', icon: <CheckCircleOutlined /> });
    }
    return actions;
  };

  const canAssign = () => {
    if (!requirement) return false;
    if (requirement.status !== 'full_doc_ready') return false;
    if (requirement.design_leader_id && requirement.designer_id) return false;
    if (isDesignLeader() || isAdmin()) return true;
    if (isRequester() && requirement.requester_id === user?.id) return true;
    return false;
  };

  const searchUsers = async (role: string, keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/${role}?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({
      value: u.id,
      label: `${u.display_name}${u.tags ? ` (${u.tags.join(', ')})` : ''}`,
    }));
  };

  const openAssignModal = () => {
    if (requirement) {
      setLeaderOptions(
        requirement.design_leader_id && requirement.design_leader_name
          ? [{ value: requirement.design_leader_id, label: requirement.design_leader_name }]
          : []
      );
      setDesignerOptions(
        requirement.designer_id && requirement.designer_name
          ? [{ value: requirement.designer_id, label: requirement.designer_name }]
          : []
      );
      assignForm.setFieldsValue({
        designLeaderId: requirement.design_leader_id,
        designerId: requirement.designer_id,
      });
    }
    setAssignModal(true);
  };

  if (isLoading) return <div>加载中...</div>;
  if (!requirement) return <div>需求不存在</div>;

  const steps: { title: string; status: 'wait' | 'process' | 'finish' | 'error' }[] = [
    { title: '创建需求', status: 'finish' },
    { title: 'AI澄清', status: requirement.status === 'draft' ? 'wait' : 'finish' },
    { title: '文档生成', status: ['draft', 'clarifying'].includes(requirement.status) ? 'wait' : 'finish' },
    { title: '设计执行', status: ['designing', 'design_review', 'design_rejected'].includes(requirement.status) ? 'process' : ['draft', 'clarifying', 'clarified', 'pending_review', 'review_rejected', 'full_doc_ready'].includes(requirement.status) ? 'wait' : 'finish' },
    { title: '验收', status: requirement.status === 'pending_acceptance' ? 'process' : requirement.status === 'completed' ? 'finish' : 'wait' },
  ];

  return (
    <div>
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/requirements')} className="mb-4">
        返回列表
      </Button>

      <h2 className="text-2xl font-bold mb-4">{requirement.title}</h2>

      <Steps items={steps} className="mb-6" />

      <Row gutter={16}>
        <Col span={16}>
          <Card title="需求信息" className="mb-4">
            <Descriptions bordered column={2}>
              <Descriptions.Item label="状态">
                <Tag color={statusColors[requirement.status]}>{statusTexts[requirement.status]}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="优先级">
                <Tag color={requirement.priority === 'urgent' ? 'red' : requirement.priority === 'high' ? 'orange' : requirement.priority === 'medium' ? 'blue' : 'default'}>
                  {requirement.priority === 'urgent' ? '紧急' : requirement.priority === 'high' ? '高' : requirement.priority === 'medium' ? '中' : '低'}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="需求方">{requirement.requester_name}</Descriptions.Item>
              <Descriptions.Item label="设计Leader">{requirement.design_leader_name || '未指派'}</Descriptions.Item>
              <Descriptions.Item label="设计师">{requirement.designer_name || '未指派'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{new Date(requirement.created_at).toLocaleString()}</Descriptions.Item>
            </Descriptions>

            <Divider />

            <div className="flex gap-2 flex-wrap">
              {getAvailableActions(requirement.status).map((action) => (
                <Button
                  key={action.value}
                  type="primary"
                  icon={action.icon}
                  loading={action.value === 'start_clarify' && startClarifyMutation.isPending}
                  onClick={() => {
                    if (action.value === 'start_clarify') {
                      startClarifyMutation.mutate();
                    } else {
                      statusForm.setFieldsValue({ status: action.value });
                      setStatusModal(true);
                    }
                  }}
                >
                  {action.label}
                </Button>
              ))}

              {requirement.status === 'clarified' && (isDesigner() || isAdmin()) && (
                <Button onClick={() => generateAnalysisMutation.mutate()} loading={generateAnalysisMutation.isPending}>
                  生成分析报告
                </Button>
              )}

              {requirement.status === 'full_doc_ready' && (isDesigner() || isAdmin()) && (
                <Button onClick={() => generateFullCycleMutation.mutate()} loading={generateFullCycleMutation.isPending}>
                  生成全周期文档
                </Button>
              )}

              <Button icon={<MessageOutlined />} onClick={() => navigate(`/chat/${id}`)}>
                AI对话
              </Button>

              {(isRequester() || isAdmin()) && (
                <Button onClick={() => setChangeModal(true)}>发起变更</Button>
              )}

              {canAssign() && (
                <Button type="primary" icon={<UserAddOutlined />} onClick={openAssignModal}>
                  指派设计师
                </Button>
              )}
            </div>
          </Card>

          <Tabs
            items={[
              {
                key: 'analysis',
                label: '需求分析报告',
                children: requirement.analysis_document?.content ? (
                  <div className="markdown-body bg-gray-50 p-4 rounded">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {requirement.analysis_document.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="text-gray-400 text-center py-8">暂无分析报告</div>
                ),
              },
              {
                key: 'fullcycle',
                label: '需求全周期文档',
                children: requirement.full_cycle_document ? (
                  <div className="space-y-6">
                    {/* 竞品参考 */}
                    <div>
                      <h3 className="font-bold mb-3 flex items-center gap-2">
                        <span className="w-1 h-5 bg-blue-500 rounded-full inline-block" />
                        竞品参考
                        <Tag color="blue">{requirement.full_cycle_document.competitorReferences?.length || 0} 条</Tag>
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {requirement.full_cycle_document.competitorReferences?.map((ref: any) => (
                          <Card key={ref.id} size="small" className="overflow-hidden" bodyStyle={{ padding: 12 }}>
                            <div className="flex gap-3">
                              <div className="w-24 h-16 flex-shrink-0 rounded-lg overflow-hidden bg-gray-100">
                                <Image
                                  src={ref.image_url || 'https://placehold.co/96x64?text=No+Image'}
                                  alt={ref.name}
                                  className="w-full h-full object-cover"
                                  preview
                                  fallback="https://placehold.co/96x64?text=No+Image"
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="font-medium text-sm truncate">{ref.name}</div>
                                <div className="flex items-center gap-2 mt-1">
                                  <Tag color="cyan">{ref.platform}</Tag>
                                  <Tag color="purple">{ref.category}</Tag>
                                </div>
                                {ref.metadata?.relevance && (
                                  <div className="text-xs text-orange-500 mt-1">相关度: {ref.metadata.relevance}%</div>
                                )}
                              </div>
                            </div>
                            {ref.description && (
                              <p className="text-xs text-gray-500 mt-2 leading-relaxed line-clamp-3">{ref.description}</p>
                            )}
                          </Card>
                        ))}
                      </div>
                    </div>

                    <Divider />

                    {/* 设计资产 */}
                    <div>
                      <h3 className="font-bold mb-3 flex items-center gap-2">
                        <span className="w-1 h-5 bg-green-500 rounded-full inline-block" />
                        设计资产
                        <Tag color="green">{requirement.full_cycle_document.designAssets?.length || 0} 个</Tag>
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {requirement.full_cycle_document.designAssets?.map((asset: any) => (
                          <Card key={asset.id} size="small" className="overflow-hidden" bodyStyle={{ padding: 12 }}>
                            <div className="flex gap-3">
                              <div className="w-24 h-16 flex-shrink-0 rounded-lg overflow-hidden bg-gray-100">
                                <Image
                                  src={asset.thumbnail_url || asset.file_url || 'https://placehold.co/96x64?text=No+Image'}
                                  alt={asset.name}
                                  className="w-full h-full object-cover"
                                  preview
                                  fallback="https://placehold.co/96x64?text=No+Image"
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="font-medium text-sm truncate">{asset.name}</div>
                                <div className="flex items-center gap-2 mt-1">
                                  <Tag color={asset.type === 'component' ? 'blue' : asset.type === 'template' ? 'orange' : 'green'}>
                                    {asset.type === 'component' ? '组件' : asset.type === 'template' ? '模板' : '插画'}
                                  </Tag>
                                  {asset.metadata?.version && (
                                    <span className="text-xs text-gray-400">v{asset.metadata.version}</span>
                                  )}
                                </div>
                                {asset.metadata?.author && (
                                  <div className="text-xs text-gray-400 mt-1">by {asset.metadata.author}</div>
                                )}
                              </div>
                            </div>
                            {asset.metadata?.description && (
                              <p className="text-xs text-gray-500 mt-2 leading-relaxed line-clamp-2">{asset.metadata.description}</p>
                            )}
                          </Card>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-gray-400 text-center py-8">暂无全周期文档</div>
                ),
              },
              {
                key: 'changes',
                label: `变更记录 (${requirement.changes?.length || 0})`,
                children: (
                  <Timeline>
                    {requirement.changes?.map((change: any) => (
                      <Timeline.Item key={change.id}>
                        <div className="font-medium">{change.title}</div>
                        <div className="text-sm text-gray-500">{change.description}</div>
                        <Tag color={change.status === 'approved' ? 'success' : change.status === 'rejected' ? 'error' : 'warning'}>
                          {change.status === 'approved' ? '已合并' : change.status === 'rejected' ? '已拒绝' : '待处理'}
                        </Tag>
                      </Timeline.Item>
                    )) || <div className="text-gray-400">暂无变更记录</div>}
                  </Timeline>
                ),
              },
              {
                key: 'logs',
                label: '操作日志',
                children: (
                  <Timeline>
                    {requirement.logs?.map((log: any) => (
                      <Timeline.Item key={log.id}>
                        <span className="font-medium">{log.actor_name}</span>
                        {' '}{log.action}
                        {log.old_status && log.new_status && (
                          <span> {statusTexts[log.old_status]} → {statusTexts[log.new_status]}</span>
                        )}
                        <div className="text-xs text-gray-400">{new Date(log.created_at).toLocaleString()}</div>
                      </Timeline.Item>
                    )) || <div className="text-gray-400">暂无操作日志</div>}
                  </Timeline>
                ),
              },
            ]}
          />
        </Col>

        <Col span={8}>
          <Card title="设计交付物">
            {requirement.design_preview_url ? (
              <div>
                <Image src={requirement.design_preview_url} alt="设计预览" className="w-full rounded mb-2" preview />
                <a href={requirement.design_link} target="_blank" rel="noopener noreferrer">
                  <Button type="link">查看设计稿</Button>
                </a>
              </div>
            ) : (
              <div className="text-gray-400 text-center py-8">暂无设计交付物</div>
            )}
          </Card>
        </Col>
      </Row>

      <Modal
        title="更新状态"
        open={statusModal}
        onCancel={() => setStatusModal(false)}
        onOk={() => statusForm.submit()}
        confirmLoading={statusMutation.isPending}
      >
        <Form form={statusForm} onFinish={(values) => statusMutation.mutate(values)}>
          <Form.Item name="status" hidden><Input /></Form.Item>
          <Form.Item name="reason" label="备注">
            <Input.TextArea placeholder="请输入状态变更原因（可选）" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="发起变更"
        open={changeModal}
        onCancel={() => setChangeModal(false)}
        onOk={() => changeForm.submit()}
        confirmLoading={changeMutation.isPending}
      >
        <Form form={changeForm} onFinish={(values) => changeMutation.mutate(values)} layout="vertical">
          <Form.Item name="changeType" label="变更类型" rules={[{ required: true }]}>
            <Select options={[
              { value: 'scope', label: '范围变更' },
              { value: 'design', label: '设计变更' },
              { value: 'deadline', label: '时间变更' },
              { value: 'priority', label: '优先级变更' },
              { value: 'other', label: '其他' },
            ]} />
          </Form.Item>
          <Form.Item name="title" label="变更标题" rules={[{ required: true }]}>
            <Input placeholder="请输入变更标题" />
          </Form.Item>
          <Form.Item name="description" label="变更描述" rules={[{ required: true }]}>
            <Input.TextArea rows={3} placeholder="请详细描述变更内容" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="指派设计师"
        open={assignModal}
        onCancel={() => { setAssignModal(false); assignForm.resetFields(); }}
        onOk={() => assignForm.submit()}
        confirmLoading={assignMutation.isPending}
      >
        <Form form={assignForm} onFinish={(values) => assignMutation.mutate(values)} layout="vertical">
          <Form.Item name="designLeaderId" label="设计Leader" rules={[{ required: true, message: '请选择设计Leader' }]}>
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
          <Form.Item name="designerId" label="设计师" rules={[{ required: true, message: '请选择设计师' }]}>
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

export default RequirementDetail;
