import React, { useState } from 'react';
import { Button, Input, Modal, Form, message } from 'antd';
import { PlusOutlined, SearchOutlined, LinkOutlined, DeleteOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';

const CompetitorLibrary: React.FC = () => {
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form] = Form.useForm();
  const queryClient = useQueryClient();

  const { data: competitors } = useQuery({
    queryKey: ['competitors'],
    queryFn: async () => { const res = await api.get('/competitors'); return res.data.data; },
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/competitors', data),
    onSuccess: () => { message.success('竞品添加成功'); setIsModalOpen(false); form.resetFields(); queryClient.invalidateQueries({ queryKey: ['competitors'] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '添加失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/competitors/${id}`),
    onSuccess: () => { message.success('已删除'); queryClient.invalidateQueries({ queryKey: ['competitors'] }); },
  });

  const filtered = (competitors || []).filter((c: any) =>
    c.name?.toLowerCase().includes(search.toLowerCase()) ||
    c.tags?.some((t: string) => t.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="animate-fade-in">
      <div className="flex justify-between items-center mb-5">
        <div>
          <h2 className="text-[22px] font-semibold text-[#1d1d1f]">竞品库</h2>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">收集和管理竞品参考</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}
          className="!rounded-full !h-9 !px-5 !bg-[#1d1d1f] !border-0 !font-medium !text-[13px] hover:!bg-[#333336] transition-all duration-200">添加竞品</Button>
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-4 mb-5">
        <Input placeholder="搜索竞品名称或标签..." prefix={<SearchOutlined className="text-[#aeaeb2]" />}
          value={search} onChange={(e) => setSearch(e.target.value)}
          className="!rounded-full !h-10 !bg-[#f5f5f7] !border-transparent !text-[13px] focus:!border-[#4c1d95]/25 focus:!shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((item: any) => (
          <div key={item.id}
            className="group bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card hover:shadow-card-hover transition-all duration-300 overflow-hidden">
            {item.image_url && (
              <div className="h-36 overflow-hidden bg-[#f5f5f7]">
                <img src={item.image_url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
              </div>
            )}
            <div className="p-4">
              <div className="flex items-start justify-between mb-1.5">
                <h3 className="font-semibold text-[#1d1d1f] text-[14px]">{item.name}</h3>
                <Button type="text" size="small" icon={<DeleteOutlined />}
                  onClick={() => deleteMutation.mutate(item.id)}
                  className="!text-[#aeaeb2] hover:!text-[#ff3b30] opacity-0 group-hover:opacity-100 transition-opacity !h-6 !w-6" />
              </div>
              <p className="text-[13px] text-[#6e6e73] line-clamp-2 mb-2.5 leading-relaxed">{item.description}</p>
              <div className="flex flex-wrap gap-1 mb-2.5">
                {item.tags?.map((tag: string) => (
                  <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#f5f5f7] text-[#6e6e73]">{tag}</span>
                ))}
              </div>
              {item.metadata?.sourceUrl && (
                <a href={item.metadata.sourceUrl} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#4c1d95] hover:underline">
                  <LinkOutlined className="text-[10px]" />访问链接
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-16 text-[#aeaeb2]">
          <SearchOutlined className="text-3xl mb-2 opacity-20" />
          <p className="text-[13px]">未找到匹配的竞品</p>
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
    </div>
  );
};

export default CompetitorLibrary;
