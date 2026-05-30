import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Steps, Form, Input, Select, DatePicker, Button, message, Alert, Tag } from 'antd';
import { ArrowLeftOutlined, SendOutlined, RobotOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import api from '../utils/api';

type RequirementSnapshot = {
  title: string;
  description?: string | null;
  tags?: string[];
};

const SubmitRequirement: React.FC = () => {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [currentStep, setCurrentStep] = useState(0);
  const [requirementId, setRequirementId] = useState<string | null>(null);
  const [requirementSnapshot, setRequirementSnapshot] = useState<RequirementSnapshot | null>(null);
  const [aiQuestions, setAiQuestions] = useState<any[]>([]);
  const [checklist, setChecklist] = useState<any[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/requirements', data),
    onSuccess: (res) => {
      const requirement = res.data.data;
      setRequirementId(requirement.id);
      setRequirementSnapshot({
        title: requirement.title,
        description: requirement.description,
        tags: requirement.tags || [],
      });
      message.success('需求已保存');
      setCurrentStep(1);
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '创建失败'); },
  });

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      if (!requirementId || !requirementSnapshot) throw new Error('请先保存需求');
      const title = requirementSnapshot.title?.trim();
      const description = requirementSnapshot.description?.trim();
      if (!title || !description) throw new Error('需求标题或描述缺失，请返回上一步补充');
      await api.patch(`/requirements/${requirementId}/status`, { status: 'clarifying' });
      const res = await api.post('/requirements/clarify-session', {
        title,
        description,
        tags: requirementSnapshot.tags || [],
      });
      return res.data.data;
    },
    onSuccess: (data) => { setAiQuestions(data.questions || []); setChecklist(data.checklist || []); message.success('AI 已分析需求'); setCurrentStep(2); },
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

  const handleCreate = (values: any) => { createMutation.mutate(values); };
  const handleAnswer = (questionId: string, value: string) => { setAnswers(prev => ({ ...prev, [questionId]: value })); };

  const steps = [
    { title: '填写需求', description: '基本信息' },
    { title: 'AI 分析', description: '智能评估' },
    { title: '需求澄清', description: '补充信息' },
  ];

  return (
    <div className="max-w-2xl mx-auto animate-slide-up">
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/my-requirements')}
        className="!rounded-full !mb-5 !h-8 !px-3 !text-[13px] !font-medium !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]">返回我的需求</Button>

      <div className="text-center mb-7">
        <h2 className="text-[22px] font-semibold text-[#1d1d1f] mb-1">提交新需求</h2>
        <p className="text-[13px] text-[#6e6e73]">填写基本信息后，AI 将帮助您完善需求</p>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-6 mb-5">
        <Steps current={currentStep} items={steps} className="mb-8" />

        {currentStep === 0 && (
          <Form form={form} onFinish={handleCreate} layout="vertical" requiredMark={false}>
            <Form.Item name="title" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求标题</span>} rules={[{ required: true, message: '请输入标题' }]}>
              <Input placeholder="简洁描述您的设计需求" className="input-apple" />
            </Form.Item>
            <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">需求描述</span>} rules={[{ required: true, message: '请输入描述' }]}>
              <Input.TextArea rows={4} placeholder="详细描述设计需求，包括目标、场景、约束等"
                className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
            </Form.Item>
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
                className="!h-11 !rounded-full !bg-[#1d1d1f] !border-0 !font-medium !text-[14px] hover:!bg-[#333336] transition-all duration-200">保存并继续</Button>
            </Form.Item>
          </Form>
        )}

        {currentStep === 1 && (
          <div className="text-center py-10">
            <div className="w-14 h-14 rounded-2xl bg-[#4c1d95] flex items-center justify-center mx-auto mb-5">
              <RobotOutlined className="text-white text-xl" />
            </div>
            <h3 className="text-[16px] font-semibold text-[#1d1d1f] mb-1.5">AI 需求分析</h3>
            <p className="text-[13px] text-[#6e6e73] mb-6 max-w-sm mx-auto">AI 将对照设计需求检查清单，分析您的需求完整度，并生成需要补充的问题。</p>
            <Button type="primary" icon={<RobotOutlined />} onClick={() => analyzeMutation.mutate()} loading={analyzeMutation.isPending} size="large"
              className="!h-11 !rounded-full !px-7 !bg-[#4c1d95] !border-0 !font-medium hover:!bg-[#3b0764]">开始 AI 分析</Button>

            {checklist.length > 0 && (
              <div className="mt-7 text-left max-w-md mx-auto">
                <h4 className="text-[13px] font-semibold text-[#1d1d1f] mb-2.5">需求完整度检查</h4>
                <div className="space-y-1.5">
                  {checklist.map((item: any) => (
                    <div key={item.id} className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#f5f5f7]">
                      <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                        item.status === 'hit' ? 'bg-[#34c759]' : item.status === 'partial' ? 'bg-[#ff9f0a]' : 'bg-[#ff3b30]'
                      }`} />
                      <span className="text-[13px] text-[#1d1d1f]">{item.name}</span>
                      <Tag className="tag-pill !ml-auto" style={{
                        backgroundColor: item.status === 'hit' ? '#34c75912' : item.status === 'partial' ? '#ff9f0a12' : '#ff3b3012',
                        color: item.status === 'hit' ? '#34c759' : item.status === 'partial' ? '#ff9f0a' : '#ff3b30',
                      }}>
                        {item.status === 'hit' ? '已满足' : item.status === 'partial' ? '部分满足' : '待补充'}
                      </Tag>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {currentStep === 2 && (
          <div>
            <Alert message="AI 澄清环节" description="请回答以下问题，帮助设计师更好地理解您的需求。" type="info" showIcon
              className="!rounded-xl !mb-5 !border-[#4c1d95]/15 !bg-[#4c1d95]/5" />

            <div className="space-y-4">
              {aiQuestions.map((q: any, idx: number) => (
                <div key={q.id} className="bg-[#f5f5f7] rounded-xl p-4">
                  <div className="flex items-start gap-2.5 mb-2.5">
                    <div className="w-6 h-6 rounded-full bg-[#4c1d95] flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">{idx + 1}</div>
                    <div>
                      <p className="text-[13px] font-medium text-[#1d1d1f]">{q.question}</p>
                      {q.options && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {q.options.map((opt: string) => (
                            <Button key={opt} size="small" onClick={() => handleAnswer(q.checklistId, opt)}
                              className={`!rounded-full !text-[12px] !h-7 !px-3 ${
                                answers[q.checklistId] === opt
                                  ? '!bg-[#4c1d95] !text-white !border-[#4c1d95]'
                                  : '!bg-white !text-[#1d1d1f] !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95] hover:!text-[#4c1d95]'
                              }`}>{opt}</Button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <Input.TextArea value={answers[q.checklistId] || ''} onChange={(e) => handleAnswer(q.checklistId, e.target.value)}
                    placeholder="请输入您的回答..." rows={2}
                    className="!rounded-lg !bg-white !border-transparent focus:!border-[#4c1d95]/30 transition-all" />
                </div>
              ))}
            </div>

            <div className="mt-6 flex gap-2.5">
              <Button onClick={() => setCurrentStep(1)}
                className="!rounded-full !h-10 !px-5 !font-medium !border-[rgba(0,0,0,0.08)] hover:!border-[#4c1d95]">上一步</Button>
              <Button type="primary" icon={<SendOutlined />} onClick={() => submitClarificationMutation.mutate()} loading={submitClarificationMutation.isPending}
                className="!rounded-full !h-10 !px-5 !font-medium !bg-[#4c1d95] !border-0 hover:!bg-[#3b0764]">提交澄清结果</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SubmitRequirement;
