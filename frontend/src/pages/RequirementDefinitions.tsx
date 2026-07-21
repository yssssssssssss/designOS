import React, { useState } from 'react';
import {
  Button,
  Empty,
  Form,
  Input,
  List,
  Modal,
  Space,
  Tag,
  Upload,
  message,
} from 'antd';
import {
  BookOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { UploadFile } from 'antd/es/upload/interface';
import api from '../utils/api';

type RequirementDefinition = {
  id: string;
  name: string;
  description?: string | null;
  content?: string;
  content_preview?: string;
  checklist_items?: Array<{ id: string; name: string; required: boolean }>;
  source_file_name?: string | null;
  version: number;
  updated_at: string;
  created_by_name?: string | null;
};

type DefinitionFormValues = {
  name: string;
  description?: string;
  content?: string;
};

function buildDefinitionPayload(values: DefinitionFormValues, fileList: UploadFile[]) {
  const formData = new FormData();
  formData.append('name', values.name);
  if (values.description) formData.append('description', values.description);
  if (values.content) formData.append('content', values.content);
  const file = fileList[0]?.originFileObj;
  if (file) formData.append('file', file);
  return formData;
}

const RequirementDefinitions: React.FC = () => {
  const [form] = Form.useForm<DefinitionFormValues>();
  const [q, setQ] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDefinition, setEditingDefinition] = useState<RequirementDefinition | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);

  const definitionsQuery = useQuery({
    queryKey: ['requirement-definitions', q],
    queryFn: async () => {
      const res = await api.get('/requirement-definitions', {
        params: { q: q || undefined, limit: 50 },
      });
      return res.data.data as RequirementDefinition[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (values: DefinitionFormValues) => {
      const payload = buildDefinitionPayload(values, fileList);
      if (editingDefinition) {
        return api.patch(`/requirement-definitions/${editingDefinition.id}`, payload, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }
      return api.post('/requirement-definitions', payload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    },
    onSuccess: () => {
      message.success(editingDefinition ? '需求定义已更新' : '需求定义已创建');
      setModalOpen(false);
      setEditingDefinition(null);
      setFileList([]);
      form.resetFields();
      definitionsQuery.refetch();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '保存失败');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/requirement-definitions/${id}`),
    onSuccess: () => {
      message.success('需求定义已归档');
      definitionsQuery.refetch();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '归档失败');
    },
  });

  const openCreate = () => {
    setEditingDefinition(null);
    setFileList([]);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = async (definition: RequirementDefinition) => {
    try {
      const res = await api.get(`/requirement-definitions/${definition.id}`);
      const fullDefinition = res.data.data as RequirementDefinition;
      setEditingDefinition(fullDefinition);
      setFileList([]);
      form.setFieldsValue({
        name: fullDefinition.name,
        description: fullDefinition.description || '',
        content: fullDefinition.content || '',
      });
      setModalOpen(true);
    } catch (err: any) {
      message.error(err.response?.data?.error || '加载需求定义失败');
    }
  };

  const confirmArchive = (definition: RequirementDefinition) => {
    Modal.confirm({
      title: '归档需求定义',
      content: `确认归档「${definition.name}」？历史需求会保留创建时的快照。`,
      okText: '归档',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => archiveMutation.mutate(definition.id),
    });
  };

  return (
    <div className="animate-slide-up">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="mb-1 text-[22px] font-semibold text-[var(--color-text)]">需求定义</h2>
          <p className="text-[13px] text-[var(--color-text-secondary)]">
            维护设计侧需求定义，产品提需前需要先选择并加载其中一份。
          </p>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={openCreate}
          className="!h-10 !rounded-full !px-5 !font-medium"
        >
          新建定义
        </Button>
      </div>

      <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
        <Input
          allowClear
          prefix={<SearchOutlined className="text-[var(--color-text-tertiary)]" />}
          placeholder="搜索定义名称、说明或内容"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          className="input-apple"
        />
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-card">
        <List
          loading={definitionsQuery.isLoading}
          dataSource={definitionsQuery.data || []}
          locale={{ emptyText: <Empty description="暂无需求定义" /> }}
          renderItem={(definition) => (
            <List.Item
              className="!items-start !rounded-xl !border-0 !px-3 !py-3 hover:!bg-[var(--color-surface-muted)]"
              actions={[
                <Button
                  key="edit"
                  type="text"
                  icon={<EditOutlined />}
                  onClick={() => openEdit(definition)}
                  className="!rounded-full"
                />,
                <Button
                  key="archive"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => confirmArchive(definition)}
                  className="!rounded-full"
                />,
              ]}
            >
              <List.Item.Meta
                avatar={
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-surface-muted)] text-[var(--color-text)]">
                    <BookOutlined />
                  </div>
                }
                title={
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[var(--color-text)]">{definition.name}</span>
                    <Tag className="tag-pill">v{definition.version}</Tag>
                    {definition.source_file_name && <Tag className="tag-pill">{definition.source_file_name}</Tag>}
                  </div>
                }
                description={
                  <div className="mt-1 space-y-2">
                    {definition.description && (
                      <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">{definition.description}</p>
                    )}
                    <p className="m-0 line-clamp-2 text-[12px] leading-5 text-[var(--color-text-tertiary)]">
                      {definition.content_preview || '暂无内容预览'}
                    </p>
                    <Space size={[6, 6]} wrap>
                      {(definition.checklist_items || []).slice(0, 4).map((item) => (
                        <Tag key={item.id} className="tag-pill" color={item.required ? 'blue' : 'default'}>
                          {item.required ? '必填' : '建议'} · {item.name}
                        </Tag>
                      ))}
                      {definition.created_by_name && <Tag className="tag-pill">{definition.created_by_name}</Tag>}
                    </Space>
                  </div>
                }
              />
            </List.Item>
          )}
        />
      </div>

      <Modal
        title={editingDefinition ? '编辑需求定义' : '新建需求定义'}
        open={modalOpen}
        width={760}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={saveMutation.isPending}
        okText={editingDefinition ? '保存修改' : '创建定义'}
        cancelText="取消"
        destroyOnClose
      >
        <Form form={form} layout="vertical" requiredMark={false} onFinish={(values) => saveMutation.mutate(values)}>
          <Form.Item name="name" label="定义名称" rules={[{ required: true, message: '请输入定义名称' }]}>
            <Input placeholder="例如：大促会场设计需求定义" />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} placeholder="描述这份定义适用的业务场景" />
          </Form.Item>
          <Form.Item
            name="content"
            label="需求定义内容"
            rules={[{
              validator: async (_, value) => {
                if (value?.trim() || fileList.length > 0) return;
                throw new Error('请填写内容或上传 TXT/Markdown 文件');
              },
            }]}
          >
            <Input.TextArea rows={8} placeholder="写入设计侧需要产品补充和确认的需求定义内容" />
          </Form.Item>
          <Upload
            accept=".txt,.md"
            beforeUpload={() => false}
            maxCount={1}
            fileList={fileList}
            onChange={({ fileList: nextFileList }) => setFileList(nextFileList)}
          >
            <Button icon={<UploadOutlined />} className="!rounded-full">
              上传 TXT / Markdown
            </Button>
          </Upload>
        </Form>
      </Modal>
    </div>
  );
};

export default RequirementDefinitions;
