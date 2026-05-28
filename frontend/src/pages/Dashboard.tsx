import React from 'react';
import { Row, Col, Table, Tag } from 'antd';
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  TeamOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';

const Dashboard: React.FC = () => {
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: async () => {
      const res = await api.get('/dashboard/stats');
      return res.data.data;
    },
  });

  const { data: recentRequirements } = useQuery({
    queryKey: ['recent-requirements'],
    queryFn: async () => {
      const res = await api.get('/requirements?limit=5');
      return res.data.data;
    },
  });

  const statCards = [
    {
      title: '总需求数',
      value: stats?.totalRequirements || 0,
      icon: <FileTextOutlined />,
      accent: '#4c1d95',
    },
    {
      title: '进行中',
      value: stats?.inProgress || 0,
      icon: <ClockCircleOutlined />,
      accent: '#ff9f0a',
    },
    {
      title: '已完成',
      value: stats?.completed || 0,
      icon: <CheckCircleOutlined />,
      accent: '#34c759',
    },
    {
      title: '团队成员',
      value: stats?.totalUsers || 0,
      icon: <TeamOutlined />,
      accent: '#5856d6',
    },
  ];

  const statusColors: Record<string, string> = {
    draft: '#aeaeb2',
    clarifying: '#4c1d95',
    clarified: '#34c759',
    pending_review: '#ff9f0a',
    review_rejected: '#ff3b30',
    full_doc_ready: '#5856d6',
    designing: '#007aff',
    design_review: '#ff9f0a',
    design_rejected: '#ff3b30',
    pending_acceptance: '#ff9f0a',
    completed: '#34c759',
    cancelled: '#aeaeb2',
  };

  const statusTexts: Record<string, string> = {
    draft: '草稿', clarifying: 'AI澄清中', clarified: '已澄清',
    pending_review: '待初审', review_rejected: '初审退回', full_doc_ready: '全周期文档就绪',
    designing: '设计中', design_review: '设计审核中', design_rejected: '设计被退回',
    pending_acceptance: '待验收', completed: '已完成', cancelled: '已取消',
  };

  return (
    <div className="animate-fade-in">
      {/* Stats */}
      <Row gutter={[16, 16]} className="mb-6">
        {statCards.map((card) => (
          <Col xs={24} sm={12} lg={6} key={card.title}>
            <div className="group bg-white rounded-2xl p-5 border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 cursor-default">
              <div className="flex items-center gap-3 mb-3">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-sm"
                  style={{ backgroundColor: `${card.accent}10`, color: card.accent }}
                >
                  {card.icon}
                </div>
                <span className="text-[13px] text-[#6e6e73] font-medium">{card.title}</span>
              </div>
              <div className="text-[28px] font-semibold text-[#1d1d1f] leading-none">
                {card.value}
              </div>
            </div>
          </Col>
        ))}
      </Row>

      {/* Charts Row */}
      <Row gutter={[16, 16]} className="mb-6">
        <Col xs={24} lg={12}>
          <div className="bg-white rounded-2xl p-5 border border-[rgba(0,0,0,0.04)] shadow-card">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-5">需求状态分布</h3>
            <div className="space-y-3">
              {Object.entries(statusTexts).filter(([k]) => !['cancelled'].includes(k)).map(([status, label]) => {
                const count = stats?.statusBreakdown?.[status] || 0;
                const total = stats?.totalRequirements || 1;
                const pct = Math.round((count / total) * 100);
                return (
                  <div key={status}>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: statusColors[status] }} />
                        <span className="text-[13px] text-[#1d1d1f] font-medium">{label}</span>
                      </div>
                      <span className="text-[12px] text-[#6e6e73] font-medium tabular-nums">{count}</span>
                    </div>
                    <div className="h-1.5 bg-[#f5f5f7] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${pct}%`, backgroundColor: statusColors[status] }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Col>

        <Col xs={24} lg={12}>
          <div className="bg-white rounded-2xl p-5 border border-[rgba(0,0,0,0.04)] shadow-card">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-5">设计交付趋势（近6个月）</h3>
            <div className="flex items-end justify-between h-44 gap-2">
              {stats?.monthlyStats?.map((m: any, i: number) => {
                const maxVal = Math.max(...(stats?.monthlyStats?.map((x: any) => x.count) || [1]));
                const height = maxVal ? (m.count / maxVal) * 100 : 0;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-2">
                    <div className="w-full relative group/bar">
                      <div
                        className="w-full rounded-lg bg-[#1d1d1f] opacity-[0.08] group-hover/bar:opacity-[0.18] transition-all duration-300"
                        style={{ height: `${height * 1.4}px`, minHeight: 6 }}
                      />
                      <div className="absolute -top-5 left-1/2 -translate-x-1/2 opacity-0 group-hover/bar:opacity-100 transition-opacity text-[11px] font-semibold text-[#1d1d1f] bg-white px-1.5 py-0.5 rounded-md shadow-sm border border-[rgba(0,0,0,0.04)]">
                        {m.count}
                      </div>
                    </div>
                    <span className="text-[11px] text-[#aeaeb2] font-medium">{m.month}</span>
                  </div>
                );
              }) || (
                <div className="w-full flex items-center justify-center h-44 text-[#aeaeb2] text-[13px]">
                  暂无数据
                </div>
              )}
            </div>
          </div>
        </Col>
      </Row>

      {/* Recent Requirements */}
      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[rgba(0,0,0,0.04)] flex items-center justify-between">
          <h3 className="text-[15px] font-semibold text-[#1d1d1f]">最近更新的需求</h3>
        </div>
        <Table
          dataSource={recentRequirements || []}
          rowKey="id"
          pagination={false}
          className="!border-none"
          columns={[
            { title: '需求标题', dataIndex: 'title', key: 'title', render: (t: string) => <span className="font-medium text-[#1d1d1f] text-[13px]">{t}</span> },
            { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => (
              <Tag className="tag-pill" style={{ backgroundColor: `${statusColors[s]}12`, color: statusColors[s] }}>
                {statusTexts[s]}
              </Tag>
            )},
            { title: '优先级', dataIndex: 'priority', key: 'priority', render: (p: string) => {
              const map: Record<string, { bg: string; color: string; label: string }> = {
                urgent: { bg: '#ff3b3012', color: '#ff3b30', label: '紧急' },
                high: { bg: '#ff9f0a12', color: '#ff9f0a', label: '高' },
                medium: { bg: '#007aff12', color: '#007aff', label: '中' },
                low: { bg: '#aeaeb212', color: '#aeaeb2', label: '低' },
              };
              const c = map[p] || map.medium;
              return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: c.bg, color: c.color }}>{c.label}</span>;
            }},
            { title: '需求方', dataIndex: 'requester_name', key: 'requester', render: (t: string) => <span className="text-[13px] text-[#6e6e73]">{t}</span> },
            { title: '更新时间', dataIndex: 'updated_at', key: 'updated_at', render: (d: string) => <span className="text-[13px] text-[#6e6e73]">{new Date(d).toLocaleDateString()}</span> },
          ]}
        />
      </div>
    </div>
  );
};

export default Dashboard;
