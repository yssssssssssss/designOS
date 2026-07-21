import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Steps, Form, Input, Select, DatePicker, Button, message, Alert, Tag, Upload } from 'antd';
import { ArrowLeftOutlined, SendOutlined, RobotOutlined, BookOutlined, InboxOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { UploadFile } from 'antd/es/upload/interface';
import api from '../utils/api';
import { waitForAiJob } from '../utils/aiJobs';

type ChecklistStatus = 'hit' | 'partial' | 'missing';

type RequirementSnapshot = {
  title: string;
  description?: string | null;
  tags?: string[];
  definitionSnapshot?: RequirementDefinitionSnapshot | null;
  prdContent?: string | null;
  prdFileName?: string | null;
  designerName?: string | null;
  designLeaderName?: string | null;
};

type RequirementDefinitionSnapshot = {
  id: string;
  name: string;
  version: number;
  content?: string;
  sourceFileName?: string | null;
};

type RequirementDefinition = {
  id: string;
  name: string;
  description?: string | null;
  content_preview?: string;
  version: number;
  source_file_name?: string | null;
};

type DesignerOption = {
  id: string;
  display_name: string;
  tags?: string[];
  design_leader_id?: string | null;
  design_leader_name?: string | null;
};

type ClarifyChecklistItem = {
  id: string;
  name: string;
  status?: ChecklistStatus;
  required?: boolean;
  description?: string;
  example?: string;
};

type ClarifyQuestion = {
  id: string;
  checklistId: string;
  question: string;
  options?: string[];
};

type AnalysisMeta = {
  materialType?: 'empty_prd' | 'short_text' | 'standard_text' | 'long_markdown';
  strategy?: 'fast_local' | 'remote_compact' | 'remote_compact_fallback';
  remoteAttempted?: boolean;
  usedRemoteAi?: boolean;
  contextCompacted?: boolean;
  durationMs?: number;
};

const LATER_ANSWER = '稍后补充';
const MAX_PRD_FILE_SIZE = 5 * 1024 * 1024;

type RequirementFormValues = {
  definitionId: string;
  title: string;
  description: string;
  designerId?: string;
  designProjectId: string;
  originatorStakeholderId?: string;
  prdContent?: string;
  priority?: string;
  tags?: string[];
  deadline?: { toISOString: () => string };
};

const statusMeta: Record<ChecklistStatus, { text: string; dotClass: string; bg: string; color: string }> = {
  hit: { text: '已满足', dotClass: 'bg-[#34c759]', bg: '#34c75912', color: '#34c759' },
  partial: { text: '部分满足', dotClass: 'bg-[#ff9f0a]', bg: '#ff9f0a12', color: '#ff9f0a' },
  missing: { text: '待补充', dotClass: 'bg-[#ff3b30]', bg: '#ff3b3012', color: '#ff3b30' },
};

function getAnalysisMetaMessage(meta: AnalysisMeta | null) {
  if (!meta) return null;
  if (meta.strategy === 'fast_local' && meta.materialType === 'empty_prd') {
    return '未提供 PRD，已跳过远程模型等待，直接根据标题、描述和检查清单生成追问。';
  }
  if (meta.strategy === 'fast_local') {
    return '补充材料较短，已使用快速澄清模式生成追问。';
  }
  if (meta.strategy === 'remote_compact_fallback') {
    return '远程分析未及时返回，已使用本地澄清结果先进入下一步。';
  }
  if (meta.contextCompacted) {
    return '长文档已压缩关键章节后完成分析。';
  }
  return '已完成材料分析。';
}

const SubmitRequirement: React.FC = () => {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [currentStep, setCurrentStep] = useState(0);
  const [requirementId, setRequirementId] = useState<string | null>(null);
  const [requirementSnapshot, setRequirementSnapshot] = useState<RequirementSnapshot | null>(null);
  const [aiQuestions, setAiQuestions] = useState<ClarifyQuestion[]>([]);
  const [checklist, setChecklist] = useState<ClarifyChecklistItem[]>([]);
  const [missingItems, setMissingItems] = useState<ClarifyChecklistItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [definitionSearch, setDefinitionSearch] = useState('');
  const [selectedDefinition, setSelectedDefinition] = useState<RequirementDefinition | null>(null);
  const [designerOptions, setDesignerOptions] = useState<{ value: string; label: string; designer: DesignerOption }[]>([]);
  const [selectedDesigner, setSelectedDesigner] = useState<DesignerOption | null>(null);
  const [prdFileList, setPrdFileList] = useState<UploadFile[]>([]);
  const [analysisMeta, setAnalysisMeta] = useState<AnalysisMeta | null>(null);

  const definitionsQuery = useQuery({
    queryKey: ['requirement-definitions-submit', definitionSearch],
    enabled: currentStep === 0,
    queryFn: async () => {
      const res = await api.get('/requirement-definitions', {
        params: { q: definitionSearch || undefined, limit: 20 },
      });
      return res.data.data as RequirementDefinition[];
    },
  });

  const projectsQuery = useQuery({
    queryKey: ['design-projects-submit'],
    enabled: currentStep === 0,
    queryFn: async () => {
      const res = await api.get('/design-projects', { params: { status: 'active', limit: 50 } });
      return res.data.data as Array<{ id: string; name: string }>;
    },
  });

  const selectedProjectId = Form.useWatch('designProjectId', form);

  const stakeholdersQuery = useQuery({
    queryKey: ['project-stakeholders', selectedProjectId],
    enabled: !!selectedProjectId,
    queryFn: async () => {
      const res = await api.get(`/design-projects/${selectedProjectId}/stakeholders`);
      return (res.data.data || []) as Array<{ stakeholder_id: string; name: string; department?: string; relation_type: string }>;
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: FormData) => api.post('/requirements', data),
    onSuccess: (res) => {
      const requirement = res.data.data;
      setRequirementId(requirement.id);
      setRequirementSnapshot({
        title: requirement.title,
        description: requirement.description,
        tags: requirement.tags || [],
        definitionSnapshot: requirement.definition_snapshot || null,
        prdContent: requirement.prd_content || null,
        prdFileName: requirement.prd_file_name || null,
        designerName: requirement.designer_name || null,
        designLeaderName: requirement.design_leader_name || null,
      });
      message.success('需求已保存');
      setAnalysisMeta(null);
      setCurrentStep(1);
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '创建失败'); },
  });

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      if (!requirementId || !requirementSnapshot) throw new Error('请先保存需求');
      await api.patch(`/requirements/${requirementId}/status`, { status: 'clarifying' });
      const res = await api.post('/requirements/clarify-session', {
        requirementId,
      });
      const jobId = res.data.data?.job?.id;
      if (!jobId) return res.data.data;
      return (await waitForAiJob(jobId)).result;
    },
    onSuccess: (data) => {
      setAiQuestions(data.questions || []);
      setChecklist(data.checklist || []);
      setMissingItems(data.missingItems || []);
      setAnalysisMeta(data.analysisMeta || null);
      message.success('AI 已分析需求');
      setCurrentStep(2);
    },
    onError: (err: any) => { message.error(err.response?.data?.error || err.message || 'AI 分析失败，请稍后重试'); },
  });

  const submitClarificationMutation = useMutation({
    mutationFn: async () => {
      if (!requirementId) return;
      await api.patch(`/requirements/${requirementId}/clarification`, { clarification_data: { answers } });
      await api.patch(`/requirements/${requirementId}/status`, { status: 'clarified' });
    },
    onSuccess: () => { message.success('需求澄清完成'); navigate('/my-requirements'); },
    onError: (err: any) => { message.error(err.response?.data?.error || '提交澄清结果失败'); },
  });

  const handleCreate = (values: RequirementFormValues) => {
    const formData = new FormData();
    formData.append('definitionId', values.definitionId);
    formData.append('title', values.title);
    formData.append('description', values.description);
    formData.append('priority', values.priority || 'medium');
    if (values.designerId) formData.append('designerId', values.designerId);
    formData.append('designProjectId', values.designProjectId);
    if (values.originatorStakeholderId) formData.append('originatorStakeholderId', values.originatorStakeholderId);
    if (values.prdContent) formData.append('prdContent', values.prdContent);
    if (values.deadline) formData.append('deadline', values.deadline.toISOString());
    values.tags?.forEach((tag) => formData.append('tags', tag));

    const prdFile = prdFileList[0]?.originFileObj;
    if (prdFile) formData.append('prdFile', prdFile);

    createMutation.mutate(formData);
  };
  const handleDefinitionSelect = (definitionId: string) => {
    const definition = (definitionsQuery.data || []).find((item) => item.id === definitionId) || null;
    setSelectedDefinition(definition);
  };
  const searchDesigners = async (keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/designer?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((designer: DesignerOption) => ({
      value: designer.id,
      label: `${designer.display_name}${designer.design_leader_name ? ` · ${designer.design_leader_name}` : ''}`,
      designer,
    }));
  };
  const handleDesignerSelect = (designerId: string) => {
    const option = designerOptions.find((item) => item.value === designerId);
    setSelectedDesigner(option?.designer || null);
  };
  const handleAnswer = (checklistId: string, value: string) => { setAnswers(prev => ({ ...prev, [checklistId]: value })); };

  const getChecklistItem = (id: string) => checklist.find(item => item.id === id) || missingItems.find(item => item.id === id);
  const getStatusMeta = (status?: ChecklistStatus) => statusMeta[status || 'missing'];
  const answeredChecklistIds = new Set(
    Object.entries(answers)
      .filter(([, value]) => value.trim() && value !== LATER_ANSWER)
      .map(([id]) => id)
  );
  const checklistTotal = checklist.length;
  const completedCount = checklist.filter(item => item.status === 'hit' || answeredChecklistIds.has(item.id)).length;
  const partialCount = checklist.filter(item => item.status === 'partial' && !answeredChecklistIds.has(item.id)).length;
  const incompleteItems = checklistTotal > 0
    ? checklist.filter(item => item.status !== 'hit' && !answeredChecklistIds.has(item.id))
    : missingItems.filter(item => !answeredChecklistIds.has(item.id));
  const missingCount = incompleteItems.filter(item => item.status === 'missing' || !item.status).length;
  const requiredTotal = checklist.filter(item => item.required).length;
  const requiredIncompleteItems = incompleteItems.filter(item => item.required);
  const requiredIncompleteCount = requiredIncompleteItems.length;
  const completionPercent = checklistTotal > 0 ? Math.round((completedCount / checklistTotal) * 100) : 0;
  const priorityMissingItems = (requiredIncompleteItems.length > 0 ? requiredIncompleteItems : incompleteItems).slice(0, 4);

  const steps = [
    { title: '填写需求', description: '基本信息' },
    { title: 'AI 分析', description: '智能评估' },
    { title: '需求澄清', description: '补充信息' },
  ];

  return (
    <div className="max-w-2xl mx-auto animate-slide-up">
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/my-requirements')}
        className="btn-ghost !mb-5 !h-8 !px-3 !text-[13px]">返回我的需求</Button>

      <div className="text-center mb-7">
        <h2 className="text-[22px] font-semibold text-[#1d1d1f] mb-1">提交新需求</h2>
        <p className="text-[13px] text-[#6e6e73]">填写基本信息后，AI 将帮助您完善需求</p>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-6 mb-5">
        <Steps current={currentStep} items={steps} className="mb-8" />

        {currentStep === 0 && (
          <Form form={form} onFinish={handleCreate} layout="vertical" requiredMark={false}>
            <Form.Item
              name="definitionId"
              label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求定义</span>}
              rules={[{ required: true, message: '请先选择需求定义' }]}
            >
              <Select
                showSearch
                allowClear
                filterOption={false}
                loading={definitionsQuery.isFetching}
                placeholder="搜索并选择设计侧需求定义"
                onSearch={setDefinitionSearch}
                onSelect={handleDefinitionSelect}
                onClear={() => setSelectedDefinition(null)}
                options={(definitionsQuery.data || []).map((definition) => ({
                  value: definition.id,
                  label: `${definition.name} · v${definition.version}`,
                }))}
                className="!rounded-xl"
              />
            </Form.Item>

            {selectedDefinition && (
              <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--color-action)] text-[var(--color-action-contrast)]">
                    <BookOutlined />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#1d1d1f]">{selectedDefinition.name}</span>
                      <Tag className="tag-pill">v{selectedDefinition.version}</Tag>
                      {selectedDefinition.source_file_name && <Tag className="tag-pill">{selectedDefinition.source_file_name}</Tag>}
                    </div>
                    {selectedDefinition.description && (
                      <p className="mt-1 mb-0 text-[12px] text-[#6e6e73]">{selectedDefinition.description}</p>
                    )}
                    {selectedDefinition.content_preview && (
                      <p className="mt-2 mb-0 line-clamp-2 text-[12px] leading-5 text-[#6e6e73]">
                        {selectedDefinition.content_preview}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <Form.Item name="designProjectId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">所属项目</span>} rules={[{ required: true, message: '请选择所属项目' }]}>
              <Select
                placeholder="选择设计项目"
                showSearch
                optionFilterProp="label"
                loading={projectsQuery.isLoading}
                options={(projectsQuery.data || []).map((p) => ({ value: p.id, label: p.name }))}
                className="!rounded-xl"
                onChange={() => form.setFieldValue('originatorStakeholderId', undefined)}
              />
            </Form.Item>

            {selectedProjectId && (stakeholdersQuery.data || []).length > 0 && (
              <Form.Item name="originatorStakeholderId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">代表业务方</span>}>
                <Select
                  placeholder="默认：自己提需"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  loading={stakeholdersQuery.isLoading}
                  options={(stakeholdersQuery.data || []).map((s) => ({
                    value: s.stakeholder_id,
                    label: s.department ? `${s.name}（${s.department}）` : s.name,
                  }))}
                  className="!rounded-xl"
                />
              </Form.Item>
            )}

            <Form.Item name="title" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求标题</span>} rules={[{ required: true, message: '请输入标题' }]}>
              <Input placeholder="简洁描述您的设计需求" className="input-apple" />
            </Form.Item>
            <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求描述</span>} rules={[{ required: true, message: '请输入描述' }]}>
              <Input.TextArea rows={4} placeholder="详细描述设计需求，包括目标、场景、约束等"
                className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
            </Form.Item>
            <Form.Item name="prdContent" label={<span className="text-[13px] font-medium text-[#1d1d1f]">产品 PRD / 补充材料</span>}>
              <Input.TextArea rows={5} placeholder="可粘贴 PRD 摘要、业务背景、指标、页面范围或约束；也可以留空，进入 AI 澄清后再补充。"
                className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
            </Form.Item>
            <Upload.Dragger
              accept=".txt,.md"
              beforeUpload={(file) => {
                const isSupported = /\.(txt|md)$/i.test(file.name);
                if (!isSupported) {
                  message.error('仅支持上传 TXT / Markdown 文件');
                  return Upload.LIST_IGNORE;
                }
                if (file.size > MAX_PRD_FILE_SIZE) {
                  message.error('文件不能超过 5MB');
                  return Upload.LIST_IGNORE;
                }
                return false;
              }}
              maxCount={1}
              fileList={prdFileList}
              onChange={({ fileList }) => setPrdFileList(fileList.slice(-1))}
              onRemove={() => {
                setPrdFileList([]);
                return true;
              }}
              className="!mb-4"
            >
              <p className="ant-upload-drag-icon !mb-2">
                <InboxOutlined className="!text-[#4c1d95]" />
              </p>
              <p className="ant-upload-text !text-[13px] !font-medium !text-[#1d1d1f]">拖拽 PRD 文件到这里，或点击选择</p>
              <p className="ant-upload-hint !text-[12px] !text-[#6e6e73]">支持 TXT / Markdown，最多 5MB；文件内容会参与 AI 需求分析</p>
            </Upload.Dragger>
            <Form.Item name="designerId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">指定设计师</span>}>
              <Select
                showSearch
                allowClear
                filterOption={false}
                placeholder="输入姓名搜索设计师"
                onSearch={async (value) => { setDesignerOptions(await searchDesigners(value)); }}
                onSelect={handleDesignerSelect}
                onClear={() => setSelectedDesigner(null)}
                options={designerOptions.map(({ value, label }) => ({ value, label }))}
                notFoundContent="请输入关键词搜索"
                className="!rounded-xl"
              />
            </Form.Item>
            {selectedDesigner && (
              <div className="mb-4 rounded-xl bg-[#f5f5f7] px-3 py-2">
                <div className="text-[12px] text-[#6e6e73]">自动关联设计Leader</div>
                <div className="text-[13px] font-medium text-[#1d1d1f]">
                  {selectedDesigner.design_leader_name || '该设计师暂未配置归属Leader'}
                </div>
              </div>
            )}
            <Form.Item name="priority" label={<span className="text-[13px] font-medium text-[#1d1d1f]">优先级</span>} initialValue="medium">
              <Select options={[{ value: 'low', label: '低' }, { value: 'medium', label: '中' }, { value: 'high', label: '高' }, { value: 'urgent', label: '紧急' }]} className="!rounded-xl" />
            </Form.Item>
            <Form.Item name="tags" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求标签</span>}>
              <Select mode="tags" placeholder="输入标签，如 app、h5、web" className="!rounded-xl" />
            </Form.Item>
            <Form.Item name="deadline" label={<span className="text-[13px] font-medium text-[#1d1d1f]">期望截止日期</span>}>
              <DatePicker className="w-full !rounded-xl !h-11 !bg-[#f5f5f7] !border-transparent" />
            </Form.Item>
            <Form.Item className="mb-0 mt-6">
              <Button type="primary" htmlType="submit" loading={createMutation.isPending} block size="large"
                className="btn-primary !h-11 !text-[14px]">保存并继续</Button>
            </Form.Item>
          </Form>
        )}

        {currentStep === 1 && (
          <div className="text-center py-10">
            <div className="w-14 h-14 rounded-2xl bg-[#4c1d95] flex items-center justify-center mx-auto mb-5">
              <RobotOutlined className="text-white text-xl" />
            </div>
            <h3 className="text-[16px] font-semibold text-[#1d1d1f] mb-1.5">AI 需求分析</h3>
            <p className="text-[13px] text-[#6e6e73] mb-6 max-w-sm mx-auto">AI 将对照设计需求检查清单，后台分析需求完整度，并生成需要补充的问题。</p>
            {requirementSnapshot?.definitionSnapshot && (
              <div className="mb-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-4 text-left">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1d1d1f]">
                  <BookOutlined />
                  已加载：{requirementSnapshot.definitionSnapshot.name}
                  <Tag className="tag-pill">v{requirementSnapshot.definitionSnapshot.version}</Tag>
                </div>
                {requirementSnapshot.prdContent && (
                  <p className="mt-2 mb-0 line-clamp-2 text-[12px] leading-5 text-[#6e6e73]">
                    {requirementSnapshot.prdContent}
                  </p>
                )}
                {requirementSnapshot.prdFileName && (
                  <Tag className="tag-pill !mt-2">{requirementSnapshot.prdFileName}</Tag>
                )}
                {requirementSnapshot.designerName && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Tag className="tag-pill">设计师：{requirementSnapshot.designerName}</Tag>
                    {requirementSnapshot.designLeaderName && <Tag className="tag-pill">Leader：{requirementSnapshot.designLeaderName}</Tag>}
                  </div>
                )}
              </div>
            )}
            <Button type="primary" icon={<RobotOutlined />} onClick={() => analyzeMutation.mutate()} loading={analyzeMutation.isPending} size="large"
              className="btn-accent !h-11 !px-7">
              {analyzeMutation.isPending ? 'AI 分析中' : '开始 AI 分析'}
            </Button>
            {analyzeMutation.isPending && (
              <div className="mt-4 max-w-md mx-auto text-left rounded-2xl bg-[#f5f5f7] px-4 py-3">
                <p className="text-[12px] font-medium text-[#1d1d1f] mb-1">正在解析需求材料</p>
                <p className="text-[12px] text-[#6e6e73] leading-5">
                  已提交后台任务，系统会按材料长度选择快速澄清或长文档压缩分析。
                </p>
              </div>
            )}

            {checklist.length > 0 && (
              <div className="mt-7 text-left max-w-md mx-auto">
                <h4 className="text-[13px] font-semibold text-[#1d1d1f] mb-2.5">需求完整度检查</h4>
                <div className="space-y-1.5">
                  {checklist.map((item) => {
                    const meta = getStatusMeta(item.status);
                    return (
                      <div key={item.id} className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#f5f5f7]">
                        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${meta.dotClass}`} />
                        <span className="text-[13px] text-[#1d1d1f]">{item.name}</span>
                        <Tag className="tag-pill !ml-auto" style={{ backgroundColor: meta.bg, color: meta.color }}>
                          {meta.text}
                        </Tag>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {currentStep === 2 && (
          <div>
            <Alert message="需求澄清环节" description="请回答以下问题，帮助设计师更好地理解您的需求。" type="info" showIcon
              className="!rounded-xl !mb-5 !border-[#4c1d95]/15 !bg-[#4c1d95]/5" />
            {getAnalysisMetaMessage(analysisMeta) && (
              <Alert
                message="分析策略"
                description={getAnalysisMetaMessage(analysisMeta)}
                type={analysisMeta?.usedRemoteAi ? 'success' : 'info'}
                showIcon
                className="!rounded-xl !mb-5"
              />
            )}

            <div className="mb-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div>
                  <div className="text-[13px] font-semibold text-[#1d1d1f]">需求完整度</div>
                  <div className="text-[12px] text-[#6e6e73] mt-0.5">
                    还差 {incompleteItems.length} 项，其中必填待补 {requiredIncompleteCount} 项
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[22px] leading-none font-semibold text-[#4c1d95]">{completionPercent}%</div>
                  <div className="text-[11px] text-[#6e6e73] mt-1">已完成 {completedCount}/{checklistTotal}</div>
                </div>
              </div>

              <div className="h-2 rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--color-accent-fill)] transition-all duration-300"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5 mt-3">
                <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                  <div className="text-[11px] text-[#6e6e73]">必填项</div>
                  <div className="text-[13px] font-semibold text-[#1d1d1f]">{requiredTotal} 项</div>
                </div>
                <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                  <div className="text-[11px] text-[#6e6e73]">部分满足</div>
                  <div className="text-[13px] font-semibold text-[#1d1d1f]">{partialCount} 项</div>
                </div>
                <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                  <div className="text-[11px] text-[#6e6e73]">待补充</div>
                  <div className="text-[13px] font-semibold text-[#1d1d1f]">{missingCount} 项</div>
                </div>
              </div>

              {priorityMissingItems.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {priorityMissingItems.map((item) => (
                    <Tag key={item.id} className="tag-pill" style={{
                      backgroundColor: item.required ? '#4c1d9512' : '#f5f5f7',
                      color: item.required ? '#4c1d95' : '#6e6e73',
                    }}>
                      {item.required ? '必填' : '建议'} · {item.name}
                    </Tag>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4">
              {aiQuestions.map((q: ClarifyQuestion, idx: number) => {
                const linkedItem = getChecklistItem(q.checklistId);
                const linkedStatus = getStatusMeta(linkedItem?.status);
                const selectedAnswer = answers[q.checklistId];
                const isSkipped = selectedAnswer === LATER_ANSWER;

                return (
                <div key={q.id} className="bg-[#f5f5f7] rounded-xl p-4">
                  <div className="flex items-start gap-2.5 mb-2.5">
                    <div className="w-6 h-6 rounded-full bg-[#4c1d95] flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">{idx + 1}</div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        {linkedItem && (
                          <>
                            <Tag className="tag-pill" style={{
                              backgroundColor: linkedItem.required ? '#4c1d9512' : '#ffffff',
                              color: linkedItem.required ? '#4c1d95' : '#6e6e73',
                            }}>
                              {linkedItem.required ? '必填' : '建议'}
                            </Tag>
                            <span className="text-[12px] text-[#6e6e73]">对应：{linkedItem.name}</span>
                            <Tag className="tag-pill" style={{ backgroundColor: linkedStatus.bg, color: linkedStatus.color }}>
                              {linkedStatus.text}
                            </Tag>
                          </>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-[#1d1d1f]">{q.question}</p>
                      {q.options && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {q.options.map((opt: string) => (
                            <Button key={opt} size="small" onClick={() => handleAnswer(q.checklistId, opt)}
                              className={`!rounded-full !text-[12px] !h-7 !px-3 ${
                                answers[q.checklistId] === opt
                                  ? 'btn-accent'
                                  : 'btn-ghost'
                              }`}>{opt}</Button>
                          ))}
                        </div>
                      )}
                      <Button size="small" onClick={() => handleAnswer(q.checklistId, LATER_ANSWER)}
                        className={`!rounded-full !text-[12px] !h-7 !px-3 !mt-2 ${
                          isSkipped
                            ? 'btn-outline-accent'
                            : 'btn-ghost'
                        }`}>{isSkipped ? '已标记稍后补充' : '稍后补充'}</Button>
                    </div>
                  </div>
                  <Input.TextArea value={answers[q.checklistId] || ''} onChange={(e) => handleAnswer(q.checklistId, e.target.value)}
                    placeholder="请输入您的回答..." rows={2}
                    className="!rounded-lg !bg-white !border-transparent focus:!border-[#4c1d95]/30 transition-all" />
                </div>
                );
              })}
            </div>

            <div className="mt-6 flex gap-2.5">
              <Button onClick={() => setCurrentStep(1)}
                className="btn-ghost !h-10 !px-5">上一步</Button>
              <Button type="primary" icon={<SendOutlined />} onClick={() => submitClarificationMutation.mutate()} loading={submitClarificationMutation.isPending}
                className="btn-accent !h-10 !px-5">提交澄清结果</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SubmitRequirement;
