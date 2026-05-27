import React, { useState } from 'react';
import {
  Card, Button, Input, Tag, Modal, Form, Select, Upload, message,
  Empty, Pagination, Spin, Popconfirm, Image,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  UploadOutlined, EyeOutlined, FileImageOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';

const { TextArea } = Input;

interface DesignAsset {
  id: string;
  name: string;
  type: 'component' | 'template' | 'icon' | 'illustration' | 'mockup';
  file_url: string;
  thumbnail_url: string;
  tags: string[];
  metadata: { description?: string; author?: string; version?: string };
  created_by_name: string;
  created_at: string;
}

const TYPE_LABELS: Record<string, string> = {
  component: '组件', template: '模板', icon: '图标', illustration: '插画', mockup: '原型',
};

const TYPE_COLORS: Record<string, string> = {
  component: 'blue', template: 'orange', icon: 'green', illustration: 'purple', mockup: 'default',
};

const DesignAssetLibrary: React.FC = () => {
  const { isAdmin, isDesignLeader } = useAuthStore();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [filterType, setFilterType] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form] = Form.useForm();
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const canManage = isAdmin() || isDesignLeader();

  const { data, isLoading } = useQuery({
    queryKey: ['assets', search, page, filterType],
    queryFn: async () => {
      const params: any = { page, limit: 12 };
      if (search) params.q = search;
      if (filterType) params.type = filterType;
      const res = await api.get('/assets', { params });
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: (formData: FormData) => api.post('/assets', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => {
      message.success('创建成功');
      setModalOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['assets'] });
    },
    onError: (err: any) => message.error(err.response?.data?.error || '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, formData }: { id: string; formData: FormData }) =>
      api.patch(`/assets/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => {
      message.success('更新成功');
      setModalOpen(false);
      setEditingId(null);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['assets'] });
    },
    onError: (err: any) => message.error(err.response?.data?.error || '更新失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/assets/${id}`),
    onSuccess: () => {
      message.success('已删除');
      queryClient.invalidateQueries({ queryKey: ['assets'] });
    },
  });

  const handleSubmit = (values: any) => {
    const formData = new FormData();
    formData.append('name', values.name);
    formData.append('type', values.type);
    if (values.tags) formData.append('tags', values.tags.join(','));
    if (values.fileUrl) formData.append('fileUrl', values.fileUrl);
    if (values.description) formData.append('description', values.description);
    if (values.author) formData.append('author', values.author);
    if (values.version) formData.append('version', values.version);
    if (values.thumbnail?.fileList?.[0]?.originFileObj) {
      formData.append('thumbnail', values.thumbnail.fileList[0].originFileObj);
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

  const openEdit = (item: DesignAsset) => {
    setEditingId(item.id);
    form.setFieldsValue({
      name: item.name,
      type: item.type,
      tags: item.tags,
      fileUrl: item.file_url,
      description: item.metadata?.description,
      author: item.metadata?.author,
      version: item.metadata?.version,
    });
    setModalOpen(true);
  };

  const assets: DesignAsset[] = data?.data || [];
  const meta = data?.meta || { total: 0, totalPages: 0 };
  const filters = data?.filters || { types: [], tags: [] };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold m-0">设计资产库</h2>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增资产
          </Button>
        )}
      </div>

      {/* 筛选栏 */}
      <div className="flex flex-wrap gap-3 mb-6">
        <Input
          placeholder="搜索名称、描述..."
          prefix={<SearchOutlined />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="w-64"
          allowClear
        />
        <Select
          placeholder="筛选类型"
          allowClear
          className="w-40"
          value={filterType}
          onChange={(v) => { setFilterType(v); setPage(1); }}
          options={filters.types?.map((t: string) => ({ value: t, label: TYPE_LABELS[t] || t }))}
        />
      </div>

      {/* 列表 */}
      {isLoading ? (
        <div className="text-center py-20"><Spin size="large" /></div>
      ) : assets.length === 0 ? (
        <Empty description="暂无设计资产" className="py-20" />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assets.map((item) => (
              <Card
                key={item.id}
                size="small"
                className="hover:shadow-md transition-shadow"
                cover={item.thumbnail_url ? (
                  <div className="h-40 bg-gray-100 overflow-hidden relative group cursor-pointer" onClick={() => setPreviewImage(item.thumbnail_url)}>
                    <img
                      src={item.thumbnail_url.startsWith('http') ? item.thumbnail_url : `${import.meta.env.VITE_API_BASE_URL || ''}${item.thumbnail_url}`}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      onError={(e) => { (e.target as HTMLImageElement).src = 'https://placehold.co/400x200?text=No+Image'; }}
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <EyeOutlined className="text-white text-2xl" />
                    </div>
                  </div>
                ) : (
                  <div className="h-40 bg-gray-100 flex items-center justify-center text-gray-400">
                    <FileImageOutlined className="text-3xl" />
                  </div>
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
                  <Tag color={TYPE_COLORS[item.type] || 'default'}>{TYPE_LABELS[item.type] || item.type}</Tag>
                  {item.metadata?.version && <span className="text-xs text-gray-400">v{item.metadata.version}</span>}
                </div>
                {item.metadata?.description && (
                  <p className="text-xs text-gray-500 line-clamp-2 mb-2">{item.metadata.description}</p>
                )}
                <div className="flex flex-wrap gap-1 mb-2">
                  {item.tags?.map((tag) => (
                    <Tag key={tag} className="text-xs">{tag}</Tag>
                  ))}
                </div>
                <div className="text-xs text-gray-400">
                  作者：{item.metadata?.author || item.created_by_name || '未知'} · {new Date(item.created_at).toLocaleDateString()}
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
        title={editingId ? '编辑资产' : '新增资产'}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingId(null); form.resetFields(); }}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending || updateMutation.isPending}
        width={600}
      >
        <Form form={form} onFinish={handleSubmit} layout="vertical">
          <Form.Item name="name" label="资产名称" rules={[{ required: true }]}>
            <Input placeholder="例如：商品卡V3" />
          </Form.Item>
          <div className="flex gap-4">
            <Form.Item name="type" label="类型" rules={[{ required: true }]} className="flex-1">
              <Select placeholder="选择类型" options={[
                { value: 'component', label: '组件' },
                { value: 'template', label: '模板' },
                { value: 'icon', label: '图标' },
                { value: 'illustration', label: '插画' },
                { value: 'mockup', label: '原型' },
              ]} />
            </Form.Item>
            <Form.Item name="version" label="版本号" className="flex-1">
              <Input placeholder="例如：3.2" />
            </Form.Item>
          </div>
          <Form.Item name="description" label="功能描述">
            <TextArea rows={2} placeholder="描述该资产的功能、适用场景..." />
          </Form.Item>
          <Form.Item name="author" label="作者/维护者">
            <Input placeholder="例如：设计系统团队" />
          </Form.Item>
          <Form.Item name="tags" label="标签">
            <Select mode="tags" placeholder="输入标签，回车确认" allowClear />
          </Form.Item>
          <Form.Item label="缩略图/文件">
            <div className="space-y-2">
              <Form.Item name="fileUrl" noStyle>
                <Input placeholder="文件链接（Figma、蓝湖等）" />
              </Form.Item>
              <Form.Item name="thumbnail" noStyle valuePropName="fileList" getValueFromEvent={(e) => e?.fileList}>
                <Upload listType="picture" beforeUpload={() => false} maxCount={1} accept="image/*">
                  <Button icon={<UploadOutlined />}>上传缩略图</Button>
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

export default DesignAssetLibrary;
