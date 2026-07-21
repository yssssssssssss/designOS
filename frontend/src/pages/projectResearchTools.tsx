import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Input, Select, Spin, Switch, Tag, Upload, message } from 'antd';
import {
  BarChartOutlined,
  DeleteOutlined,
  InboxOutlined,
  PictureOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { RcFile, UploadFile } from 'antd/es/upload/interface';
import { useMutation, useQuery } from '@tanstack/react-query';
import api from '../utils/api';

export type ResearchToolKey = 'persona' | 'aesthetic' | 'vision' | 'experience';

type ResearchToolEntryProps = {
  projectId?: string;
  embedded?: boolean;
  onCompleted?: (runId: string) => void;
  onCancel?: () => void;
};

type ProjectResponse = {
  data?: {
    name?: string;
    requirements?: Array<{ id: string; title: string }>;
  };
};

type ToolImageAttachment = {
  url: string;
  name: string;
  mimeType: string;
  size: number;
};

type ToolFileGroup = {
  files: UploadFile[];
  attachments: ToolImageAttachment[];
  uploadProps: {
    accept: string;
    multiple: boolean;
    fileList: UploadFile[];
    beforeUpload: (file: RcFile) => Promise<typeof Upload.LIST_IGNORE>;
    onRemove: (file: UploadFile) => boolean;
    maxCount: number;
    listType: 'picture-card';
  };
};

type AestheticRoi = {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type DraftRect = {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
};

type ImageMeta = {
  naturalWidth: number;
  naturalHeight: number;
  displayWidth: number;
  displayHeight: number;
};

type RunToolInput = {
  command: string;
  title: string;
  text: string;
  attachments: ToolImageAttachment[];
  parameters: Record<string, unknown>;
};

type ToolShellProps = ResearchToolEntryProps & {
  title: string;
  description: string;
  icon: React.ReactNode;
  children: (ctx: ToolFormContext) => React.ReactNode;
};

type ToolFormContext = {
  projectId?: string;
  project?: ProjectResponse['data'];
  requirementId?: string;
  setRequirementId: (value?: string) => void;
  requirements: Array<{ id: string; title: string }>;
  isRunning: boolean;
  runTool: (input: RunToolInput) => void;
  cancel: () => void;
};

const MAX_TOOL_IMAGE_SIZE = 10 * 1024 * 1024;
const imageAccept = '.jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp';
const toolCommands: Record<ResearchToolKey, string> = {
  persona: '$research.persona',
  aesthetic: '$research.aesthetic',
  vision: '$research.vision',
  experience: '$research.experience',
};

const toolMeta: Record<ResearchToolKey, { label: string; description: string; icon: React.ReactNode }> = {
  persona: {
    label: '模拟用户',
    description: '基于 Persona Sandbox 生成模拟用户画像、评分、分歧和风险。',
    icon: <TeamOutlined />,
  },
  aesthetic: {
    label: '美学量化',
    description: '围绕整图、ROI、前景/背景配色和注意力启发式结果输出设计量化分析。',
    icon: <BarChartOutlined />,
  },
  vision: {
    label: '视觉评审',
    description: '从结构、情感和行为三个视角对当前稿件做视觉评审。',
    icon: <PictureOutlined />,
  },
  experience: {
    label: '体验模型评估',
    description: '使用体验模型库中的框架对当前稿件做结构化评估。',
    icon: <ThunderboltOutlined />,
  },
};

export const researchToolSummaries = (Object.keys(toolMeta) as ResearchToolKey[]).map((key) => ({
  key,
  label: toolMeta[key].label,
  description: toolMeta[key].description,
  icon: toolMeta[key].icon,
}));

function joinLines(lines: Array<string | undefined | false>) {
  return lines.filter((line): line is string => Boolean(line && line.trim())).join('\n');
}

function formatList(label: string, values: string[]) {
  return values.length ? `${label}：${values.join('、')}` : undefined;
}

function uniqueAttachments(groups: ToolImageAttachment[][]) {
  const seen = new Set<string>();
  return groups.flat().filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}

async function uploadImages(files: File[]) {
  const formData = new FormData();
  files.forEach((file) => formData.append('images', file));
  const res = await api.post('/tools/uploads/images', formData);
  return res.data.data as ToolImageAttachment[];
}

function useImageUploadGroup(maxCount: number): ToolFileGroup {
  const [files, setFiles] = React.useState<UploadFile[]>([]);
  const [attachments, setAttachments] = React.useState<ToolImageAttachment[]>([]);

  const beforeUpload = async (file: RcFile) => {
    const isSupported = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type);
    if (!isSupported) {
      message.error('仅支持 JPG / PNG / GIF / WebP 图片');
      return Upload.LIST_IGNORE;
    }
    if (file.size > MAX_TOOL_IMAGE_SIZE) {
      message.error('单张图片不能超过 10MB');
      return Upload.LIST_IGNORE;
    }
    if (files.length >= maxCount) {
      message.warning(`最多上传 ${maxCount} 张图片`);
      return Upload.LIST_IGNORE;
    }

    const localFile: UploadFile = {
      uid: file.uid,
      name: file.name,
      status: 'uploading',
      originFileObj: file,
    };
    setFiles((current) => [...current, localFile].slice(0, maxCount));

    try {
      const [uploaded] = await uploadImages([file]);
      setAttachments((current) => [...current, uploaded].slice(0, maxCount));
      setFiles((current) => current.map((item) => (
        item.uid === file.uid
          ? { ...item, status: 'done', url: uploaded.url, thumbUrl: uploaded.url, response: uploaded }
          : item
      )));
    } catch (err: any) {
      message.error(err.response?.data?.error || '图片上传失败');
      setFiles((current) => current.filter((item) => item.uid !== file.uid));
    }

    return Upload.LIST_IGNORE;
  };

  const onRemove = (file: UploadFile) => {
    const attachment = file.response as ToolImageAttachment | undefined;
    const url = attachment?.url || file.url || file.thumbUrl;
    setFiles((current) => current.filter((item) => item.uid !== file.uid));
    setAttachments((current) => current.filter((item) => item.url !== url));
    return true;
  };

  return {
    files,
    attachments,
    uploadProps: {
      accept: imageAccept,
      multiple: true,
      fileList: files,
      beforeUpload,
      onRemove,
      maxCount,
      listType: 'picture-card',
    },
  };
}

const FormSection: React.FC<{ title: string; description?: string; children: React.ReactNode }> = ({
  title,
  description,
  children,
}) => (
  <section className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface)]">
    <div className="border-b border-[var(--color-border-secondary)] px-4 py-3">
      <h2 className="m-0 text-[15px] font-semibold text-[var(--color-text)]">{title}</h2>
      {description ? <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">{description}</p> : null}
    </div>
    <div className="space-y-4 p-4">{children}</div>
  </section>
);

