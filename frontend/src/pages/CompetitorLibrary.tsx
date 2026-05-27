import React, { useState } from 'react';
import {
  Card, Button, Input, Tag, Modal, Form, Select, Upload, message,
  Empty, Pagination, Spin, Popconfirm, Image,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  UploadOutlined, EyeOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

const { TextArea } = Input;

interface Competitor {
  id: string;
  name: string;
  platform: string;
  category: string;
  description: string;
  image_url: string;
  tags: string[];
  created_by_name: string;
  created_at: string;
}

const CompetitorLibrary: React.FC = () => {
  const { isAdmin, isDesignLeader } = useAuthStore();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [filterPlatform, setFilterPlatform] = useState<string | undefined>();
  const [filterCategory, setFilterCategory] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form] = Form.useForm();
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const canManage = isAdmin() || isDesignLeader();

  const { data, isLoading } = useQuery({
    queryKey: ['competitors', search, page, filterPlatform, filterCategory],
    queryFn: async () => {
      const params: any = { page, limit: 12 };
      if (search) params.q = search;
      if (filterPlatform) params.platform = filterPlatform;
      if (filterCategory) params.category = filterCategory;
      const res = await api.get('/competitors', { params });
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: (formData: FormData) => api.post('/competitors', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => {
      message.success('创建成功');
      setModalOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['competitors'] });
    },
    onError: (err: any) => message.error(err.response?.data?.error || '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, formData }: { id: string; formData: FormData }) =>
      api.patch(`/competitors/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => {
      message.success('更新成功');
      setModalOpen(false);
      setEditingId(null);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['competitors'] });
    },
    onError: (err: any) => message.error(err.response?.data?.error || '更新失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/competitors/${id}`),
    onSuccess: () => {
      message.success('已删除');
      queryClient.invalidateQueries({ queryKey: ['competitors'] });
    },
  });

  const handleSubmit = (values: any) => {
    const formData = new FormData();
    formData.append('name', values.name);
    formData.append('platform', values.platform);
    if (values.category) formData.append('category', values.category);
    if (values.description) formData.append('description', values.description);
    if (values.tags) formData.append('tags', values.tags.join(','));
    if (values.imageUrl) formData.append('imageUrl', values.imageUrl);
    if (values.image?.fileList?.[0]?.originFileObj) {
      formData.append('image', values.image.fileList[0].originFileObj);
    }

    if (editingId) {
      updateMutation.mutate({ id: editingId, formData });
    } else {
      createMutation.mutate(formData);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = (item: Competitor) => {
    setEditingId(item.id);
    form.setFieldsValue({
      name: item.name,
      platform: item.platform,
      category: item.category,
      description: item.description,
      tags: item.tags,
      imageUrl: item.image_url?.startsWith('http') ? item.image_url : undefined,
    });
    setModalOpen(true);
  };

  const competitors: Competitor[] = data?.data || [];
  const meta = data?.meta || { total: 0, totalPages: 0 };
  const filters = data?.filters || { platforms: [], categories: [], tags: [] };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold m-0">竞品参考库</h2>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增竞品
          </Button>
        )}
      </div>

      {/* 筛选栏 */}
      <div className="flex flex-wrap gap-3 mb-6">
        <Input
          placeholder="搜索名称、描述、平台..."
          prefix={<SearchOutlined />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="w-64"
          allowClear
        />
        <Select
          placeholder="筛选平台"
          allowClear
          className="w-40"
          value={filterPlatform}
          onChange={(v) => { setFilterPlatform(v); setPage(1); }}
          options={filters.platforms?.map((p: string) => ({ value: p, label: p }))}
        />
        <Select
          placeholder="筛选分类"
          allowClear
          className="w-40"
          value={filterCategory}
          onChange={(v) => { setFilterCategory(v); setPage(1); }}
          options={filters.categories?.map((c: string) => ({ value: c, label: c }))}
        />
      </div>

      {/* 列表 */}
      {isLoading ? (
        <div className="text-center py-20"><Spin size="large" /></div>
      ) : competitors.length === 0 ? (
        <Empty description="暂无竞品数据" className="py-20" />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {competitors.map((item) => (
              <Card
                key={item.id}
                size="small"
                className="hover:shadow-md transition-shadow"
                cover={item.image_url ? (
                  <div className="h-40 bg-gray-100 overflow-hidden relative group cursor-pointer" onClick={() => setPreviewImage(item.image_url)}>
                    <img
                      src={item.image_url.startsWith('http') ? item.image_url : `${import.meta.env.VITE_API_BASE_URL || ''}${item.image_url}`}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      onError={(e) => { (e.target as HTMLImageElement).src = 'https://placehold.co/400x200?text=No+Image'; }}
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <EyeOutlined className="text-white text-2xl" />
                    </div>
                  </div>
                ) : (
                  <div className="h-40 bg-gray-100 flex items-center justify-center text-gray-400">暂无图片</div>
                )}
                actions={canManage ? [
                  <Button type="link" icon={<EditOutlined />} onClick={() => openEdit(item)}>编辑</Button>,
                  <Popconfirm title="确认删除？" onConfirm={() => deleteMutation.mutate(item.id)}>
                    <Button type="link" danger icon={<DeleteOutlined />}>删除</Button>
                  </Popconfirm>,
                ] : undefined}
              >
                <div className="font-medium text-base mb-1">{item.name}</div>
                <div className="flex gap-2 mb-2">
                  <Tag color="cyan">{item.platform}</Tag>
                  {item.category && <Tag color="purple">{item.category}</Tag>}
                </div>
                {item.description && (
                  <p className="text-xs text-gray-500 line-clamp-2 mb-2">{item.description}</p>
                )}
                <div className="flex flex-wrap gap-1">
                  {item.tags?.map((tag) => (
                    <Tag key={tag} className="text-xs">{tag}</Tag>
                  ))}
                </div>
                <div className="text-xs text-gray-400 mt-2">
                  提交人：{item.created_by_name || '未知'} · {new Date(item.created_at).toLocaleDateString()}
                </div>
              </Card>
            ))}
          </div>
          <div className="flex justify-end mt-6">
            <Pagination
              current={page}
              pageSize={12}
              total={meta.total}
              onChange={setPage}
            />
          </div>
        </>
      )}

      {/* 新建/编辑弹窗 */}
      <Modal
        title={editingId ? '编辑竞品' : '新增竞品'}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingId(null); form.resetFields(); }}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending || updateMutation.isPending}
        width={600}
      >
        <Form form={form} onFinish={handleSubmit} layout="vertical">
          <Form.Item name="name" label="竞品名称" rules={[{ required: true }]}>
            <Input placeholder="例如：淘宝618女装会场" />
          </Form.Item>
          <div className="flex gap-4">
            <Form.Item name="platform" label="所属平台" rules={[{ required: true }]} className="flex-1">
              <Input placeholder="例如：淘宝、京东、抖音" />
            </Form.Item>
            <Form.Item name="category" label="分类" className="flex-1">
              <Input placeholder="例如：电商大促、会员体系" />
            </Form.Item>
          </div>
          <Form.Item name="description" label="描述/分析">
            <TextArea rows={3} placeholder="描述页面结构、设计亮点、可借鉴之处..." />
          </Form.Item>
          <Form.Item name="tags" label="标签">
            <Select mode="tags" placeholder="输入标签，回车确认" allowClear />
          </Form.Item>
          <Form.Item label="截图">
            <div className="space-y-2">
              <Form.Item name="imageUrl" noStyle>
                <Input placeholder="或粘贴图片 URL" />
              </Form.Item>
              <Form.Item name="image" noStyle valuePropName="fileList" getValueFromEvent={(e) => e?.fileList}>
                <Upload listType="picture" beforeUpload={() => false} maxCount={1} accept="image/*">
                  <Button icon={<UploadOutlined />}>上传本地截图</Button>
                </Upload>
              </Form.Item>
            </div>
          </Form.Item>
        </Form>
      </Modal>

      {/* 图片预览 */}
      <Image
        style={{ display: 'none' }}
        preview={{
          visible: !!previewImage,
          src: previewImage || '',
          onVisibleChange: (visible) => { if (!visible) setPreviewImage(null); },
        }}
      />
    </div>
  );
};

export default CompetitorLibrary;
