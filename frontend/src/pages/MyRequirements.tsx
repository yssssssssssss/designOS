import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Input, Pagination, Popconfirm, Spin, message } from 'antd';
import {
  PlusOutlined, EyeOutlined, DeleteOutlined, FileTextOutlined, SearchOutlined,
  ClockCircleOutlined, CheckCircleOutlined, RocketOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { getRequirementPriorityMeta, getRequirementStatusMeta } from '../utils/requirementMeta';

const MyRequirements: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const pageSize = 10;

  const { data: requirementsResponse, isLoading } = useQuery({
    queryKey: ['my-requirements', { page, pageSize, search }],
    queryFn: async () => {
      const res = await api.get('/requirements', {
        params: {
          mine: true,
          page,
          limit: pageSize,
          q: search || undefined,
        },
      });
      return res.data;
    },
  });

  const requirements = requirementsResponse?.data || [];
  const requirementsMeta = requirementsResponse?.meta;

  const { data: statsData } = useQuery({
    queryKey: ['my-requirements-stats'],
    queryFn: async () => {
      const res = await api.get('/dashboard/stats');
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
      total: requirementsMeta?.total || list.length,
      inProgress: statsData?.inProgress || 0,
      completed: statsData?.completed || 0,
    };
  }, [requirements, requirementsMeta?.total, statsData]);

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
          className="btn-primary !h-9 !px-5 !text-[13px]">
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

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4">
        <Input
          allowClear
          placeholder="搜索我的需求标题或描述..."
          prefix={<SearchOutlined className="text-[#aeaeb2]" />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="!rounded-full !h-10 !bg-[#f5f5f7] !border-transparent !text-[13px] focus:!border-[#4c1d95]/25 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all"
        />
      </div>

      {/* Empty State */}
      {requirements.length === 0 ? (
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
              className="btn-primary !h-9 !px-5 !text-[13px] mt-3">
              提交第一个需求
            </Button>
          </Empty>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {requirements.map((req: any) => {
            const status = getRequirementStatusMeta(req.status);
            const priority = getRequirementPriorityMeta(req.priority);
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
                      <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: status.color }} />{status.shortLabel}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Button size="small" icon={<EyeOutlined />}
                      className="btn-outline-accent !h-7 !px-3 !text-[12px]"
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
                        className="btn-danger-ghost !h-7 !px-3 !text-[12px]"
                        onClick={(e) => e.stopPropagation()}>删除</Button>
                    </Popconfirm>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(requirementsMeta?.total || 0) > pageSize && (
        <div className="flex justify-end">
          <Pagination
            current={page}
            pageSize={pageSize}
            total={requirementsMeta?.total || 0}
            showSizeChanger={false}
            onChange={setPage}
          />
        </div>
      )}
    </div>
  );
};

export default MyRequirements;