const FieldLabel: React.FC<{ label: string; required?: boolean }> = ({ label, required }) => (
  <span className="mb-2 block text-[13px] font-semibold text-[var(--color-text)]">
    {label}
    {required ? <span className="ml-1 text-red-500">*</span> : null}
  </span>
);

const ImageDragger: React.FC<{
  group: ToolFileGroup;
  title: string;
  hint: string;
  required?: boolean;
}> = ({ group, title, hint, required }) => (
  <div>
    <FieldLabel label={title} required={required} />
    <Upload.Dragger {...group.uploadProps} className="tool-image-uploader">
      <p className="ant-upload-drag-icon !mb-2">
        <InboxOutlined className="!text-[var(--color-accent)]" />
      </p>
      <p className="ant-upload-text !text-[13px] !font-medium !text-[var(--color-text)]">
        拖拽图片到这里，或点击选择
      </p>
      <p className="ant-upload-hint !text-[12px] !text-[var(--color-text-secondary)]">{hint}</p>
    </Upload.Dragger>
  </div>
);

const SwitchField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <div>
    <FieldLabel label={label} />
    <Switch checked={checked} onChange={onChange} checkedChildren="开启" unCheckedChildren="关闭" />
  </div>
);

function normalizeRect(draft: DraftRect) {
  return {
    left: Math.min(draft.startX, draft.currentX),
    top: Math.min(draft.startY, draft.currentY),
    width: Math.abs(draft.currentX - draft.startX),
    height: Math.abs(draft.currentY - draft.startY),
  };
}

