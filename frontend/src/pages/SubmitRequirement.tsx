import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Steps, Card, Button, Input, Tag, Spin, message,
  Timeline, Collapse, Result, Alert, Progress,
} from 'antd';
import {
  RobotOutlined, CheckCircleOutlined, EditOutlined,
  SendOutlined, FileDoneOutlined, BulbOutlined,
} from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import api from '../utils/api';

const { TextArea } = Input;
const { Panel } = Collapse;

// 11节报告结构
const REPORT_SECTIONS = [
  '需求摘要',
  '业务目标',
  '用户场景',
  '关键设计问题',
  '页面信息架构建议',
  '外部竞品参考',
  '内部优质案例',
  '推荐组件与 Token',
  '页面状态清单',
  '风险与待确认问题',
  'AI 生成设计稿 Prompt',
];

interface ChecklistItem {
  id: string;
  name: string;
  status: 'hit' | 'partial' | 'missing';
}

interface ClarifyQuestion {
  id: string;
  checklistId: string;
  question: string;
  options?: string[];
  answer?: string;
  skipped?: boolean;
}

const SubmitRequirement: React.FC = () => {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(0);
  const [title, setTitle] = useState('');
  const [rawDesc, setRawDesc] = useState('');
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [questions, setQuestions] = useState<ClarifyQuestion[]>([]);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [reportSections, setReportSections] = useState<string[]>([]);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editContent, setEditContent] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);

  // Step 1 -> 2: 调用真实AI分析需求
  const analyzeMutation = useMutation({
    mutationFn: async (data: { title: string; description: string }) => {
      setAiError(null);
      const res = await api.post('/requirements/clarify-session', data);
      return res.data.data;
    },
    onSuccess: (data) => {
      setChecklist(data.checklist || []);
      setQuestions(data.questions || []);
      setCurrentQIdx(0);
      setCurrentStep(1);
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error || 'AI 分析失败，请检查网络或稍后重试';
      setAiError(msg);
      message.error(msg);
    },
  });

  // Step 2 -> 3: 调用真实AI生成报告
  const generateReportMutation = useMutation({
    mutationFn: async (answers: ClarifyQuestion[]) => {
      setAiError(null);
      const res = await api.post('/requirements/clarify-session/generate-report', {
        title,
        description: rawDesc,
        answers: answers.map((q) => ({
          checklistId: q.checklistId,
          question: q.question,
          answer: q.answer,
        })),
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      const rawReport = data.report || '';
      // 清理顶层 # 标题，然后按 ## 1. ## 2. ... 分割
      let cleaned = rawReport.replace(/^#\s+.*\n+/m, '');
      const sections: string[] = [];
      const regex = /##\s+\d+[\.\、\s]\s*[^\n]*/g;
      let match;
      const indices: number[] = [];
      while ((match = regex.exec(cleaned)) !== null) {
        indices.push(match.index);
      }
      for (let i = 0; i < indices.length; i++) {
        const start = indices[i];
        const end = i < indices.length - 1 ? indices[i + 1] : cleaned.length;
        sections.push(cleaned.slice(start, end).trim());
      }
      // 兜底
      if (sections.length === 0) {
        sections.push(cleaned || rawReport);
      }
      setReportSections(sections);
      setCurrentStep(2);
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error || '报告生成失败，请稍后重试';
      setAiError(msg);
      message.error(msg);
    },
  });

  // Step 3 -> 4: 提交最终需求
  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/requirements', {
        title,
        description: rawDesc,
        priority: 'medium',
        analysisReport: reportSections.join('\n\n---\n\n'),
        fullCycleDoc: reportSections.join('\n\n---\n\n'),
      });
      return res.data;
    },
    onSuccess: () => {
      message.success('需求提交成功！');
      setCurrentStep(3);
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '提交失败');
    },
  });

  const handleStartClarify = () => {
    if (!title.trim() || !rawDesc.trim()) {
      message.warning('请填写需求标题和描述');
      return;
    }
    analyzeMutation.mutate({ title, description: rawDesc });
  };

  const handleAnswer = (skipped = false) => {
    const newQuestions = [...questions];
    newQuestions[currentQIdx] = {
      ...newQuestions[currentQIdx],
      answer: skipped ? '（待业务方确认）' : answerInput,
      skipped,
    };
    setQuestions(newQuestions);
    setAnswerInput('');

    if (currentQIdx < questions.length - 1) {
      setCurrentQIdx(currentQIdx + 1);
    } else {
      // 全部回答完毕，更新 checklist 并生成报告
      const updatedChecklist = checklist.map((item) => {
        const q = newQuestions.find((qq) => qq.checklistId === item.id);
        if (q && !q.skipped) {
          return { ...item, status: 'hit' as const };
        }
        return item;
      });
      setChecklist(updatedChecklist);
      generateReportMutation.mutate(newQuestions);
    }
  };

  const handleEditSection = (idx: number) => {
    setEditingIdx(idx);
    setEditContent(reportSections[idx]);
  };

  const handleSaveSection = () => {
    if (editingIdx === null) return;
    const newReport = [...reportSections];
    newReport[editingIdx] = editContent;
    setReportSections(newReport);
    setEditingIdx(null);
    message.success('已保存修改');
  };

  // 计算核对表进度
  const progressPercent = checklist.length > 0
    ? Math.round((checklist.filter((c) => c.status === 'hit').length / checklist.length) * 100)
    : 0;

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <BulbOutlined className="text-2xl text-primary" />
        <h2 className="text-2xl font-bold m-0">提交新需求</h2>
      </div>

      {aiError && (
        <Alert
          message="AI 服务异常"
          description={aiError}
          type="error"
          showIcon
          closable
          className="mb-4"
          onClose={() => setAiError(null)}
        />
      )}

      <Steps
        current={currentStep}
        items={[
          { title: '初始描述', icon: <EditOutlined /> },
          { title: 'AI 澄清', icon: <RobotOutlined /> },
          { title: '确认报告', icon: <FileDoneOutlined /> },
          { title: '提交完成', icon: <CheckCircleOutlined /> },
        ]}
        className="mb-8"
      />

      {/* 步骤1: 初始描述 */}
      {currentStep === 0 && (
        <Card
          title={<span className="text-lg font-medium">步骤 1：描述你的需求</span>}
          className="shadow-sm"
        >
          <div className="space-y-5">
            <div>
              <label className="block text-sm font-medium mb-2 text-gray-700">
                需求标题 <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="例如：首页改版 Banner 区域优化"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                size="large"
                className="rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2 text-gray-700">
                原始需求描述 <span className="text-red-500">*</span>
              </label>
              <TextArea
                placeholder="粘贴 PRD、会议纪要、或口述需求... AI 会帮你分析和补全"
                value={rawDesc}
                onChange={(e) => setRawDesc(e.target.value)}
                rows={8}
                className="rounded-lg"
              />
              <p className="text-xs text-gray-400 mt-2">
                支持粘贴文档、截图描述、甚至零散的想法，AI 会逐项分析并追问缺失信息。
              </p>
            </div>
            <Button
              type="primary"
              size="large"
              icon={<RobotOutlined />}
              onClick={handleStartClarify}
              loading={analyzeMutation.isPending}
              disabled={!title.trim() || !rawDesc.trim()}
              className="rounded-lg"
            >
              {analyzeMutation.isPending ? 'AI 分析中...' : '开始 AI 澄清'}
            </Button>
          </div>
        </Card>
      )}

      {/* 步骤2: AI 澄清 */}
      {currentStep === 1 && (
        <div className="space-y-4">
          {/* 核对表 */}
          <Card
            title={<span className="font-medium">需求信息核对表</span>}
            size="small"
            className="shadow-sm"
          >
            <Progress percent={progressPercent} size="small" className="mb-3" />
            <div className="flex flex-wrap gap-2">
              {checklist.map((item) => (
                <Tag
                  key={item.id}
                  color={item.status === 'hit' ? 'success' : item.status === 'partial' ? 'warning' : 'error'}
                  className="px-3 py-1 text-sm"
                >
                  {item.status === 'hit' ? '✅' : item.status === 'partial' ? '🟡' : '❌'} {item.name}
                </Tag>
              ))}
            </div>
          </Card>

          {/* 当前问题 */}
          {currentQIdx < questions.length && (
            <Card
              title={
                <span className="flex items-center gap-2">
                  <RobotOutlined />
                  AI 追问（{currentQIdx + 1} / {questions.length}）
                </span>
              }
              className="shadow-sm"
            >
              <div className="mb-4">
                <div className="bg-blue-50 rounded-lg p-4 mb-4">
                  <p className="text-base font-medium text-blue-900 m-0">
                    {questions[currentQIdx].question}
                  </p>
                </div>
                {questions[currentQIdx].options && questions[currentQIdx].options!.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-4">
                    {questions[currentQIdx].options!.map((opt) => (
                      <Button
                        key={opt}
                        size="middle"
                        onClick={() => setAnswerInput(opt)}
                        type={answerInput === opt ? 'primary' : 'default'}
                        className="rounded-full"
                      >
                        {opt}
                      </Button>
                    ))}
                  </div>
                )}
                <TextArea
                  placeholder="请输入你的回答..."
                  value={answerInput}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  rows={3}
                  className="rounded-lg"
                />
              </div>
              <div className="flex gap-3">
                <Button onClick={() => handleAnswer(true)} size="large" className="rounded-lg">
                  跳过
                </Button>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  onClick={() => handleAnswer(false)}
                  disabled={!answerInput.trim()}
                  size="large"
                  className="rounded-lg"
                >
                  提交回答
                </Button>
              </div>
            </Card>
          )}

          {/* 已回答的问题 */}
          {questions.some((q) => q.answer) && (
            <Card title="已回答" size="small" className="shadow-sm">
              <Timeline>
                {questions.filter((q) => q.answer).map((q) => (
                  <Timeline.Item key={q.id}>
                    <p className="text-sm text-gray-500 mb-1">{q.question}</p>
                    <p className="text-sm font-medium text-gray-800">{q.answer}</p>
                  </Timeline.Item>
                ))}
              </Timeline>
            </Card>
          )}

          {generateReportMutation.isPending && (
            <Card className="text-center py-12 shadow-sm">
              <Spin size="large" />
              <p className="mt-4 text-gray-500 text-base">AI 正在生成设计分析报告...</p>
              <p className="text-xs text-gray-400 mt-1">这可能需要 10-30 秒</p>
            </Card>
          )}
        </div>
      )}

      {/* 步骤3: 确认报告 */}
      {currentStep === 2 && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-lg font-bold m-0">设计分析报告</h3>
              <p className="text-xs text-gray-400 mt-1">共 {REPORT_SECTIONS.length} 节，可逐节修改后提交</p>
            </div>
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
              size="large"
              className="rounded-lg"
            >
              确认并提交需求
            </Button>
          </div>

          <Collapse defaultActiveKey={['0']} className="shadow-sm">
            {reportSections.map((section, idx) => {
              const sectionTitle = REPORT_SECTIONS[idx] || `第 ${idx + 1} 节`;
              return (
                <Panel
                  header={
                    <div className="flex items-center justify-between w-full pr-8">
                      <span className="font-medium">
                        {idx + 1}. {sectionTitle}
                      </span>
                      <Button
                        type="link"
                        size="small"
                        icon={<EditOutlined />}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditSection(idx);
                        }}
                      >
                        修改
                      </Button>
                    </div>
                  }
                  key={idx.toString()}
                >
                  {editingIdx === idx ? (
                    <div className="space-y-2">
                      <TextArea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        rows={10}
                        className="rounded-lg font-mono text-sm"
                      />
                      <div className="flex gap-2">
                        <Button type="primary" size="small" onClick={handleSaveSection} className="rounded-lg">
                          保存
                        </Button>
                        <Button size="small" onClick={() => setEditingIdx(null)} className="rounded-lg">
                          取消
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="prose prose-sm max-w-none whitespace-pre-wrap text-gray-700 leading-relaxed">
                      {section}
                    </div>
                  )}
                </Panel>
              );
            })}
          </Collapse>
        </div>
      )}

      {/* 步骤4: 提交完成 */}
      {currentStep === 3 && (
        <Result
          status="success"
          title="需求提交成功！"
          subTitle="设计团队已收到你的需求，可以在「我的需求」中查看进度。"
          extra={[
            <Button type="primary" key="list" size="large" className="rounded-lg" onClick={() => navigate('/my-requirements')}>
              返回我的需求
            </Button>,
            <Button key="new" size="large" className="rounded-lg" onClick={() => {
              setCurrentStep(0);
              setTitle('');
              setRawDesc('');
              setChecklist([]);
              setQuestions([]);
              setReportSections([]);
              setAiError(null);
            }}>
              再提一个需求
            </Button>,
          ]}
        />
      )}
    </div>
  );
};

export default SubmitRequirement;
