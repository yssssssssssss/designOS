import React from 'react';
import { Card, Statistic, Row, Col, Timeline, Tag } from 'antd';
import { FileTextOutlined, CheckCircleOutlined, ClockCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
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

  const { data: activities } = useQuery({
    queryKey: ['dashboard-activity'],
    queryFn: async () => {
      const res = await api.get('/dashboard/activity?limit=10');
      return res.data.data;
    },
  });

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      completed: 'green',
      inProgress: 'blue',
      pending: 'orange',
    };
    return colors[status] || 'default';
  };

  const getStatusText = (status: string) => {
    const texts: Record<string, string> = {
      completed: '已完成',
      inProgress: '进行中',
      pending: '待处理',
    };
    return texts[status] || status;
  };

  return (
    <div>
      <h2 className="text-2xl font-bold mb-6">数据概览</h2>
      <Row gutter={16} className="mb-6">
        <Col span={6}>
          <Card>
            <Statistic
              title="总需求数"
              value={stats?.total || 0}
              prefix={<FileTextOutlined />}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic
              title="已完成"
              value={stats?.completed || 0}
              prefix={<CheckCircleOutlined className="text-green-500" />}
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic
              title="进行中"
              value={stats?.inProgress || 0}
              prefix={<ClockCircleOutlined className="text-blue-500" />}
              valueStyle={{ color: '#1677ff' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic
              title="待处理"
              value={stats?.pending || 0}
              prefix={<ExclamationCircleOutlined className="text-orange-500" />}
              valueStyle={{ color: '#faad14' }}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col span={12}>
          <Card title="状态分布">
            <div className="flex flex-wrap gap-2">
              {stats?.statusBreakdown?.map((item: any) => (
                <Tag key={item.status} color={getStatusColor(item.status)}>
                  {item.status}: {item.count}
                </Tag>
              ))}
            </div>
          </Card>
        </Col>
        <Col span={12}>
          <Card title="最近动态" className="h-full">
            <Timeline mode="left">
              {activities?.map((activity: any) => (
                <Timeline.Item key={activity.id}>
                  <div className="text-sm">
                    <span className="font-medium">{activity.actor_name}</span>
                    {' '}{activity.action === 'create' ? '创建了' : 
                      activity.action === 'status_change' ? '更新了状态' :
                      activity.action === 'submit_design' ? '提交了设计' :
                      activity.action === 'generate_analysis' ? '生成了分析报告' : '操作了'}
                    {' '}
                    <span className="text-primary">{activity.requirement_title}</span>
                    {activity.new_status && (
                      <Tag color={getStatusColor(activity.new_status)} className="ml-2">
                        {getStatusText(activity.new_status)}
                      </Tag>
                    )}
                  </div>
                </Timeline.Item>
              ))}
            </Timeline>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default Dashboard;