const RoiSelector: React.FC<{
  imageUrl?: string;
  rois: AestheticRoi[];
  onChange: (rois: AestheticRoi[]) => void;
  maxCount?: number;
}> = ({ imageUrl, rois, onChange, maxCount = 3 }) => {
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const [draft, setDraft] = React.useState<DraftRect>();
  const [imageMeta, setImageMeta] = React.useState<ImageMeta>();

  const displayRois = React.useMemo(() => {
    if (!imageMeta) return [];
    const scaleX = imageMeta.displayWidth / imageMeta.naturalWidth;
    const scaleY = imageMeta.displayHeight / imageMeta.naturalHeight;
    return rois.map((roi) => ({
      ...roi,
      left: roi.x * scaleX,
      top: roi.y * scaleY,
      width: roi.width * scaleX,
      height: roi.height * scaleY,
    }));
  }, [imageMeta, rois]);

  const getPointer = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return undefined;
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  };

  const commitDraft = () => {
    if (!draft || !imageMeta) return;
    const rect = normalizeRect(draft);
    if (rect.width < 12 || rect.height < 12) {
      setDraft(undefined);
      return;
    }
    if (rois.length >= maxCount) {
      message.warning(`最多添加 ${maxCount} 个 ROI`);
      setDraft(undefined);
      return;
    }
    const scaleX = imageMeta.naturalWidth / imageMeta.displayWidth;
    const scaleY = imageMeta.naturalHeight / imageMeta.displayHeight;
    onChange([
      ...rois,
      {
        id: `roi_${Date.now()}`,
        label: `ROI ${rois.length + 1}`,
        x: Math.round(rect.left * scaleX),
        y: Math.round(rect.top * scaleY),
        width: Math.max(1, Math.round(rect.width * scaleX)),
        height: Math.max(1, Math.round(rect.height * scaleY)),
      },
    ]);
    setDraft(undefined);
  };

  const draftDisplayRect = draft ? normalizeRect(draft) : undefined;

  return (
    <div className="space-y-3">
      <p className="m-0 text-[13px] leading-6 text-[var(--color-text-secondary)]">
        在图片上拖拽矩形框来确认 ROI。建议选择标题区、主体视觉区、CTA 区等关键区域。
      </p>
      {!imageUrl ? (
        <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-4 py-16 text-center text-[13px] text-[var(--color-text-secondary)]">
          请先上传主设计稿，再框选 ROI
        </div>
      ) : (
        <div className="inline-block max-w-full overflow-hidden rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface)]">
          <div className="relative inline-block max-w-full">
            <img
              src={imageUrl}
              alt="ROI 选择预览"
              className="block max-h-[360px] max-w-full select-none object-contain"
              onLoad={(event) => {
                const target = event.currentTarget;
                setImageMeta({
                  naturalWidth: target.naturalWidth || 1,
                  naturalHeight: target.naturalHeight || 1,
                  displayWidth: target.clientWidth || 1,
                  displayHeight: target.clientHeight || 1,
                });
              }}
            />
            <div
              ref={overlayRef}
              className="absolute inset-0"
              style={{ cursor: rois.length >= maxCount ? 'not-allowed' : 'crosshair' }}
              onMouseDown={(event) => {
                const point = getPointer(event);
                if (!point) return;
                setDraft({ startX: point.x, startY: point.y, currentX: point.x, currentY: point.y });
              }}
              onMouseMove={(event) => {
                if (!draft) return;
                const point = getPointer(event);
                if (!point) return;
                setDraft((current) => (current ? { ...current, currentX: point.x, currentY: point.y } : current));
              }}
              onMouseUp={commitDraft}
              onMouseLeave={() => {
                if (draft) commitDraft();
              }}
            >
              {displayRois.map((roi) => (
                <div
                  key={roi.id}
                  className="absolute box-border rounded-lg border-2 border-[#1677ff] bg-[rgba(22,119,255,0.12)]"
                  style={{ left: roi.left, top: roi.top, width: roi.width, height: roi.height }}
                >
                  <Tag color="blue" className="!absolute !left-1.5 !top-1.5 !m-0">{roi.label}</Tag>
                </div>
              ))}
              {draftDisplayRect ? (
                <div
                  className="absolute box-border rounded-lg border-2 border-dashed border-[#fa8c16] bg-[rgba(250,140,22,0.14)]"
                  style={{
                    left: draftDisplayRect.left,
                    top: draftDisplayRect.top,
                    width: draftDisplayRect.width,
                    height: draftDisplayRect.height,
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
      {rois.length ? (
        <div className="flex flex-wrap gap-2">
          {rois.map((roi) => (
            <Tag
              key={roi.id}
              color="blue"
              closable
              closeIcon={<DeleteOutlined />}
              onClose={(event) => {
                event.preventDefault();
                onChange(rois.filter((item) => item.id !== roi.id));
              }}
              className="!m-0"
            >
              {roi.label} ({roi.x}, {roi.y}, {roi.width}, {roi.height})
            </Tag>
          ))}
        </div>
      ) : null}
    </div>
  );
};

const ToolShell: React.FC<ToolShellProps> = ({
  title,
  description,
  icon,
  projectId: projectIdProp,
  embedded = false,
  onCompleted,
  onCancel,
  children,
}) => {
  const { projectId: routeProjectId } = useParams();
  const navigate = useNavigate();
  const projectId = projectIdProp || routeProjectId;
  const [requirementId, setRequirementId] = React.useState<string | undefined>();

  const { data: projectResponse, isLoading } = useQuery<ProjectResponse>({
    queryKey: ['design-project', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}`);
      return res.data;
    },
    enabled: Boolean(projectId),
  });

  const project = projectResponse?.data;
  const requirements = project?.requirements || [];

  const runMutation = useMutation({
    mutationFn: async (input: RunToolInput) => {
      const res = await api.post('/tools/runs', {
        command: input.command,
        text: input.text,
        attachments: input.attachments,
        parameters: input.parameters,
        projectId,
        requirementId,
      });
      return res.data.data as { id: string };
    },
    onSuccess: (run, input) => {
      message.success(`${input.title}已开始运行`);
      if (onCompleted) {
        onCompleted(run.id);
        return;
      }
      navigate(`/projects/${projectId}/tools/runs/${run.id}`);
    },
    onError: (err: any, input) => {
      message.error(err.response?.data?.error || `${input?.title || title}运行失败`);
    },
  });

  const cancel = () => {
    if (onCancel) {
      onCancel();
      return;
    }
    navigate(`/projects?projectId=${projectId}`);
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spin />
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-5' : 'mx-auto max-w-5xl animate-fade-in space-y-5 pb-10'}>
      <section className={embedded ? '' : 'surface-panel p-6'}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Tag color="blue" className="!m-0">项目工具</Tag>
          <Tag className="!m-0">{project?.name || projectId}</Tag>
        </div>
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-accent-soft)] text-[22px] text-[var(--color-accent)]">
            {icon}
          </span>
          <div>
            <h1 className="m-0 text-[24px] font-semibold text-[var(--color-text)]">{title}</h1>
            <p className="m-0 mt-2 max-w-3xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
              {description} 结果会保存为 DesignOS 工具记录，并生成可确认的个人/项目记忆候选。
            </p>
          </div>
        </div>
      </section>

      <section className={embedded ? '' : 'surface-panel p-5'}>
        <div className="space-y-5">
          <label className="block">
            <FieldLabel label="关联需求" />
            <Select
              allowClear
              value={requirementId}
              onChange={setRequirementId}
              placeholder="可选，选择一个关联需求"
              className="w-full"
              options={requirements.map((item) => ({ value: item.id, label: item.title }))}
            />
          </label>
          {children({
            projectId,
            project,
            requirementId,
            setRequirementId,
            requirements,
            isRunning: runMutation.isPending,
            runTool: (input) => runMutation.mutate(input),
            cancel,
          })}
        </div>
      </section>
    </div>
  );
};

const ActionRow: React.FC<{
  cancel: () => void;
  onRun: () => void;
  loading: boolean;
  disabled?: boolean;
  label: string;
}> = ({ cancel, onRun, loading, disabled, label }) => (
  <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] py-3">
    <Button onClick={cancel} className="btn-ghost">取消</Button>
    <Button type="primary" loading={loading} disabled={disabled} onClick={onRun} className="btn-primary">
      {label}
    </Button>
  </div>
);

export const ProjectAestheticToolEntry: React.FC<ResearchToolEntryProps> = (props) => {
  const meta = toolMeta.aesthetic;
  const mainDesign = useImageUploadGroup(1);
  const foreground = useImageUploadGroup(1);
  const background = useImageUploadGroup(1);
  const [title, setTitle] = React.useState('美学量化分析任务');
  const [query, setQuery] = React.useState('请分析当前设计稿的整体美学质量、重点 ROI 以及前景背景配色关系。');
  const [profileId, setProfileId] = React.useState('balanced');
  const [depth, setDepth] = React.useState('standard');
  const [enableAttention, setEnableAttention] = React.useState(true);
  const [includeAttentionInOverallScore, setIncludeAttentionInOverallScore] = React.useState(false);
  const [enableLayout, setEnableLayout] = React.useState(true);
  const [enableConfidence, setEnableConfidence] = React.useState(true);
  const [rois, setRois] = React.useState<AestheticRoi[]>([]);
  const designUrl = mainDesign.attachments[0]?.url;

  return (
    <ToolShell {...props} title={meta.label} description={meta.description} icon={meta.icon}>
      {({ runTool, cancel, isRunning }) => {
        const canRun = Boolean(title.trim() && query.trim() && mainDesign.attachments.length);
        const run = () => runTool({
          command: toolCommands.aesthetic,
          title: meta.label,
          attachments: uniqueAttachments([mainDesign.attachments, foreground.attachments, background.attachments]),
          parameters: {
            title,
            query,
            inputType: 'design',
            taskMode: 'design_review',
            uploadedDesigns: mainDesign.attachments,
            aestheticRois: rois,
            aestheticForegroundFiles: foreground.attachments,
            aestheticBackgroundFiles: background.attachments,
            aestheticQuantConfig: {
              profileId,
              depth,
              enableAttention,
              includeAttentionInOverallScore,
              enableLayout,
              enableConfidence,
            },
          },
          text: joinLines([
            `任务标题：${title}`,
            `分析说明：${query}`,
            `Aesthetic Profile：${profileId}`,
            `分析深度：${depth}`,
            `Attention：${enableAttention ? '开启' : '关闭'}`,
            `Attention 纳入综合分：${includeAttentionInOverallScore ? '纳入' : '不纳入'}`,
            `Layout：${enableLayout ? '开启' : '关闭'}`,
            `Confidence：${enableConfidence ? '开启' : '关闭'}`,
            mainDesign.attachments[0] ? `主设计稿：${mainDesign.attachments[0].name} ${mainDesign.attachments[0].url}` : undefined,
            foreground.attachments[0] ? `前景图：${foreground.attachments[0].name} ${foreground.attachments[0].url}` : undefined,
            background.attachments[0] ? `背景图：${background.attachments[0].name} ${background.attachments[0].url}` : undefined,
            rois.length ? `ROI 区域：${rois.map((roi) => `${roi.label}(${roi.x},${roi.y},${roi.width},${roi.height})`).join('；')}` : 'ROI 区域：未圈选',
          ]),
        });

        return (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="任务标题" required />
                <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label className="block">
                <FieldLabel label="分析说明" required />
                <Input value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
            </div>

            <FormSection title="分析策略" description="保持原工具的 profile、depth 和模块开关，避免参数语义丢失。">
              <div className="grid gap-4 lg:grid-cols-2">
                <label className="block">
                  <FieldLabel label="Aesthetic Profile" />
                  <Select
                    value={profileId}
                    onChange={(value) => {
                      setProfileId(value);
                      setIncludeAttentionInOverallScore(value !== 'balanced');
                    }}
                    className="w-full"
                    options={[
                      { value: 'balanced', label: 'Balanced（默认）' },
                      { value: 'readability_first', label: 'Readability First' },
                      { value: 'marketing_impact', label: 'Marketing Impact' },
                    ]}
                  />
                </label>
                <label className="block">
                  <FieldLabel label="分析深度" />
                  <Select
                    value={depth}
                    onChange={setDepth}
                    className="w-full"
                    options={[
                      { value: 'lite', label: 'Lite' },
                      { value: 'standard', label: 'Standard（默认）' },
                      { value: 'deep', label: 'Deep' },
                    ]}
                  />
                </label>
              </div>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                <SwitchField label="Attention" checked={enableAttention} onChange={setEnableAttention} />
                <SwitchField label="Attention 纳入综合分" checked={includeAttentionInOverallScore} onChange={setIncludeAttentionInOverallScore} />
                <SwitchField label="Layout" checked={enableLayout} onChange={setEnableLayout} />
                <SwitchField label="Confidence" checked={enableConfidence} onChange={setEnableConfidence} />
              </div>
            </FormSection>

            <FormSection title="主设计稿" description="至少上传 1 张主设计稿。整图分析与 ROI 分析都使用第一张主设计稿。">
              <ImageDragger group={mainDesign} title="上传设计稿" hint="支持 JPG / PNG / GIF / WebP，最多 1 张，每张 10MB。" required />
            </FormSection>

            <FormSection title="ROI 区域（可选）" description="直接在主设计稿预览上拖拽矩形框确认 ROI，坐标会自动换算为原图坐标。">
              <RoiSelector imageUrl={designUrl} rois={rois} onChange={setRois} maxCount={3} />
            </FormSection>

            <div className="grid gap-4 lg:grid-cols-2">
              <FormSection title="前景图（可选，用于配色分析）">
                <ImageDragger group={foreground} title="上传前景图" hint="用于前景/背景配色关系分析，最多 1 张。" />
              </FormSection>
              <FormSection title="背景图（可选，用于配色分析）">
                <ImageDragger group={background} title="上传背景图" hint="用于前景/背景配色关系分析，最多 1 张。" />
              </FormSection>
            </div>

            <ActionRow cancel={cancel} onRun={run} loading={isRunning} disabled={!canRun || mainDesign.files.some((file) => file.status === 'uploading')} label="运行美学量化" />
          </>
        );
      }}
    </ToolShell>
  );
};

export const ProjectPersonaToolEntry: React.FC<ResearchToolEntryProps> = (props) => {
  const meta = toolMeta.persona;
  const designImages = useImageUploadGroup(3);
  const [title, setTitle] = React.useState('模拟用户任务');
  const [query, setQuery] = React.useState('请基于以下信息，生成若干典型用户画像并模拟他们围绕任务目标的真实评价与分歧点。');
  const [artifactSummary, setArtifactSummary] = React.useState('');
  const [visualGrounding, setVisualGrounding] = React.useState('');
  const [scenarioId, setScenarioId] = React.useState('promotion');
  const [personaTypes, setPersonaTypes] = React.useState<string[]>(['价格敏感型用户', '高内容消费型用户', '低熟悉度新用户']);
  const [ratingDimensions, setRatingDimensions] = React.useState<string[]>(['易用性', '吸引力', '信任感', '转化意愿', '情感共鸣']);

  return (
    <ToolShell {...props} title={meta.label} description={meta.description} icon={meta.icon}>
      {({ runTool, cancel, isRunning }) => {
        const canRun = Boolean(title.trim() && query.trim() && (artifactSummary.trim() || designImages.attachments.length));
        const run = () => runTool({
          command: toolCommands.persona,
          title: meta.label,
          attachments: designImages.attachments,
          parameters: {
            title,
            originalQuery: query,
            artifactSummary,
            visualGrounding,
            scenarioId,
            inputType: 'design_review',
            uploadedFiles: designImages.attachments,
            analysisPlan: {
              personaSimulationPlan: {
                task: query,
                personaTypes,
                simulationScenarios: scenarioId ? [scenarioId] : ['通用场景'],
                ratingDimensions,
              },
            },
          },
          text: joinLines([
            `任务标题：${title}`,
            `评审问题：${query}`,
            `模拟场景：${scenarioId || '通用场景'}`,
            formatList('Persona 类型', personaTypes),
            formatList('评分维度', ratingDimensions),
            artifactSummary ? `设计稿或方案摘要：${artifactSummary}` : undefined,
            visualGrounding ? `视觉观察：${visualGrounding}` : undefined,
            designImages.attachments.length ? `设计截图：${designImages.attachments.map((item) => `${item.name} ${item.url}`).join('；')}` : undefined,
          ]),
        });

        return (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="任务标题" required />
                <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label className="block">
                <FieldLabel label="模拟场景" />
                <Select
                  value={scenarioId}
                  onChange={setScenarioId}
                  className="w-full"
                  options={[
                    { value: '', label: '通用场景' },
                    { value: 'promotion', label: '大促' },
                    { value: 'women', label: '女性专场' },
                    { value: 'mother_baby', label: '母婴专场' },
                  ]}
                />
              </label>
            </div>
            <label className="block">
              <FieldLabel label="评审问题" required />
              <Input.TextArea value={query} onChange={(event) => setQuery(event.target.value)} rows={3} />
            </label>
            <ImageDragger group={designImages} title="设计截图" hint="上传设计稿、页面截图或关键区域，最多 3 张。" />
            <label className="block">
              <FieldLabel label="设计稿或方案摘要" />
              <Input.TextArea value={artifactSummary} onChange={(event) => setArtifactSummary(event.target.value)} rows={4} placeholder="描述页面目标、核心模块、行动路径和业务约束。" />
            </label>
            <label className="block">
              <FieldLabel label="视觉观察" />
              <Input.TextArea value={visualGrounding} onChange={(event) => setVisualGrounding(event.target.value)} rows={3} placeholder="补充你已经观察到的视觉层级、CTA、信息密度等问题。" />
            </label>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="Persona 类型" />
                <Select mode="tags" value={personaTypes} onChange={setPersonaTypes} className="w-full" />
              </label>
              <label className="block">
                <FieldLabel label="评分维度" />
                <Select mode="tags" value={ratingDimensions} onChange={setRatingDimensions} className="w-full" />
              </label>
            </div>
            <ActionRow cancel={cancel} onRun={run} loading={isRunning} disabled={!canRun || designImages.files.some((file) => file.status === 'uploading')} label="运行模拟用户" />
          </>
        );
      }}
    </ToolShell>
  );
};

export const ProjectVisionToolEntry: React.FC<ResearchToolEntryProps> = (props) => {
  const meta = toolMeta.vision;
  const designImages = useImageUploadGroup(3);
  const [title, setTitle] = React.useState('视觉评审任务');
  const [task, setTask] = React.useState('从结构、情感和行为三个视角对当前稿件做视觉评审。');
  const [businessGoal, setBusinessGoal] = React.useState('提升设计有效性与可用性');
  const [reviewDimensions, setReviewDimensions] = React.useState<string[]>(['视觉层次', '吸引力', 'CTA 可见性', '品牌联想度']);
  const [keyConcerns, setKeyConcerns] = React.useState<string[]>(['认知负担', '信息优先级', '行动路径是否清晰']);
  const [material, setMaterial] = React.useState('');

  return (
    <ToolShell {...props} title={meta.label} description={meta.description} icon={meta.icon}>
      {({ runTool, cancel, isRunning }) => {
        const canRun = Boolean(title.trim() && task.trim() && businessGoal.trim() && designImages.attachments.length);
        const run = () => runTool({
          command: toolCommands.vision,
          title: meta.label,
          attachments: designImages.attachments,
          parameters: {
            title,
            visualReviewPlan: { task, reviewDimensions, businessGoal, keyConcerns },
            uploadedFiles: designImages.attachments,
            material,
          },
          text: joinLines([
            `任务标题：${title}`,
            `视觉评审任务：${task}`,
            `业务目标：${businessGoal}`,
            formatList('评审维度', reviewDimensions),
            formatList('关键担忧', keyConcerns),
            material ? `评审材料：${material}` : undefined,
            `设计稿：${designImages.attachments.map((item) => `${item.name} ${item.url}`).join('；')}`,
          ]),
        });

        return (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="任务标题" required />
                <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label className="block">
                <FieldLabel label="业务目标" required />
                <Input value={businessGoal} onChange={(event) => setBusinessGoal(event.target.value)} />
              </label>
            </div>
            <label className="block">
              <FieldLabel label="视觉评审任务" required />
              <Input.TextArea value={task} onChange={(event) => setTask(event.target.value)} rows={3} />
            </label>
            <ImageDragger group={designImages} title="上传视觉稿" hint="支持页面截图、设计稿或局部细节，最多 3 张。" required />
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="评审维度" />
                <Select mode="tags" value={reviewDimensions} onChange={setReviewDimensions} className="w-full" />
              </label>
              <label className="block">
                <FieldLabel label="关键担忧" />
                <Select mode="tags" value={keyConcerns} onChange={setKeyConcerns} className="w-full" />
              </label>
            </div>
            <label className="block">
              <FieldLabel label="补充材料" />
              <Input.TextArea value={material} onChange={(event) => setMaterial(event.target.value)} rows={4} placeholder="补充页面结构、核心文案、分歧点或业务约束。" />
            </label>
            <ActionRow cancel={cancel} onRun={run} loading={isRunning} disabled={!canRun || designImages.files.some((file) => file.status === 'uploading')} label="运行视觉评审" />
          </>
        );
      }}
    </ToolShell>
  );
};

export const ProjectExperienceToolEntry: React.FC<ResearchToolEntryProps> = (props) => {
  const meta = toolMeta.experience;
  const designImages = useImageUploadGroup(3);
  const [title, setTitle] = React.useState('体验模型评估任务');
  const [task, setTask] = React.useState('使用体验模型库中的框架对当前稿件做结构化评估。');
  const [focusDimensions, setFocusDimensions] = React.useState<string[]>(['可用性', '认知负担', '决策支持']);
  const [preferredModelIds, setPreferredModelIds] = React.useState<string[]>(['nielsen_heuristics', 'fogg_behavior_model']);
  const [evaluationQuestions, setEvaluationQuestions] = React.useState<string[]>([
    '当前稿件最核心的体验优劣势是什么？',
    '哪些维度最可能影响用户的后续决策？',
  ]);
  const [journey, setJourney] = React.useState('');
  const [material, setMaterial] = React.useState('');

  return (
    <ToolShell {...props} title={meta.label} description={meta.description} icon={meta.icon}>
      {({ runTool, cancel, isRunning }) => {
        const canRun = Boolean(title.trim() && task.trim() && focusDimensions.length && evaluationQuestions.length);
        const run = () => runTool({
          command: toolCommands.experience,
          title: meta.label,
          attachments: designImages.attachments,
          parameters: {
            title,
            experienceModelPlan: { task, focusDimensions, preferredModelIds, evaluationQuestions },
            uploadedFiles: designImages.attachments,
            journey,
            material,
          },
          text: joinLines([
            `任务标题：${title}`,
            `体验模型任务：${task}`,
            formatList('关注维度', focusDimensions),
            formatList('偏好模型', preferredModelIds),
            formatList('评估问题', evaluationQuestions),
            journey ? `体验链路：${journey}` : undefined,
            material ? `方案内容：${material}` : undefined,
            designImages.attachments.length ? `链路截图：${designImages.attachments.map((item) => `${item.name} ${item.url}`).join('；')}` : undefined,
          ]),
        });

        return (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="任务标题" required />
                <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label className="block">
                <FieldLabel label="体验模型偏好" />
                <Select mode="tags" value={preferredModelIds} onChange={setPreferredModelIds} className="w-full" />
              </label>
            </div>
            <label className="block">
              <FieldLabel label="体验模型任务" required />
              <Input.TextArea value={task} onChange={(event) => setTask(event.target.value)} rows={3} />
            </label>
            <ImageDragger group={designImages} title="上传体验链路截图" hint="上传流程截图、页面序列或关键状态，最多 3 张。" />
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <FieldLabel label="关注维度" required />
                <Select mode="tags" value={focusDimensions} onChange={setFocusDimensions} className="w-full" />
              </label>
              <label className="block">
                <FieldLabel label="评估问题" required />
                <Select mode="tags" value={evaluationQuestions} onChange={setEvaluationQuestions} className="w-full" />
              </label>
            </div>
            <label className="block">
              <FieldLabel label="体验链路" />
              <Input.TextArea value={journey} onChange={(event) => setJourney(event.target.value)} rows={4} placeholder="按步骤描述用户从进入到完成任务的关键路径。" />
            </label>
            <label className="block">
              <FieldLabel label="方案内容" />
              <Input.TextArea value={material} onChange={(event) => setMaterial(event.target.value)} rows={4} placeholder="补充流程、页面、业务规则或用户反馈。" />
            </label>
            <ActionRow cancel={cancel} onRun={run} loading={isRunning} disabled={!canRun || designImages.files.some((file) => file.status === 'uploading')} label="运行体验模型评估" />
          </>
        );
      }}
    </ToolShell>
  );
};
