import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Tag, Badge } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import api from '../utils/api';

const Kanban: React.FC = () => {
  const navigate = useNavigate();

  const { data: kanbanData } = useQuery({
    queryKey: ['kanban'],
    queryFn: async () => {
      const res = await api.get('/dashboard/kanban');
      return res.data.data;
    },
  });

  const statusColumns = [
    { key: 'draft', title: '草稿', color: '#d9d9d9' },
    { key: 'clarifying', title: 'AI澄清中', color: '#1677ff' },
    { key: 'clarified', title: '已澄清', color: '#13c2c2' },
    { key: 'pending_review', title: '待初审', color: '#faad14' },
    { key: 'full_doc_ready', title: '文档就绪', color: '#722ed1' },
    { key: 'designing', title: '设计中', color: '#1677ff' },
    { key: 'design_review', title: '审核中', color: '#fa8c16' },
    { key: 'design_rejected', title: '被退回', color: '#f5222d' },
    { key: 'pending_acceptance', title: '待验收', color: '#eb2f96' },
    { key: 'completed', title: '已完成', color: '#52c41a' },
  ];

  const getColumnItems = (status: string) => {
    return kanbanData?.filter((item: any) => item.status === status) || [];
  };

  const priorityColors: Record<string, string> = {
    urgent: 'red', high: 'orange', medium: 'blue', low: 'default',
  };

  return (
    <div>
      <h2 className="text-2xl font-bold mb-6">看板视图</h2>
      <div className="flex gap-4 overflow-x-auto pb-4">
        {statusColumns.map((column) => {
          const items = getColumnItems(column.key);
          return (
            <div key={column.key} className="min-w-[280px] flex-shrink-0">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: column.color }} />
                <span className="font-medium">{column.title}</span>
                <Badge count={items.length} showZero className="ml-auto" />
              </div>
              <div className="space-y-2">
                {items.map((item: any) => (
                  <Card
                    key={item.id}
                    size="small"
                    className="cursor-pointer hover:shadow-md transition-shadow"
                    onClick={() => navigate(`/requirements/${item.id}`)}
                  >
                    <div className="font-medium mb-2">{item.title}</div>
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <Tag color={priorityColors[item.priority]}>
                        {item.priority === 'urgent' ? '紧急' : item.priority === 'high' ? '高' : item.priority === 'medium' ? '中' : '低'}
                      </Tag>
                      {item.deadline && (
                        <span>{format(new Date(item.deadline), 'MM-dd')}</span>
                      )}
                    </div>
                    <div className="mt-2 text-xs text-gray-400">
                      {item.designer_name && <span>设计师: {item.designer_name}</span>}
                    </div>
                  </Card>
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
