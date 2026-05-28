import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';

const statusColumns = [
  { key: 'draft', title: '草稿', color: '#aeaeb2' },
  { key: 'clarifying', title: 'AI澄清中', color: '#4c1d95' },
  { key: 'clarified', title: '已澄清', color: '#34c759' },
  { key: 'pending_review', title: '待初审', color: '#ff9f0a' },
  { key: 'full_doc_ready', title: '文档就绪', color: '#5856d6' },
  { key: 'designing', title: '设计中', color: '#007aff' },
  { key: 'design_review', title: '审核中', color: '#ff9f0a' },
  { key: 'design_rejected', title: '被退回', color: '#ff3b30' },
  { key: 'pending_acceptance', title: '待验收', color: '#ff9f0a' },
  { key: 'completed', title: '已完成', color: '#34c759' },
];

const priorityColors: Record<string, string> = {
  urgent: '#ff3b30', high: '#ff9f0a', medium: '#007aff', low: '#aeaeb2',
};

const priorityLabels: Record<string, string> = {
  urgent: '紧急', high: '高', medium: '中', low: '低',
};

const Kanban: React.FC = () => {
  const navigate = useNavigate();

  const { data: kanbanData } = useQuery({
    queryKey: ['kanban'],
    queryFn: async () => {
      const res = await api.get('/dashboard/kanban');
      return res.data.data;
    },
  });

  const getColumnItems = (status: string) => {
    return kanbanData?.filter((item: any) => item.status === status) || [];
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-5">
        <h2 className="text-[22px] font-semibold text-[#1d1d1f]">看板视图</h2>
        <p className="text-[13px] text-[#6e6e73] mt-0.5">以看板形式追踪所有需求状态</p>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {statusColumns.map((column) => {
          const items = getColumnItems(column.key);
          return (
            <div key={column.key} className="min-w-[280px] flex-shrink-0">
              {/* Column Header */}
              <div className="flex items-center gap-2 mb-2.5 px-1">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: column.color }} />
                <span className="font-semibold text-[13px] text-[#1d1d1f]">{column.title}</span>
                <span className="ml-auto text-[11px] font-medium text-[#aeaeb2] bg-[#f5f5f7] px-2 py-0.5 rounded-full">
                  {items.length}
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
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full"
                        style={{ backgroundColor: `${priorityColors[item.priority] || '#aeaeb2'}12`, color: priorityColors[item.priority] || '#aeaeb2' }}>
                        {priorityLabels[item.priority] || '低'}
                      </span>
                      {item.deadline && (
                        <span className="text-[10px] text-[#aeaeb2] font-medium">{item.deadline}</span>
                      )}
                    </div>
                    {item.designer_name && (
                      <div className="text-[11px] text-[#aeaeb2] font-medium">{item.designer_name}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Kanban;
