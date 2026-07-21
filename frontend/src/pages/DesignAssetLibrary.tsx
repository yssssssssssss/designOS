import React, { useState } from 'react';
import { Button, Input, Modal, Form, Select, Popconfirm, Pagination, message } from 'antd';
import { PlusOutlined, SearchOutlined, FileImageOutlined, FileOutlined, DeleteOutlined, DownloadOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';

const DesignAssetLibrary: React.FC = () => {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form] = Form.useForm();
  const queryClient = useQueryClient();
  const pageSize = 12;

  const { data: assetsResponse } = useQuery({
    queryKey: ['assets', { page, pageSize, search }],
    queryFn: async () => {
      const res = await api.get('/assets', {
        params: {
          page,
          limit: pageSize,
          q: search || undefined,
        },
      });
      return res.data;
    },
  });

  const assets = assetsResponse?.data || [];
  const assetsMeta = assetsResponse?.meta;

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/assets', data),
    onSuccess: () => { message.success('资产添加成功'); setIsModalOpen(false); form.resetFields(); queryClient.invalidateQueries({ queryKey: ['assets'] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '添加失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/assets/${id}`),
    onSuccess: () => { message.success('已删除'); queryClient.invalidateQueries({ queryKey: ['assets'] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

  const getIcon = (type: string) => {
    if (type?.startsWith('image/')) return <FileImageOutlined className="text-xl text-[#4c1d95]" />;
    return <FileOutlined className="text-xl text-[#007aff]" />;
  };

  return (
    <div className="animate-fade-in">
      <div className="flex justify-between items-center mb-5">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">设计资产库</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">管理设计资源与素材</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}
          className="btn-primary !h-9 !px-5 !text-[13px]">添加资产</Button>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
        <Input placeholder="搜索资产名称或标签..." prefix={<SearchOutlined className="text-[#aeaeb2]" />}
          value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="!rounded-full !h-10 !bg-[#f5f5f7] !border-transparent !text-[13px] focus:!border-[#4c1d95]/25 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all" />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {assets.map((item: any) => (
          <div key={item.id}
            className="group bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 overflow-hidden">
            {item.thumbnail_url ? (
              <div className="h-32 overflow-hidden bg-[#f5f5f7] relative">
                <img src={item.thumbnail_url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 transition-colors" />
              </div>
            ) : (
              <div className="h-32 bg-[#f5f5f7] flex items-center justify-center">{getIcon(item.type)}</div>
            )}
            <div className="p-3">
              <h3 className="font-medium text-[#1d1d1f] text-[13px] truncate mb-0.5">{item.name}</h3>
              <p className="text-[11px] text-[#aeaeb2] mb-2">
                {item.type}{item.metadata?.description ? ` · ${item.metadata.description}` : ''}
              </p>
              <div className="flex flex-wrap gap-1 mb-2">
                {item.tags?.map((tag: string) => (
                  <span key={tag} className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{tag}</span>
                ))}
              </div>
              <div className="flex gap-1.5">
                {item.file_url && (
                  <Button size="small" icon={<DownloadOutlined />} href={item.file_url} target="_blank"
                    className="btn-outline-accent !h-6 !px-2.5 !text-[11px]">下载</Button>
                )}
                <Popconfirm
                  title="删除资产"
                  description={`确认删除「${item.name}」吗？`}
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
                  onConfirm={() => deleteMutation.mutate(item.id)}
                >
                  <Button size="small" icon={<DeleteOutlined />}
                    className="btn-danger-ghost !h-6 !px-2.5 !text-[11px]">删除</Button>
                </Popconfirm>
              </div>
            </div>
          </div>
        ))}
      </div>

      {assets.length === 0 && (
        <div className="text-center py-16 text-[#aeaeb2]">
          <SearchOutlined className="text-3xl mb-2 opacity-20" />
          <p className="text-[13px]">未找到匹配的资产</p>
        </div>
      )}

      {(assetsMeta?.total || 0) > pageSize && (
        <div className="flex justify-end mt-5">
          <Pagination
            current={page}
            pageSize={pageSize}
            total={assetsMeta?.total || 0}
            showSizeChanger={false}
            onChange={setPage}
          />
        </div>
      )}

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">添加资产</span>}
        open={isModalOpen} onCancel={() => setIsModalOpen(false)} onOk={() => form.submit()} confirmLoading={createMutation.isPending}>
        <Form form={form} onFinish={(values) => createMutation.mutate(values)} layout="vertical" className="mt-4">
          <Form.Item name="name" label={<span className="text-[13px] font-medium text-[#1d1d1f]">名称</span>} rules={[{ required: true }]}>
            <Input className="input-apple" />
          </Form.Item>
          <Form.Item name="type" label={<span className="text-[13px] font-medium text-[#1d1d1f]">类型</span>} rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'component', label: '组件' },
                { value: 'template', label: '模板' },
                { value: 'icon', label: '图标' },
                { value: 'illustration', label: '插画' },
                { value: 'mockup', label: '样机' },
              ]}
              className="!rounded-xl"
            />
          </Form.Item>
          <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">描述</span>}>
            <Input.TextArea rows={2} className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.06)] transition-all" />
          </Form.Item>
          <Form.Item name="tags" label={<span className="text-[13px] font-medium text-[#1d1d1f]">标签</span>}>
            <Input placeholder="用逗号分隔" className="input-apple" />
          </Form.Item>
          <Form.Item name="fileUrl" label={<span className="text-[13px] font-medium text-[#1d1d1f]">文件 URL</span>}>
            <Input className="input-apple" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default DesignAssetLibrary;
