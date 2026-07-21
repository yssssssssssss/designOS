import React from 'react';
import { Button, Collapse, Form, Input, Space } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';

export type MeetingGoalFormValues = {
  projectId?: string;
  title: string;
  objective: string;
  expectedOutputsText?: string;
  constraintsText?: string;
  successCriteriaText?: string;
};

type Props = {
  loading?: boolean;
  disabled?: boolean;
  onSubmit: (values: MeetingGoalFormValues) => void;
};

const defaultValues: MeetingGoalFormValues = {
  projectId: 'designos',
  title: 'AI 会议工具 V0 评审',
  objective: '确认第一版离线文本 Lab 的交付范围',
  expectedOutputsText: '明确 V0 是否只做离线文本\n确认负责人和截止时间',
  constraintsText: '不接实时 ASR\n不写长期项目记忆',
  successCriteriaText: '能输出决策、行动项和待确认问题',
};

const MeetingGoalPanel: React.FC<Props> = ({ loading, disabled, onSubmit }) => {
  const [form] = Form.useForm<MeetingGoalFormValues>();

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">会议目标</h2>
      </div>
      <Form
        form={form}
        layout="vertical"
        initialValues={defaultValues}
        onFinish={onSubmit}
        disabled={disabled}
      >
        <Form.Item name="projectId" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="title" label="会议标题" rules={[{ required: true, message: '请输入会议标题' }]}>
          <Input className="input-apple" />
        </Form.Item>
        <Form.Item name="objective" label="会议目标" rules={[{ required: true, message: '请输入会议目标' }]}>
          <Input.TextArea className="input-apple" autoSize={{ minRows: 3, maxRows: 5 }} />
        </Form.Item>
        <Form.Item name="successCriteriaText" label="成功标准">
          <Input.TextArea className="input-apple" autoSize={{ minRows: 3, maxRows: 5 }} />
        </Form.Item>
        <Collapse
          bordered={false}
          className="!mb-4 !bg-transparent"
          items={[
            {
              key: 'advanced',
              label: (
                <span className="text-[13px] font-semibold text-[var(--color-text)]">高级设置</span>
              ),
              children: (
                <>
                  <Form.Item name="expectedOutputsText" label="预期产出">
                    <Input.TextArea className="input-apple" autoSize={{ minRows: 2, maxRows: 4 }} />
                  </Form.Item>
                  <Form.Item name="constraintsText" label="约束条件" className="!mb-0">
                    <Input.TextArea className="input-apple" autoSize={{ minRows: 2, maxRows: 4 }} />
                  </Form.Item>
                </>
              ),
            },
          ]}
        />
        <Space className="w-full justify-end">
          <Button
            type="primary"
            htmlType="submit"
            disabled={disabled}
            loading={loading}
            icon={<PlayCircleOutlined />}
            className="!h-10 !rounded-full !px-5 !font-medium"
          >
            创建会议
          </Button>
        </Space>
      </Form>
    </div>
  );
};

export default MeetingGoalPanel;
