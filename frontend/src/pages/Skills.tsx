import React from 'react';
import { Button, Empty, List, Modal, Space, Switch, Tag, Upload, message } from 'antd';
import {
  AppstoreOutlined,
  DeleteOutlined,
  EyeOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UploadFile } from 'antd/es/upload/interface';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import api from '../utils/api';

type MarkdownSkill = {
  command: string;
  name: string;
  title: string;
  description: string;
  aliases: string[];
  enabled: boolean;
  sourcePath: string;
  content?: string;
};

const Skills: React.FC = () => {
  const queryClient = useQueryClient();
  const [previewSkill, setPreviewSkill] = React.useState<MarkdownSkill | null>(null);
  const [fileList, setFileList] = React.useState<UploadFile[]>([]);

  const skillsQuery = useQuery({
    queryKey: ['skills-admin'],
    queryFn: async () => {
      const res = await api.get('/skills', { params: { includeDisabled: true } });
      return res.data.data as MarkdownSkill[];
    },
  });

  const refreshSkills = () => queryClient.invalidateQueries({ queryKey: ['skills-admin'] });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post('/skills/upload', formData);
      return res.data.data as MarkdownSkill;
    },
    onSuccess: (skill) => {
      message.success(`Skill「${skill.title}」已上传`);
      setFileList([]);
      refreshSkills();
      queryClient.invalidateQueries({ queryKey: ['markdown-skills'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || 'Skill 上传失败');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ name, enabled }: { name: string; enabled: boolean }) => {
      const res = await api.patch(`/skills/${encodeURIComponent(name)}`, { enabled });
      return res.data.data as MarkdownSkill;
    },
    onSuccess: (skill) => {
      message.success(skill.enabled ? 'Skill 已启用' : 'Skill 已禁用');
      refreshSkills();
      queryClient.invalidateQueries({ queryKey: ['markdown-skills'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || 'Skill 更新失败');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.delete(`/skills/${encodeURIComponent(name)}`);
      return res.data.data as MarkdownSkill;
    },
    onSuccess: (skill) => {
      message.success(`Skill「${skill.title}」已删除`);
      refreshSkills();
      queryClient.invalidateQueries({ queryKey: ['markdown-skills'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || 'Skill 删除失败');
    },
  });

  const openPreview = async (skill: MarkdownSkill) => {
    try {
      const res = await api.get(`/skills/${encodeURIComponent(skill.name)}`);
      setPreviewSkill(res.data.data as MarkdownSkill);
    } catch (err: any) {
      message.error(err.response?.data?.error || '读取 Skill 失败');
    }
  };

  const confirmDelete = (skill: MarkdownSkill) => {
    Modal.confirm({
      title: '删除 Skill',
      content: `确认删除「${skill.title}」？这会删除对应 Markdown 文件。`,
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => deleteMutation.mutate(skill.name),
    });
  };

  return (
    <div className="animate-slide-up">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="mb-1 text-[22px] font-semibold text-[var(--color-text)]">Skill 管理</h2>
          <p className="text-[13px] text-[var(--color-text-secondary)]">
            管理 Markdown 指令型 Skill；执行型能力仍由后端工具注册控制。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<ReloadOutlined />} onClick={() => refreshSkills()} className="!h-10 !rounded-full !px-4">
            刷新
          </Button>
          <Upload
            accept=".md,.markdown"
            beforeUpload={(file) => {
              uploadMutation.mutate(file);
              return false;
            }}
            maxCount={1}
            fileList={fileList}
            onChange={({ fileList: nextFileList }) => setFileList(nextFileList)}
            showUploadList={false}
          >
            <Button
              type="primary"
              icon={<UploadOutlined />}
              loading={uploadMutation.isPending}
              className="!h-10 !rounded-full !px-5 !font-medium"
            >
              上传 Markdown
            </Button>
          </Upload>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-card">
        <List
          loading={skillsQuery.isLoading}
          dataSource={skillsQuery.data || []}
          locale={{ emptyText: <Empty description="暂无 Skill" /> }}
          renderItem={(skill) => (
            <List.Item
              className="!items-start !rounded-xl !border-0 !px-3 !py-3 hover:!bg-[var(--color-surface-muted)]"
              actions={[
                <Switch
                  key="enabled"
                  checked={skill.enabled}
                  loading={toggleMutation.isPending}
                  onChange={(enabled) => toggleMutation.mutate({ name: skill.name, enabled })}
                />,
                <Button
                  key="preview"
                  type="text"
                  icon={<EyeOutlined />}
                  onClick={() => openPreview(skill)}
                  className="!rounded-full"
                />,
                <Button
                  key="delete"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => confirmDelete(skill)}
                  className="!rounded-full"
                />,
              ]}
            >
              <List.Item.Meta
                avatar={
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-surface-muted)] text-[var(--color-text)]">
                    <AppstoreOutlined />
                  </div>
                }
                title={
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[var(--color-text)]">{skill.title}</span>
                    <Tag className="tag-pill">{skill.command}</Tag>
                    <Tag className="tag-pill" color={skill.enabled ? 'green' : 'default'}>
                      {skill.enabled ? '已启用' : '已禁用'}
                    </Tag>
                  </div>
                }
                description={
                  <div className="mt-1 space-y-2">
                    <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">{skill.description}</p>
                    <Space size={[6, 6]} wrap>
                      <Tag className="tag-pill">{skill.sourcePath}</Tag>
                      {(skill.aliases || []).slice(0, 4).map((alias) => (
                        <Tag key={alias} className="tag-pill">{alias}</Tag>
                      ))}
                    </Space>
                  </div>
                }
              />
            </List.Item>
          )}
        />
      </div>

      <Modal
        title={previewSkill?.title || 'Skill 内容'}
        open={Boolean(previewSkill)}
        width={820}
        footer={null}
        onCancel={() => setPreviewSkill(null)}
        destroyOnClose
      >
        <div className="max-h-[64vh] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-3">
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{previewSkill?.content || ''}</ReactMarkdown>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default Skills;
