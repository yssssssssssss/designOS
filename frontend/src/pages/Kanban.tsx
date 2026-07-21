import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';
import {
  getRequirementPriorityMeta,
  kanbanStatusOrder,
  requirementStatusMeta,
} from '../utils/requirementMeta';

const Kanban: React.FC = () => {
  const navigate = useNavigate();
  const [search, setSearch] = React.useState('');
  const limitPerStatus = 20;

  const { data: kanbanResponse } = useQuery({
    queryKey: ['kanban', { search, limitPerStatus }],
    queryFn: async () => {
      const res = await api.get('/dashboard/kanban', {
        params: {
          q: search || undefined,
          limitPerStatus,
        },
      });
      return res.data;
    },
  });

  const kanbanData = kanbanResponse?.data || [];
  const statusCounts = kanbanResponse?.meta?.statusCounts || {};
  const totalCount = kanbanResponse?.meta?.total ?? kanbanData.length;

  const getColumnItems = (status: string) => {
    return kanbanData.filter((item: any) => item.status === status);
  };

  const getStatusTotal = (status: string) => {
    return statusCounts[status] ?? getColumnItems(status)[0]?.status_total ?? getColumnItems(status).length;
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">看板视图</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">以看板形式追踪所有需求状态</p>
        </div>
        <div className="rounded-full border border-[rgba(0,0,0,0.06)] bg-white px-4 py-2 text-right shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="text-[11px] font-medium text-[#86868b]">当前筛选任务数</div>
          <div className="text-[22px] font-semibold leading-tight text-[#1d1d1f]">{totalCount}</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
        <Input
          allowClear
          placeholder="搜索需求标题、描述或负责人..."
          prefix={<SearchOutlined className="text-[#aeaeb2]" />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="!rounded-full !h-10 !bg-[#f5f5f7] !border-transparent !text-[13px] focus:!border-[#4c1d95]/25 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all"
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5 xl:grid-cols-10 mb-5">
        {kanbanStatusOrder.map((statusKey) => {
          const status = requirementStatusMeta[statusKey];
          const count = getStatusTotal(statusKey);
          return (
            <div
              key={statusKey}
              className="rounded-2xl border border-[rgba(0,0,0,0.04)] bg-white px-3 py-3 shadow-card"
            >
              <div className="mb-2 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: status.color }} />
                <span className="truncate text-[11px] font-medium text-[#6e6e73]">{status.shortLabel}</span>
              </div>
              <div className="text-[24px] font-semibold leading-none text-[#1d1d1f]">{count}</div>
            </div>
          );
        })}
      </div>

      <div className="flex gap-3 overflow-x-auto pb-4">
        {kanbanStatusOrder.map((statusKey) => {
          const column = requirementStatusMeta[statusKey];
          const items = getColumnItems(statusKey);
          const total = getStatusTotal(statusKey);
          return (
            <div key={statusKey} className="min-w-[280px] flex-shrink-0">
              {/* Column Header */}
              <div className="flex items-center gap-2 mb-2.5 px-1">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: column.color }} />
                <span className="font-semibold text-[13px] text-[#1d1d1f]">{column.shortLabel}</span>
                <span className="ml-auto text-[11px] font-medium text-[#aeaeb2] bg-[#f5f5f7] px-2 py-0.5 rounded-full">
                  {total}
                </span>
              </div>
              {/* Column Body */}
              <div className="space-y-2.5">
                {items.map((item: any) => (
                  <div key={item.id}
                    className="bg-white rounded-xl border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 cursor-pointer p-3.5 group"
                    onClick={() => navigate(`/requirements/${item.id}`)}>
                    <div className="font-medium text-[13px] text-[#1d1d1f] mb-2 line-clamp-2 leading-snug">
                      {item.title}
                    </div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      {(() => {
                        const priority = getRequirementPriorityMeta(item.priority);
                        return (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full"
                            style={{ backgroundColor: priority.bg, color: priority.color }}>
                            {priority.label}
                          </span>
                        );
                      })()}
                      {item.deadline && (
                        <span className="text-[10px] text-[#aeaeb2] font-medium">{item.deadline}</span>
                      )}
                    </div>
                    {item.designer_name && (
                      <div className="text-[11px] text-[#aeaeb2] font-medium">{item.designer_name}</div>
                    )}
                  </div>
                ))}
                {total > items.length && (
                  <div className="text-center text-[11px] text-[#aeaeb2] py-2">
                    仅显示最近 {items.length} 条
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Kanban;
