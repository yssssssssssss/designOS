import React, { useState } from 'react';
import { Button, Input, Modal, Form, Popconfirm, Pagination, message } from 'antd';
import { PlusOutlined, SearchOutlined, LinkOutlined, DeleteOutlined, SyncOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

type TaobaoSyncStats = {
  sourceTotal: number;
  analyzedSuccess: number;
  eligible: number;
  read: number;
  synced: number;
  skipped: {
    noAnalysis: number;
    analysisFailed: number;
    noOssUrl: number;
    nonTarget: number;
  };
  lastSyncedAt: string;
};

type CompetitorItem = {
  id: string;
  name: string;
  platform?: string;
  category?: string | null;
  description?: string | null;
  image_url?: string | null;
  tags?: string[];
  metadata?: {
    sourceUrl?: string | null;
    [key: string]: unknown;
  };
};

const CompetitorLibrary: React.FC = () => {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedCompetitor, setSelectedCompetitor] = useState<CompetitorItem | null>(null);
  const [syncStats, setSyncStats] = useState<TaobaoSyncStats | null>(null);
  const [form] = Form.useForm();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canSyncTaobao = user?.role === 'admin' || user?.role === 'design_leader';
  const pageSize = 12;

  const { data: competitorsResponse } = useQuery({
    queryKey: ['competitors', { page, pageSize, search }],
    queryFn: async () => {
      const res = await api.get('/competitors', {
        params: {
          page,
          limit: pageSize,
          q: search || undefined,
        },
      });
      return res.data;
    },
  });

  const competitors: CompetitorItem[] = competitorsResponse?.data || [];
  const competitorsMeta = competitorsResponse?.meta;

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/competitors', data),
    onSuccess: () => { message.success('竞品添加成功'); setIsModalOpen(false); form.resetFields(); queryClient.invalidateQueries({ queryKey: ['competitors'] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '添加失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/competitors/${id}`),
    onSuccess: () => { message.success('已删除'); queryClient.invalidateQueries({ queryKey: ['competitors'] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

  const syncMutation = useMutation({
    mutationFn: () => api.post('/external-sync/taobao', { limit: 200 }),
    onSuccess: (response) => {
      setSyncStats(response.data.data);
      message.success('同步完成');
      queryClient.invalidateQueries({ queryKey: ['competitors'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '同步失败');
    },
  });

  return (
    <div className="animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-5">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">竞品库</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">收集和管理竞品参考</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canSyncTaobao && (
            <Button icon={<SyncOutlined spin={syncMutation.isPending} />} onClick={() => syncMutation.mutate()} loading={syncMutation.isPending}
              className="btn-ghost !h-9 !px-4 !text-[13px]">同步 ai-taobao-app 数据</Button>
          )}
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}
            className="btn-primary !h-9 !px-5 !text-[13px]">添加竞品</Button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
        <Input placeholder="搜索竞品名称或标签..." prefix={<SearchOutlined className="text-[#aeaeb2]" />}
          value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="!rounded-full !h-10 !bg-[#f5f5f7] !border-transparent !text-[13px] focus:!border-[#4c1d95]/25 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all" />
      </div>

      {syncStats && (
        <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
            <p className="text-[13px] font-medium text-[#1d1d1f]">ai-taobao-app 同步状态</p>
            <p className="text-[11px] text-[#8e8e93]">{new Date(syncStats.lastSyncedAt).toLocaleString()}</p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[12px]">
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2"><span className="text-[#6e6e73]">源库截图</span><strong className="block text-[#1d1d1f] text-[15px]">{syncStats.sourceTotal}</strong></div>
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2"><span className="text-[#6e6e73]">分析成功</span><strong className="block text-[#1d1d1f] text-[15px]">{syncStats.analyzedSuccess}</strong></div>
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2"><span className="text-[#6e6e73]">可同步</span><strong className="block text-[#1d1d1f] text-[15px]">{syncStats.eligible}</strong></div>
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2"><span className="text-[#6e6e73]">本次同步</span><strong className="block text-[#1d1d1f] text-[15px]">{syncStats.synced}</strong></div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-3 text-[10px] font-medium text-[#6e6e73]">
            <span className="px-2 py-1 rounded-full bg-[#f5f5f7]">未分析 {syncStats.skipped.noAnalysis}</span>
            <span className="px-2 py-1 rounded-full bg-[#f5f5f7]">分析失败 {syncStats.skipped.analysisFailed}</span>
            <span className="px-2 py-1 rounded-full bg-[#f5f5f7]">无 OSS URL {syncStats.skipped.noOssUrl}</span>
            <span className="px-2 py-1 rounded-full bg-[#f5f5f7]">非目标页 {syncStats.skipped.nonTarget}</span>
          </div>
        </div>
      )}

      <div className="columns-1 md:columns-2 lg:columns-3 gap-4 [column-fill:_balance]">
        {competitors.map((item) => (
          <div key={item.id}
            role="button"
            tabIndex={0}
            aria-label={`查看${item.name}详情`}
            onClick={() => setSelectedCompetitor(item)}
            onKeyDown={(event) => {
              if (event.currentTarget !== event.target) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setSelectedCompetitor(item);
              }
            }}
            className="group mb-4 break-inside-avoid bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 overflow-hidden cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#4c1d95]/25">
            {item.image_url && (
              <div className="max-h-[420px] md:max-h-[520px] overflow-hidden bg-[#f5f5f7]">
                <img src={item.image_url} alt={item.name} className="block w-full h-auto object-contain" loading="lazy" />
              </div>
            )}
            <div className="p-4">
              <div className="flex items-start justify-between mb-1.5">
                <h3 className="font-semibold text-[#1d1d1f] text-[14px]">{item.name}</h3>
                <Popconfirm
                  title="删除竞品"
                  description={`确认删除「${item.name}」吗？`}
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
                  onConfirm={() => deleteMutation.mutate(item.id)}
                >
                  <Button type="text" size="small" icon={<DeleteOutlined />}
                    onClick={(event) => event.stopPropagation()}
                    className="btn-icon-danger !h-6 !w-6" />
                </Popconfirm>
              </div>
              <p className="text-[13px] text-[#6e6e73] line-clamp-2 mb-2.5 leading-relaxed">{item.description}</p>
              <div className="flex flex-wrap gap-1 mb-2.5">
                {item.tags?.map((tag: string) => (
                  <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{tag}</span>
                ))}
              </div>
              {item.metadata?.sourceUrl && (
                <a href={item.metadata.sourceUrl} target="_blank" rel="noopener noreferrer"
                  onClick={(event) => event.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#4c1d95] hover:underline">
                  <LinkOutlined className="text-[10px]" />访问链接
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      {competitors.length === 0 && (
        <div className="text-center py-16 text-[#aeaeb2]">
          <SearchOutlined className="text-3xl mb-2 opacity-20" />
          <p className="text-[13px]">未找到匹配的竞品</p>
        </div>
      )}

      {(competitorsMeta?.total || 0) > pageSize && (
        <div className="flex justify-end mt-5">
          <Pagination
            current={page}
            pageSize={pageSize}
            total={competitorsMeta?.total || 0}
            showSizeChanger={false}
            onChange={setPage}
          />
        </div>
      )}

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">添加竞品</span>}
        open={isModalOpen} onCancel={() => setIsModalOpen(false)} onOk={() => form.submit()} confirmLoading={createMutation.isPending}>
        <Form form={form} onFinish={(values) => createMutation.mutate(values)} layout="vertical" className="mt-4">
          <Form.Item name="name" label={<span className="text-[13px] font-medium text-[#1d1d1f]">名称</span>} rules={[{ required: true }]}>
            <Input className="input-apple" />
          </Form.Item>
          <Form.Item name="platform" label={<span className="text-[13px] font-medium text-[#1d1d1f]">平台</span>} rules={[{ required: true }]}>
            <Input placeholder="例如：京东、淘宝、抖音" className="input-apple" />
          </Form.Item>
          <Form.Item name="category" label={<span className="text-[13px] font-medium text-[#1d1d1f]">分类</span>}>
            <Input placeholder="例如：大促、会员、内容电商" className="input-apple" />
          </Form.Item>
          <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">描述</span>}>
            <Input.TextArea rows={3} className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
          </Form.Item>
          <Form.Item name="imageUrl" label={<span className="text-[13px] font-medium text-[#1d1d1f]">截图 URL</span>}>
            <Input className="input-apple" />
          </Form.Item>
          <Form.Item name="sourceUrl" label={<span className="text-[13px] font-medium text-[#1d1d1f]">来源链接</span>}>
            <Input className="input-apple" />
          </Form.Item>
          <Form.Item name="tags" label={<span className="text-[13px] font-medium text-[#1d1d1f]">标签</span>}>
            <Input placeholder="用逗号分隔" className="input-apple" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={<span className="text-[15px] font-semibold text-[#1d1d1f]">{selectedCompetitor?.name}</span>}
        open={!!selectedCompetitor}
        footer={null}
        width={920}
        onCancel={() => setSelectedCompetitor(null)}
        styles={{ body: { maxHeight: 'calc(100vh - 180px)', overflowY: 'auto' } }}
      >
        {selectedCompetitor && (
          <div className="space-y-4">
            {selectedCompetitor.image_url && (
              <div className="overflow-hidden rounded-2xl bg-[#f5f5f7]">
                <img
                  src={selectedCompetitor.image_url}
                  alt={selectedCompetitor.name}
                  className="block w-full h-auto object-contain"
                />
              </div>
            )}
            <div>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {selectedCompetitor.platform && (
                  <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{selectedCompetitor.platform}</span>
                )}
                {selectedCompetitor.category && (
                  <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{selectedCompetitor.category}</span>
                )}
                {selectedCompetitor.tags?.map((tag) => (
                  <span key={tag} className="text-[11px] font-medium px-2 py-1 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{tag}</span>
                ))}
              </div>
              {selectedCompetitor.description && (
                <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#1d1d1f]">{selectedCompetitor.description}</p>
              )}
              {selectedCompetitor.metadata?.sourceUrl && (
                <a href={selectedCompetitor.metadata.sourceUrl} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 mt-3 text-[12px] font-medium text-[#4c1d95] hover:underline">
                  <LinkOutlined className="text-[10px]" />访问链接
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default CompetitorLibrary;
