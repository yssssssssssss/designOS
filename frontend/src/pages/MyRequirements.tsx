import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Popconfirm, Spin, message } from 'antd';
import {
  PlusOutlined, EyeOutlined, DeleteOutlined, FileTextOutlined,
  ClockCircleOutlined, CheckCircleOutlined, RocketOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';

const statusConfig: Record<string, { color: string; text: string; icon: React.ReactNode }> = {
  draft: { color: '#aeaeb2', text: '草稿', icon: <FileTextOutlined /> },
  clarifying: { color: '#4c1d95', text: 'AI澄清中', icon: <ClockCircleOutlined /> },
  clarified: { color: '#34c759', text: '已澄清', icon: <CheckCircleOutlined /> },
  pending_review: { color: '#ff9f0a', text: '待初审', icon: <ClockCircleOutlined /> },
  review_rejected: { color: '#ff3b30', text: '初审退回', icon: <FileTextOutlined /> },
  full_doc_ready: { color: '#5856d6', text: '文档就绪', icon: <CheckCircleOutlined /> },
  designing: { color: '#007aff', text: '设计中', icon: <RocketOutlined /> },
  design_review: { color: '#ff9f0a', text: '审核中', icon: <ClockCircleOutlined /> },
  design_rejected: { color: '#ff3b30', text: '被退回', icon: <FileTextOutlined /> },
  pending_acceptance: { color: '#ff9f0a', text: '待验收', icon: <ClockCircleOutlined /> },
  completed: { color: '#34c759', text: '已完成', icon: <CheckCircleOutlined /> },
};

const priorityConfig: Record<string, { color: string; bg: string; label: string }> = {
  urgent: { color: '#ff3b30', bg: '#ff3b3012', label: '紧急' },
  high: { color: '#ff9f0a', bg: '#ff9f0a12', label: '高' },
  medium: { color: '#007aff', bg: '#007aff12', label: '中' },
  low: { color: '#aeaeb2', bg: '#aeaeb212', label: '低' },
};

const MyRequirements: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: requirements, isLoading } = useQuery({
    queryKey: ['my-requirements'],
    queryFn: async () => {
      const res = await api.get('/requirements?mine=true');
      return res.data.data;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/requirements/${id}`),
    onSuccess: () => {
      message.success('需求已删除');
      queryClient.invalidateQueries({ queryKey: ['my-requirements'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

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
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-5">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">我的需求</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">管理你提交的所有设计需求</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/submit-requirement')}
          className="!rounded-full !h-9 !px-5 !bg-[#1d1d1f] !border-0 !font-medium !text-[13px] hover:!bg-[#333336] transition-all duration-200">
          提交新需求
        </Button>
      </div>

      {/* Stats */}
      {stats.total > 0 && (
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: '全部需求', value: stats.total, icon: <FileTextOutlined />, accent: '#4c1d95' },
            { label: '进行中', value: stats.inProgress, icon: <RocketOutlined />, accent: '#ff9f0a' },
            { label: '已完成', value: stats.completed, icon: <CheckCircleOutlined />, accent: '#34c759' },
          ].map((s) => (
            <div key={s.label} className="bg-white rounded-2xl p-4 border border-[rgba(0,0,0,0.04)] shadow-card">
              <div className="flex items-center gap-2.5 mb-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-sm"
                  style={{ backgroundColor: `${s.accent}10`, color: s.accent }}>
                  {s.icon}
                </div>
                <span className="text-[12px] text-[#6e6e73] font-medium">{s.label}</span>
              </div>
              <div className="text-[24px] font-semibold text-[#1d1d1f] leading-none">{s.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {requirements?.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card text-center py-16">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <div>
                <p className="text-[14px] font-medium text-[#1d1d1f]">还没有提交过需求</p>
                <p className="text-[13px] text-[#6e6e73] mt-0.5">使用 AI 辅助提交你的第一个设计需求</p>
              </div>
            }
          >
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/submit-requirement')}
              className="!rounded-full !h-9 !px-5 !bg-[#1d1d1f] !border-0 !font-medium !text-[13px] hover:!bg-[#333336] mt-3">
              提交第一个需求
            </Button>
          </Empty>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {requirements.map((req: any) => {
            const status = statusConfig[req.status] || statusConfig.draft;
            const priority = priorityConfig[req.priority] || priorityConfig.medium;
            return (
              <div key={req.id}
                className="group bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 cursor-pointer p-4"
                onClick={() => navigate(`/requirements/${req.id}`)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <h3 className="text-[14px] font-semibold text-[#1d1d1f] truncate">{req.title}</h3>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: priority.bg, color: priority.color }}>
                        {priority.label}
                      </span>
                    </div>
                    <p className="text-[13px] text-[#6e6e73] line-clamp-2 mb-2 leading-relaxed">
                      {req.description || '暂无描述'}
                    </p>
                    <div className="flex items-center gap-3 text-[12px] text-[#aeaeb2]">
                      <span className="flex items-center gap-1"><ClockCircleOutlined className="text-[10px]" />{req.deadline || '无截止日期'}</span>
                      <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: status.color }} />{status.text}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Button type="primary" ghost size="small" icon={<EyeOutlined />}
                      className="!rounded-full !h-7 !px-3 !text-[12px] !font-medium !border-[#4c1d95] !text-[#4c1d95] hover:!bg-[#4c1d95] hover:!text-white"
                      onClick={(e) => { e.stopPropagation(); navigate(`/requirements/${req.id}`); }}>查看</Button>
                    <Popconfirm
                      title="删除需求"
                      description="删除后不可恢复，确定继续吗？"
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={(e) => { e?.stopPropagation(); deleteMutation.mutate(req.id); }}
                      onCancel={(e) => e?.stopPropagation()}
                    >
                      <Button danger size="small" icon={<DeleteOutlined />}
                        loading={deleteMutation.isPending}
                        className="!rounded-full !h-7 !px-3 !text-[12px] !font-medium"
                        onClick={(e) => e.stopPropagation()}>删除</Button>
                    </Popconfirm>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyRequirements;
