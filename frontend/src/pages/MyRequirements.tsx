import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Tag, Empty, Spin, Card, Badge, Statistic } from 'antd';
import {
  PlusOutlined, EyeOutlined, FileTextOutlined,
  ClockCircleOutlined, CheckCircleOutlined, RocketOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';

const MyRequirements: React.FC = () => {
  const navigate = useNavigate();

  const { data: requirements, isLoading } = useQuery({
    queryKey: ['my-requirements'],
    queryFn: async () => {
      const res = await api.get('/requirements?mine=true');
      return res.data.data;
    },
  });

  const statusConfig: Record<string, { color: string; text: string; icon: React.ReactNode }> = {
    draft: { color: 'default', text: '草稿', icon: <FileTextOutlined /> },
    clarifying: { color: 'processing', text: 'AI澄清中', icon: <ClockCircleOutlined /> },
    clarified: { color: 'cyan', text: '已澄清', icon: <CheckCircleOutlined /> },
    pending_review: { color: 'warning', text: '待初审', icon: <ClockCircleOutlined /> },
    review_rejected: { color: 'error', text: '初审退回', icon: <FileTextOutlined /> },
    full_doc_ready: { color: 'purple', text: '文档就绪', icon: <CheckCircleOutlined /> },
    designing: { color: 'blue', text: '设计中', icon: <RocketOutlined /> },
    design_review: { color: 'orange', text: '审核中', icon: <ClockCircleOutlined /> },
    design_rejected: { color: 'red', text: '被退回', icon: <FileTextOutlined /> },
    pending_acceptance: { color: 'gold', text: '待验收', icon: <ClockCircleOutlined /> },
    completed: { color: 'success', text: '已完成', icon: <CheckCircleOutlined /> },
  };

  const priorityConfig: Record<string, { color: string; label: string }> = {
    urgent: { color: 'red', label: '紧急' },
    high: { color: 'orange', label: '高' },
    medium: { color: 'blue', label: '中' },
    low: { color: 'default', label: '低' },
  };

  const stats = React.useMemo(() => {
    const list = requirements || [];
    return {
      total: list.length,
      inProgress: list.filter((r: any) => ['clarifying', 'designing', 'design_review', 'pending_review'].includes(r.status)).length,
      completed: list.filter((r: any) => r.status === 'completed').length,
    };
  }, [requirements]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Spin size="large" tip="加载中..." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold m-0">我的需求</h2>
          <p className="text-gray-400 text-sm mt-1">管理你提交的所有设计需求</p>
        </div>
        <Button
          type="primary"
          size="large"
          icon={<PlusOutlined />}
          onClick={() => navigate('/submit-requirement')}
          className="rounded-xl"
        >
          提交新需求
        </Button>
      </div>

      {/* Stats */}
      {stats.total > 0 && (
        <div className="grid grid-cols-3 gap-4">
          <Card className="shadow-card rounded-xl" bodyStyle={{ padding: 16 }}>
            <Statistic
              title="全部需求"
              value={stats.total}
              prefix={<FileTextOutlined className="text-primary" />}
              valueStyle={{ color: '#1677ff', fontWeight: 600 }}
            />
          </Card>
          <Card className="shadow-card rounded-xl" bodyStyle={{ padding: 16 }}>
            <Statistic
              title="进行中"
              value={stats.inProgress}
              prefix={<RocketOutlined className="text-warning" />}
              valueStyle={{ color: '#faad14', fontWeight: 600 }}
            />
          </Card>
          <Card className="shadow-card rounded-xl" bodyStyle={{ padding: 16 }}>
            <Statistic
              title="已完成"
              value={stats.completed}
              prefix={<CheckCircleOutlined className="text-success" />}
              valueStyle={{ color: '#52c41a', fontWeight: 600 }}
            />
          </Card>
        </div>
      )}

      {/* Empty State */}
      {requirements?.length === 0 ? (
        <Card className="shadow-card rounded-xl text-center py-16">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <div>
                <p className="text-base font-medium text-gray-600">还没有提交过需求</p>
                <p className="text-sm text-gray-400 mt-1">点击右上角按钮，使用 AI 辅助提交你的第一个设计需求</p>
              </div>
            }
          >
            <Button
              type="primary"
              size="large"
              icon={<PlusOutlined />}
              onClick={() => navigate('/submit-requirement')}
              className="rounded-xl mt-4"
            >
              提交第一个需求
            </Button>
          </Empty>
        </Card>
      ) : (
        /* Requirement Cards */
        <div className="grid grid-cols-1 gap-4">
          {requirements.map((req: any) => {
            const status = statusConfig[req.status] || statusConfig.draft;
            const priority = priorityConfig[req.priority] || priorityConfig.medium;
            return (
              <Card
                key={req.id}
                className="shadow-card rounded-xl hover:shadow-card-hover transition-shadow duration-300 cursor-pointer"
                bodyStyle={{ padding: 20 }}
                onClick={() => navigate(`/requirements/${req.id}`)}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <h3 className="text-base font-semibold m-0 truncate">{req.title}</h3>
                      <Tag color={priority.color} className="text-xs">
                        {priority.label}
                      </Tag>
                    </div>
                    <p className="text-sm text-gray-500 m-0 line-clamp-2 mb-3">
                      {req.description || '暂无描述'}
                    </p>
                    <div className="flex items-center gap-4 text-xs text-gray-400">
                      <span className="flex items-center gap-1">
                        <ClockCircleOutlined />
                        {req.deadline || '无截止日期'}
                      </span>
                      <span className="flex items-center gap-1">
                        {status.icon}
                        <Badge status={status.color as any} text={status.text} />
                      </span>
                    </div>
                  </div>
                  <Button
                    type="primary"
                    ghost
                    size="small"
                    icon={<EyeOutlined />}
                    className="ml-4 rounded-lg shrink-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/requirements/${req.id}`);
                    }}
                  >
                    查看
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyRequirements;
