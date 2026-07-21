import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Collapse, Empty, Progress, Spin, Tag, message, Table } from 'antd';
import { ArrowLeftOutlined, ClockCircleOutlined, LoadingOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { getToolDisplayName, getToolTechnicalName } from '../utils/toolDisplay';

type MemoryCandidate = {
  id: string;
  target: 'personal' | 'project';
  type: string;
  title: string;
  content: string;
  confidence?: number;
  status: 'pending' | 'confirmed' | 'rejected';
};

type ConfirmedToolMemory = {
  id: string;
  memory_type: 'project' | 'personal';
  type: string;
  title: string;
  content: string;
  status?: 'active' | 'archived' | 'superseded' | 'deleted';
  created_at: string;
};

type ToolImageAttachment = {
  url: string;
  name: string;
  mimeType: string;
  size: number;
};

type ToolRunDetail = {
  id: string;
  command: string;
  title: string;
  status: string;
  input: { text?: string; attachments?: ToolImageAttachment[]; parameters?: Record<string, unknown> };
  result: Record<string, unknown> & {
    summary?: string;
    kind?: string;
    sections?: Array<{ title: string; items: string[] }>;
    warnings?: string[];
    overview?: OxygenProductOverview;
    records?: Array<OxygenProductRecord | JoyspaceSearchRecord>;
  };
  memoryCandidates?: MemoryCandidate[];
  memories?: ConfirmedToolMemory[];
  error?: string | null;
  created_at: string;
};

type OxygenProductRecord = {
  id?: string;
  title?: string;
  url?: string | null;
  imageUrl?: string | null;
  price?: string | number | null;
  shopName?: string | null;
  brand?: string | null;
  isSelf?: boolean | null;
};

type JoyspaceSearchRecord = {
  id?: string;
  rank?: number | null;
  title?: string;
  author?: string | null;
  erp?: string | null;
  url?: string | null;
  scope?: string | null;
  teamId?: string | null;
  preview?: string | null;
  updatedAt?: string | null;
};

type OxygenProductOverview = {
  total?: number;
  priceMin?: number | null;
  priceMax?: number | null;
  primaryPrice?: number | null;
  selfCount?: number;
  shopDistribution?: Record<string, number>;
  topRecords?: OxygenProductRecord[];
};

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function isRunningStatus(status?: string) {
  return status === 'running' || status === 'queued';
}

const hiddenResultKeys = new Set(['summary', 'sections', 'warnings', 'memoryCandidates', 'memoryCandidate', 'raw']);

function formatValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '无';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, any> {
  return isPlainRecord(value) ? value : {};
}

function getModuleResult(result?: ToolRunDetail['result']) {
  return asRecord(asRecord(result?.raw).moduleResult);
}

function getRawResult(result?: ToolRunDetail['result']) {
  return asRecord(result?.raw);
}

function getAnalysisPlan(result?: ToolRunDetail['result']) {
  return asRecord(getRawResult(result).analysisPlan);
}

function compactStrings(values: unknown[]) {
  return values
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function percentLabel(value: unknown) {
  return typeof value === 'number' ? `${(value * 100).toFixed(value >= 0.1 ? 1 : 2)}%` : formatValue(value);
}

function formatPrice(value?: string | number | null) {
  if (value === null || value === undefined || value === '') return '-';
  const number = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(number) ? `¥${number.toFixed(0)}` : String(value);
}

function truncateText(value: unknown, max = 180) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

function summarizeParameters(parameters?: Record<string, unknown>) {
  const record = asRecord(parameters);
  const title = truncateText(record.title, 64);
  const query = truncateText(record.query || record.originalQuery || record.task || record.material, 160);
  const modulePlan = asRecord(
    record.experienceModelPlan
      || record.visualReviewPlan
      || record.analysisPlan
      || record.aestheticQuantConfig
  );
  const planTask = truncateText(modulePlan.task, 120);
  const tags = [
    ...compactStrings(asArray(record.personaTypes)),
    ...compactStrings(asArray(record.focusDimensions)),
    ...compactStrings(asArray(record.reviewDimensions)),
  ].slice(0, 5);
  return { title, query, planTask, tags, count: Object.keys(record).length };
}

const MetricTag: React.FC<{ label: string; value?: unknown; color?: string }> = ({ label, value, color }) => (
  <Tag color={color} className="!m-0 !rounded-full !border-0 !px-3 !py-1 !text-[12px] !font-medium">
    {label}{value !== undefined && value !== null && value !== '' ? ` ${String(value)}` : ''}
  </Tag>
);

const SectionTitle: React.FC<{ title: string; eyebrow?: string; right?: React.ReactNode }> = ({ title, eyebrow, right }) => (
  <div className="mb-3 flex items-start justify-between gap-4">
    <div>
      {eyebrow ? <div className="tool-report-kicker mb-1">{eyebrow}</div> : null}
      <h3 className="m-0 text-[15px] font-semibold leading-6 text-[var(--color-text)]">{title}</h3>
    </div>
    {right}
  </div>
);

const ReportBlock: React.FC<{ title?: string; eyebrow?: string; className?: string; children: React.ReactNode }> = ({
  title,
  eyebrow,
  className = '',
  children,
}) => (
  <div className={`tool-report-block px-4 py-4 ${className}`}>
    {title ? <SectionTitle title={title} eyebrow={eyebrow} /> : null}
    {children}
  </div>
);

const TextList: React.FC<{ title: string; items: unknown[] }> = ({ title, items }) => {
  const values = compactStrings(items);
  if (!values.length) return null;
  return (
    <div className="tool-report-soft px-4 py-3">
      <div className="text-[13px] font-semibold text-[var(--color-text)]">{title}</div>
      <ul className="m-0 mt-2 space-y-2 pl-0 text-[13px] leading-6 text-[var(--color-text-secondary)]">
        {values.map((item) => (
          <li key={String(item)} className="flex gap-2">
            <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-accent)] opacity-70" />
            <span>{String(item)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const KeyValueGrid: React.FC<{ items: Array<[string, unknown]> }> = ({ items }) => {
  const visible = items.filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (!visible.length) return null;
  return (
    <div className="grid gap-2 text-[13px] text-[var(--color-text-secondary)] sm:grid-cols-2">
      {visible.map(([label, value]) => (
        <div key={label} className="tool-report-soft px-3 py-2.5">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-tertiary)]">{label}</div>
          <div className="whitespace-pre-wrap break-words text-[13px] leading-6 text-[var(--color-text-secondary)]">{formatValue(value)}</div>
        </div>
      ))}
    </div>
  );
};

const ObjectList: React.FC<{
  title: string;
  items: unknown[];
  renderItem?: (item: Record<string, any>, index: number) => React.ReactNode;
}> = ({ title, items, renderItem }) => {
  const values = items.filter((item) => item !== undefined && item !== null && item !== '');
  if (!values.length) return null;
  return (
    <ReportBlock title={title}>
      <div className="space-y-2">
        {values.map((item, index) => {
          const record = asRecord(item);
          return (
            <div key={`${title}-${index}`} className="tool-report-soft px-3 py-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
              {renderItem && Object.keys(record).length ? renderItem(record, index) : (
                typeof item === 'string' ? item : <ResultValue value={item} />
              )}
            </div>
          );
        })}
      </div>
    </ReportBlock>
  );
};

const ToolPlan: React.FC<{ run: ToolRunDetail }> = ({ run }) => {
  const plan = getAnalysisPlan(run.result);
  if (!Object.keys(plan).length) return null;
  const kind = run.result?.kind;
  const modulePlan =
    kind === 'persona' ? asRecord(plan.personaSimulationPlan)
      : kind === 'aesthetic' ? asRecord(plan.aestheticQuantPlan)
        : kind === 'vision' ? asRecord(plan.visualReviewPlan)
          : kind === 'experience' ? asRecord(plan.experienceModelPlan)
            : {};

  return (
    <ReportBlock title="本模块任务" eyebrow="Context">
      <div className="mt-3 space-y-3">
        <KeyValueGrid
          items={[
            ['核心目标', plan.coreGoal],
            ['稿件类型', plan.artifactType],
            ['目标人群', plan.targetAudience],
            ['业务背景', plan.businessContext],
            ['任务', modulePlan.task],
            ['业务目标', modulePlan.businessGoal],
          ]}
        />
        <TextList title="评估重点" items={asArray(plan.evaluationFocus)} />
        <TextList title="评审维度" items={asArray(modulePlan.reviewDimensions)} />
        <TextList title="关键关注" items={asArray(modulePlan.keyConcerns)} />
        <TextList title="ROI 关注" items={asArray(modulePlan.roiFocus)} />
        <TextList title="分析模式" items={asArray(modulePlan.analysisModes)} />
        <TextList title="评分方法" items={asArray(modulePlan.scoringMethod)} />
        <TextList title="关注维度" items={asArray(modulePlan.focusDimensions)} />
        <TextList title="偏好模型" items={asArray(modulePlan.preferredModelIds)} />
        <TextList title="评估问题" items={asArray(modulePlan.evaluationQuestions)} />
        <TextList title="Persona 类型" items={asArray(modulePlan.personaTypes)} />
        <TextList title="模拟场景" items={asArray(modulePlan.simulationScenarios)} />
        <TextList title="评分维度" items={asArray(modulePlan.ratingDimensions)} />
      </div>
    </ReportBlock>
  );
};

const ImagePreview: React.FC<{ title: string; url?: unknown; description?: string }> = ({ title, url, description }) => {
  if (typeof url !== 'string' || !url.trim()) return null;
  return (
    <div className="tool-report-soft px-4 py-3">
      <h3 className="m-0 text-[13px] font-semibold text-[var(--color-text)]">{title}</h3>
      {description ? <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">{description}</p> : null}
      <a href={url} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-2xl bg-[var(--color-surface)] p-2 transition hover:shadow-[var(--shadow-card-hover-color)]">
        <img src={url} alt={title} className="max-h-80 w-full object-contain" />
      </a>
    </div>
  );
};

const PersonaResult: React.FC<{ result: Record<string, any> }> = ({ result }) => {
  const aggregate = asRecord(result.aggregate);
  const reviews = asArray(result.reviews);
  const personas = asArray(result.digitalPersonas);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-[var(--color-surface-elevated)] px-4 py-3">
          <div className="text-[12px] text-[var(--color-text-secondary)]">Persona 数量</div>
          <div className="mt-1 text-[22px] font-semibold text-[var(--color-text)]">{reviews.length || personas.length}</div>
        </div>
        <div className="rounded-xl bg-[var(--color-surface-elevated)] px-4 py-3">
          <div className="text-[12px] text-[var(--color-text-secondary)]">共性痛点</div>
          <div className="mt-1 text-[22px] font-semibold text-[var(--color-text)]">{asArray(aggregate.sharedPainPoints).length}</div>
        </div>
        <div className="rounded-xl bg-[var(--color-surface-elevated)] px-4 py-3">
          <div className="text-[12px] text-[var(--color-text-secondary)]">分歧主题</div>
          <div className="mt-1 text-[22px] font-semibold text-[var(--color-text)]">{asArray(aggregate.divergences).length}</div>
        </div>
      </div>
      <TextList title="共性痛点" items={asArray(aggregate.sharedPainPoints)} />
      <TextList title="共性亮点" items={asArray(aggregate.sharedHighlights)} />
      <TextList title="主要分歧" items={asArray(aggregate.divergences)} />
      <TextList title="流失风险" items={asArray(aggregate.churnRisks)} />
      {result.task ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
          <b className="text-[var(--color-text)]">任务：</b>{result.task}
        </div>
      ) : null}
      {reviews.length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">各自回答</h3>
          <div className="mt-3 space-y-3">
            {reviews.map((review, index) => (
              <div key={`${review.personaName || index}`} className="rounded-lg bg-[var(--color-surface-muted)] px-3 py-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--color-text)]">{review.personaName || `Persona ${index + 1}`}</span>
                  <MetricTag label={review.stance || 'mixed'} color="blue" />
                  {review.overallScore !== undefined ? <MetricTag label="总体评分" value={`${review.overallScore}/10`} color="green" /> : null}
                  {review.actualModel ? <MetricTag label="模型" value={review.actualModel} color="purple" /> : null}
                </div>
                {review.description ? <p className="m-0 text-[12px] leading-5 text-[var(--color-text-tertiary)]">{review.description}</p> : null}
                {Object.keys(asRecord(review.scores)).length ? (
                  <div className="my-2 flex flex-wrap gap-2">
                    {Object.entries(asRecord(review.scores)).map(([key, value]) => <MetricTag key={key} label={key} value={value} />)}
                  </div>
                ) : null}
                <p className="m-0 text-[13px] leading-6 text-[var(--color-text-secondary)]"><b>第一印象：</b>{review.firstImpression || '-'}</p>
                <p className="m-0 mt-1 text-[13px] leading-6 text-[var(--color-text-secondary)]"><b>详细体验：</b>{review.detailedExperience || '-'}</p>
                {review.topChangeRequest ? <p className="m-0 mt-1 text-[13px] leading-6 text-amber-800"><b>最想改的点：</b>{review.topChangeRequest}</p> : null}
                {review.quoteToFriend ? <p className="m-0 mt-1 text-[13px] leading-6 text-emerald-800"><b>会对朋友说：</b>{review.quoteToFriend}</p> : null}
                {asArray(review.attemptedModels).length ? (
                  <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-tertiary)]">
                    尝试链路：{asArray(review.attemptedModels).join(' -> ')}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {personas.length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">人物画像</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {personas.map((persona, index) => (
              <div key={`${persona.profileId || index}`} className="rounded-lg bg-[var(--color-surface-muted)] px-3 py-3">
                <div className="font-semibold text-[var(--color-text)]">{persona.personaName || `画像 ${index + 1}`}</div>
                <p className="m-0 mt-1 text-[13px] leading-6 text-[var(--color-text-secondary)]">{persona.description}</p>
                <TextList title="顾虑" items={asArray(persona.concerns)} />
                <TextList title="动机" items={asArray(persona.motivations)} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};

const AestheticResult: React.FC<{ result: Record<string, any> }> = ({ result }) => {
  const dimensionScores = asRecord(result.dimensionScores);
  const wholeImage = asRecord(result.wholeImage);
  const attention = asRecord(result.attentionResult);
  const pair = asRecord(result.pairResult);
  const roiResults = asArray(result.roiResults);
  const confidence = asRecord(result.confidence);
  const layout = asRecord(result.layout);
  const uiUxMetrics = asRecord(result.uiUxMetrics);
  const attentionModels = asRecord(result.attentionModels);
  const riskHotspots = asArray(pair.riskHotspots);
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3">
        <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">总体结果</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <MetricTag label="综合分" value={result.overallScore} color="green" />
          <MetricTag label="状态" value={result.status} color="blue" />
          <MetricTag label="Profile" value={result.profileId} />
          <MetricTag label="深度" value={result.depth} />
          <MetricTag label="颜色" value={dimensionScores.overallColorScore} />
          <MetricTag label="冷暖" value={dimensionScores.temperatureScore} />
          <MetricTag label="丰富度" value={dimensionScores.colorfulnessScore} />
          <MetricTag label="和谐度" value={dimensionScores.harmonyScore} />
          <MetricTag label="焦点" value={dimensionScores.attentionFocusScore} color="cyan" />
          <MetricTag label="可信度" value={confidence.level || confidence.score} color="purple" />
        </div>
        {result.summary ? <p className="m-0 mt-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">{result.summary}</p> : null}
      </div>
      {Object.keys(layout).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">版面分析</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <MetricTag label="版面分" value={layout.score} color="green" />
            {asArray(layout.highlightedRoiIds).map((id) => <MetricTag key={String(id)} label="重点 ROI" value={id} color="orange" />)}
          </div>
          {layout.summary ? <p className="m-0 mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">{layout.summary}</p> : null}
          <TextList title="版面发现" items={asArray(layout.findings)} />
        </div>
      ) : null}
      {Object.keys(wholeImage).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">整图分析</h3>
          <div className="mt-3 grid gap-2 text-[13px] text-[var(--color-text-secondary)] sm:grid-cols-2">
            {['edgeDensity', 'textureComplexity', 'colorComplexity', 'dominantColor', 'brightness', 'textRecommendation', 'score'].map((key) => (
              <div key={key} className="rounded-lg bg-[var(--color-surface-muted)] px-3 py-2">{key}: {formatValue(wholeImage[key])}</div>
            ))}
          </div>
        </div>
      ) : null}
      {roiResults.length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">ROI 分析</h3>
          <div className="mt-3 space-y-2">
            {roiResults.map((roi, index) => (
              <div key={roi.id || index} className="rounded-lg bg-[var(--color-surface-muted)] px-3 py-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <b className="text-[var(--color-text)]">{roi.label || `ROI ${index + 1}`}</b>
                  <MetricTag label="得分" value={roi.score} color="green" />
                  {roi.attentionRank ? <MetricTag label="注意力第" value={roi.attentionRank} color="orange" /> : null}
                  {roi.attentionShare !== undefined ? <MetricTag label="吸睛占比" value={percentLabel(roi.attentionShare)} /> : null}
                </div>
                <KeyValueGrid
                  items={[
                    ['位置', `(${roi.x}, ${roi.y}) / ${roi.width} x ${roi.height}`],
                    ['主色', roi.dominantColor],
                    ['亮度', roi.brightness],
                    ['边缘密度', roi.edgeDensity],
                    ['纹理复杂度', roi.textureComplexity],
                    ['颜色复杂度', roi.colorComplexity],
                    ['平均注意力', roi.attentionAverage],
                    ['峰值注意力', roi.attentionPeak],
                    ['文字建议', roi.textRecommendation],
                  ]}
                />
                {roi.summary || roi.recommendation ? <p className="m-0 mt-2">{roi.summary || roi.recommendation}</p> : null}
                <ImagePreview title={`${roi.label || `ROI ${index + 1}`} 选区截图`} url={roi.previewImageUrl} />
                {asRecord(roi.vlmAnalysis).summary ? (
                  <div className="mt-2 rounded-lg border border-[var(--color-border-secondary)] px-3 py-2">
                    <div className="mb-1 font-semibold text-[var(--color-text)]">视觉模型解释</div>
                    <p className="m-0">{asRecord(roi.vlmAnalysis).summary}</p>
                    <ObjectList
                      title="维度解释"
                      items={asArray(asRecord(roi.vlmAnalysis).dimensionInsights)}
                      renderItem={(item) => (
                        <>
                          <div className="mb-1 flex flex-wrap gap-2">
                            <MetricTag label={item.label || item.name || '维度'} />
                            <MetricTag label="等级" value={item.severity} color={item.severity === 'high' ? 'red' : 'blue'} />
                            <MetricTag label="数据" value={item.metricValue} />
                          </div>
                          <p className="m-0">{item.modelObservation || item.metricInterpretation}</p>
                          {item.suggestion ? <p className="m-0 mt-1 text-emerald-800">建议：{item.suggestion}</p> : null}
                        </>
                      )}
                    />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {Object.keys(attention).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">注意力分析</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <MetricTag label="峰值" value={attention.peakAttentionScore} color="orange" />
            <MetricTag label="焦点平衡" value={attention.focusBalanceScore} />
            <MetricTag label="分散风险" value={attention.distractionRiskScore} color="red" />
          </div>
          <p className="m-0 mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">{attention.summary || formatValue(attention)}</p>
          <ImagePreview title="注意力热力图" url={attention.heatmapImage} description="热力图来自原工具结果，用于辅助判断第一眼注意力落点。" />
          <ObjectList
            title="注意力热点"
            items={asArray(attention.hotspots)}
            renderItem={(item) => (
              <>
                <div className="mb-1 flex flex-wrap gap-2">
                  <MetricTag label={item.label || item.id || '热点'} color="orange" />
                  <MetricTag label="强度" value={item.attentionScore} />
                  <MetricTag label="占比" value={percentLabel(item.attentionShare)} />
                  <MetricTag label="位置" value={`x ${item.xRatio} / y ${item.yRatio} / w ${item.widthRatio} / h ${item.heightRatio}`} />
                </div>
                <p className="m-0">{item.reason || item.summary || '-'}</p>
              </>
            )}
          />
        </div>
      ) : null}
      {Object.keys(attentionModels).length ? (
        <ObjectList
          title="语义注意力模拟"
          items={Object.entries(attentionModels).map(([key, value]) => ({ model: key, ...asRecord(value) }))}
          renderItem={(item) => (
            <>
              <div className="mb-1 flex flex-wrap gap-2">
                <MetricTag label={item.model} color="purple" />
                <MetricTag label="分数" value={item.score || item.focusBalanceScore || item.peakAttentionScore} />
              </div>
              <p className="m-0">{item.summary || item.explanation || '-'}</p>
              <TextList title="发现" items={asArray(item.findings)} />
            </>
          )}
        />
      ) : null}
      {Object.keys(pair).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">前景 / 背景配色分析</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <MetricTag label="对比度" value={pair.contrastRatio} />
            <MetricTag label="色相差" value={pair.hueDifference} />
            <MetricTag label="配色得分" value={pair.score} color="green" />
            <MetricTag label="冷暖关系" value={pair.temperatureRelation} />
          </div>
          {pair.harmonyTheory ? <p className="m-0 mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">{pair.harmonyTheory}</p> : null}
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <ImagePreview title="明度差热力图" url={pair.brightnessHeatmapImage} />
            <ImagePreview title="Delta E 色差热力图" url={pair.deltaEHeatmapImage} />
            <ImagePreview title="和谐风险热力图" url={pair.harmonyRiskHeatmapImage} />
          </div>
          <ObjectList
            title="高风险区域"
            items={riskHotspots}
            renderItem={(item) => (
              <>
                <div className="mb-1 flex flex-wrap gap-2">
                  <MetricTag label={item.label || item.id || '风险区'} color="red" />
                  <MetricTag label="风险" value={item.riskScore} />
                  <MetricTag label="主风险" value={item.primaryRiskType} color="orange" />
                  <MetricTag label="位置" value={`x ${item.xRatio} / y ${item.yRatio} / w ${item.widthRatio} / h ${item.heightRatio}`} />
                </div>
                <p className="m-0">{item.reason || '-'}</p>
              </>
            )}
          />
          {asRecord(pair.vlmAnalysis).summary ? (
            <div className="mt-3 rounded-lg bg-[var(--color-surface-muted)] px-3 py-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">
              <b className="text-[var(--color-text)]">视觉模型解释：</b>{asRecord(pair.vlmAnalysis).summary}
              <TextList title="主要发现" items={asArray(asRecord(pair.vlmAnalysis).findings)} />
              <TextList title="优化建议" items={asArray(asRecord(pair.vlmAnalysis).recommendations)} />
            </div>
          ) : null}
        </div>
      ) : null}
      {Object.keys(uiUxMetrics).length ? (
        <ObjectList
          title="UI/UX 量化指标"
          items={Object.entries(uiUxMetrics)
            .filter(([, value]) => isPlainRecord(value))
            .map(([key, value]) => ({ metric: key, ...asRecord(value) }))}
          renderItem={(item) => (
            <>
              <div className="mb-1 flex flex-wrap gap-2">
                <MetricTag label={item.metric} color="blue" />
                <MetricTag label="分数" value={item.score} color="green" />
                <MetricTag label="状态" value={item.status || item.confidenceLevel} />
                <MetricTag label="可信度" value={item.confidence} />
              </div>
              <p className="m-0">{item.summary || '-'}</p>
              <TextList title="发现" items={asArray(item.findings)} />
              <TextList title="建议" items={asArray(item.recommendations)} />
              <TextList title="告警" items={asArray(item.warnings)} />
            </>
          )}
        />
      ) : null}
      <TextList title="发现" items={asArray(result.findings)} />
      <TextList title="建议" items={asArray(result.recommendations)} />
      <TextList title="方法边界与告警" items={[...asArray(result.warnings), ...asArray(confidence.notes)]} />
    </div>
  );
};

const VisionResult: React.FC<{ result: Record<string, any> }> = ({ result }) => {
  const reviewers = asArray(result.reviewers);
  const conflicts = asArray(result.conflicts);
  return (
    <div className="space-y-3">
      {result.task ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
          <b className="text-[var(--color-text)]">任务：</b>{result.task}
        </div>
      ) : null}
      <TextList title="最高优先级动作" items={asArray(result.prioritizedActions)} />
      <TextList title="共识问题" items={asArray(result.consensus)} />
      {reviewers.length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">角色评审明细</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {reviewers.map((reviewer, index) => (
              <div key={`${reviewer.role || index}`} className="rounded-lg bg-[var(--color-surface-muted)] px-3 py-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--color-text)]">{reviewer.roleLabel || reviewer.role || `角色 ${index + 1}`}</span>
                  {reviewer.overallScore !== undefined ? <MetricTag label="评分" value={`${reviewer.overallScore}/10`} color="green" /> : null}
                  {reviewer.actualModel ? <MetricTag label="实际模型" value={reviewer.actualModel} color="blue" /> : null}
                  {reviewer.requestedModel ? <MetricTag label="请求模型" value={reviewer.requestedModel} /> : null}
                </div>
                {asArray(reviewer.attemptedModels).length ? (
                  <p className="m-0 mb-2 text-[12px] leading-5 text-[var(--color-text-tertiary)]">
                    尝试链路：{asArray(reviewer.attemptedModels).join(' -> ')}
                  </p>
                ) : null}
                <ObjectList
                  title="维度评审"
                  items={asArray(reviewer.dimensions)}
                  renderItem={(item) => (
                    <>
                      <div className="mb-1 flex flex-wrap gap-2">
                        <MetricTag label={item.name || '维度'} />
                        {item.score !== undefined ? <MetricTag label="评分" value={`${item.score}/10`} color="blue" /> : null}
                      </div>
                      <p className="m-0">{item.evidence || '-'}</p>
                      {item.suggestion ? <p className="m-0 mt-1 text-emerald-800">建议：{item.suggestion}</p> : null}
                    </>
                  )}
                />
                <ObjectList
                  title="问题清单"
                  items={asArray(reviewer.issues)}
                  renderItem={(item) => (
                    <>
                      <div className="mb-1 flex flex-wrap gap-2">
                        <MetricTag label={item.severity || 'issue'} color={item.severity === 'high' ? 'red' : item.severity === 'medium' ? 'orange' : 'blue'} />
                      </div>
                      <p className="m-0">{item.issue || item.content || '-'}</p>
                      {item.suggestion ? <p className="m-0 mt-1 text-emerald-800">建议：{item.suggestion}</p> : null}
                    </>
                  )}
                />
                {reviewer.topSuggestion ? <p className="m-0 mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]"><b>最高优先建议：</b>{reviewer.topSuggestion}</p> : null}
                <TextList title="Prompt 匹配原因" items={asArray(reviewer.promptMatchReasons)} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <ObjectList
        title="冲突主题"
        items={conflicts}
        renderItem={(item) => (
          <>
            <div className="mb-1 font-semibold text-[var(--color-text)]">{item.topic || item.title || '冲突主题'}</div>
            {asArray(item.items).length ? (
              <div className="space-y-2">
                {asArray(item.items).map((child, index) => {
                  const childRecord = asRecord(child);
                  return (
                    <div key={index} className="rounded-md bg-[var(--color-surface)] px-2 py-2">
                      <div className="mb-1 flex flex-wrap gap-2">
                        <MetricTag label={childRecord.model || childRecord.role || `观点 ${index + 1}`} color="purple" />
                        {childRecord.actualModel ? <MetricTag label="实际" value={childRecord.actualModel} color="blue" /> : null}
                      </div>
                      <p className="m-0">{formatValue(childRecord.content || child)}</p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="m-0">{formatValue(item.content || item)}</p>
            )}
          </>
        )}
      />
      <TextList title="可信度与边界" items={asArray(result.confidenceNotes)} />
      <TextList title="视觉评审提醒" items={asArray(result.warnings)} />
    </div>
  );
};

const ExperienceResult: React.FC<{ result: Record<string, any> }> = ({ result }) => {
  const diagnosis = asRecord(result.finalDiagnosis);
  const selection = asRecord(result.modelSelection);
  const overview = asRecord(result.artifactOverview);
  const primaryModel = asRecord(selection.primaryModel);
  const supportingModel = asRecord(selection.supportingModel);
  const evaluations = asArray(result.evaluations);
  return (
    <div className="space-y-3">
      {Object.keys(diagnosis).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">结论摘要</h3>
          <p className="m-0 mt-2 text-[18px] font-semibold leading-7 text-[var(--color-text)]">{diagnosis.oneLineDiagnosis || diagnosis.biggestIssue}</p>
          <p className="m-0 mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">{diagnosis.rewriteDirection || diagnosis.biggestIssue}</p>
          {diagnosis.biggestIssue ? (
            <p className="m-0 mt-2 text-[13px] leading-6 text-amber-800"><b>最大问题：</b>{diagnosis.biggestIssue}</p>
          ) : null}
          <TextList title="优先修改顺序" items={asArray(diagnosis.priorityFixOrder)} />
        </div>
      ) : null}
      {Object.keys(selection).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">框架选择</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <MetricTag label="主模型" value={primaryModel.modelName} color="blue" />
            <MetricTag label="辅助模型" value={supportingModel.modelName} color="purple" />
            <MetricTag label="模式" value={selection.mode} />
          </div>
          <TextList title="主模型维度" items={asArray(primaryModel.dimensions)} />
          <TextList title="辅助模型维度" items={asArray(supportingModel.dimensions)} />
          <TextList title="选择原因" items={asArray(selection.selectionReasons)} />
        </div>
      ) : null}
      {Object.keys(overview).length ? (
        <div className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
          <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">稿件理解</h3>
          <div className="mt-3 grid gap-2 text-[13px] text-[var(--color-text-secondary)] sm:grid-cols-2">
            <div>稿件类型：{formatValue(overview.artifactType)}</div>
            <div>目标：{formatValue(overview.objective)}</div>
            <div>证据状态：{overview.evidenceInsufficient ? '依据不足' : '依据充分'}</div>
            <div className="sm:col-span-2">原稿件摘要：{formatValue(overview.originalSummary)}</div>
          </div>
          <TextList title="目标用户" items={asArray(overview.targetUsers)} />
          <TextList title="预期动作" items={asArray(overview.expectedActions)} />
        </div>
      ) : null}
      <ObjectList
        title="维度汇总"
        items={asArray(result.dimensionSummary)}
        renderItem={(item) => (
          <>
            <div className="mb-1 flex flex-wrap gap-2">
              <MetricTag label={item.dimension || '维度'} />
              {item.score !== undefined ? <MetricTag label="评分" value={`${item.score}/10`} color="blue" /> : null}
            </div>
            <p className="m-0">{item.conclusion || '-'}</p>
            <TextList title="风险" items={asArray(item.risks)} />
            <TextList title="建议" items={asArray(item.suggestions)} />
          </>
        )}
      />
      <ObjectList
        title="逐片段分析"
        items={asArray(result.segmentFindings)}
        renderItem={(item) => (
          <>
            <div className="mb-1 flex flex-wrap gap-2">
              <MetricTag label={item.segmentRole || item.id || '片段'} color="blue" />
              {asArray(item.hitDimensions).map((dimension) => <MetricTag key={String(dimension)} label={dimension} />)}
            </div>
            {item.sourceText ? <p className="m-0 mb-1 rounded-md bg-[var(--color-surface)] px-2 py-1 text-[var(--color-text)]">{item.sourceText}</p> : null}
            <p className="m-0"><b>判断：</b>{item.judgment || '-'}</p>
            {item.evidence ? <p className="m-0 mt-1"><b>依据：</b>{item.evidence}</p> : null}
            {item.userImpact ? <p className="m-0 mt-1"><b>用户影响：</b>{item.userImpact}</p> : null}
            {item.suggestion ? <p className="m-0 mt-1 text-emerald-800"><b>建议：</b>{item.suggestion}</p> : null}
          </>
        )}
      />
      <ObjectList
        title="模型评估明细"
        items={evaluations}
        renderItem={(item) => (
          <>
            <div className="mb-1 flex flex-wrap gap-2">
              <MetricTag label={item.modelName || item.modelId || '模型'} color="purple" />
              {item.overallScore !== undefined ? <MetricTag label="评分" value={`${item.overallScore}/10`} color="green" /> : null}
              <MetricTag label="适用性" value={item.suitability} />
              <MetricTag label="证据边界" value={item.evidenceBoundary} />
            </div>
            {item.topPriorityFix ? <p className="m-0 text-amber-800"><b>最高优先修改：</b>{item.topPriorityFix}</p> : null}
            <ObjectList
              title="模型维度"
              items={asArray(item.dimensions)}
              renderItem={(dimension) => (
                <>
                  <div className="mb-1 flex flex-wrap gap-2">
                    <MetricTag label={dimension.name || '维度'} />
                    {dimension.score !== undefined ? <MetricTag label="评分" value={`${dimension.score}/10`} color="blue" /> : null}
                  </div>
                  <p className="m-0">{dimension.observation || dimension.rationale || '-'}</p>
                  {dimension.suggestion ? <p className="m-0 mt-1 text-emerald-800">建议：{dimension.suggestion}</p> : null}
                </>
              )}
            />
            <TextList title="风险" items={asArray(item.risks)} />
            <TextList title="限制" items={asArray(item.limitations)} />
          </>
        )}
      />
      <TextList title="方法边界与告警" items={asArray(result.warnings)} />
    </div>
  );
};

const OxygenProductResult: React.FC<{ run: ToolRunDetail }> = ({ run }) => {
  const records = (Array.isArray(run.result?.records) ? run.result.records : []) as OxygenProductRecord[];
  if (run.command !== '$oxygen.search' || records.length === 0) return null;

  const overview = run.result.overview || {};
  const priceRange = overview.priceMin && overview.priceMax
    ? `${formatPrice(overview.priceMin)} - ${formatPrice(overview.priceMax)}`
    : '-';
  const shops = Object.entries(overview.shopDistribution || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <div className="space-y-4">
      <ReportBlock title="商品结果概览" eyebrow="Oxygen Search">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">结果数量</div>
            <div className="mt-1 text-[22px] font-semibold text-[var(--color-text)]">{overview.total || records.length}</div>
          </div>
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">价格区间</div>
            <div className="mt-1 text-[18px] font-semibold text-[var(--color-text)]">{priceRange}</div>
          </div>
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">主流价格</div>
            <div className="mt-1 text-[18px] font-semibold text-[var(--color-text)]">{formatPrice(overview.primaryPrice)}</div>
          </div>
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">自营结果</div>
            <div className="mt-1 text-[18px] font-semibold text-[var(--color-text)]">{overview.selfCount || 0} / {overview.total || records.length}</div>
          </div>
        </div>
        {shops.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {shops.map(([shop, count]) => (
              <span key={shop} className="tool-report-chip">{shop} {count}</span>
            ))}
          </div>
        ) : null}
      </ReportBlock>

      <ReportBlock title="商品明细" eyebrow="Products">
        <Table
          rowKey={(record, index) => record.id || `${record.title}-${index}`}
          dataSource={records}
          pagination={records.length > 10 ? { pageSize: 10 } : false}
          size="small"
          scroll={{ x: 920 }}
          columns={[
            {
              title: '商品',
              dataIndex: 'title',
              width: 430,
              render: (_value, record: OxygenProductRecord) => (
                <div className="flex min-w-0 items-center gap-3">
                  {record.imageUrl ? (
                    <img src={record.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
                  ) : (
                    <div className="h-12 w-12 rounded-lg bg-[var(--color-surface-muted)]" />
                  )}
                  <div className="min-w-0">
                    <div className="line-clamp-2 font-semibold text-[var(--color-text)]">{record.title || '未命名商品'}</div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{record.id || '-'}</div>
                  </div>
                </div>
              ),
            },
            {
              title: '价格',
              dataIndex: 'price',
              width: 110,
              sorter: (a, b) => Number(a.price || 0) - Number(b.price || 0),
              render: (value) => <span className="font-semibold text-[var(--color-action)]">{formatPrice(value)}</span>,
            },
            {
              title: '店铺',
              dataIndex: 'shopName',
              width: 220,
              render: (value, record: OxygenProductRecord) => (
                <div>
                  <div className="text-[13px] text-[var(--color-text)]">{value || '-'}</div>
                  {record.isSelf ? <Tag color="blue" className="!m-0 !mt-1">自营</Tag> : null}
                </div>
              ),
            },
            {
              title: '链接',
              dataIndex: 'url',
              width: 120,
              render: (value) => value ? (
                <a href={String(value)} target="_blank" rel="noreferrer">打开商品</a>
              ) : '-',
            },
          ]}
        />
      </ReportBlock>
    </div>
  );
};

const JoyspaceSearchResult: React.FC<{ run: ToolRunDetail }> = ({ run }) => {
  const records = (Array.isArray(run.result?.records) ? run.result.records : []) as JoyspaceSearchRecord[];
  if (run.command !== '$joyspace.search' || records.length === 0) return null;

  return (
    <div className="space-y-4">
      <ReportBlock title="文档结果概览" eyebrow="JoySpace">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">结果数量</div>
            <div className="mt-1 text-[22px] font-semibold text-[var(--color-text)]">{records.length}</div>
          </div>
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">搜索范围</div>
            <div className="mt-1 text-[18px] font-semibold text-[var(--color-text)]">{String(run.result?.scope || 'auto')}</div>
          </div>
          <div className="tool-report-soft px-4 py-3">
            <div className="text-[11px] font-semibold text-[var(--color-text-tertiary)]">关键词</div>
            <div className="mt-1 line-clamp-1 text-[18px] font-semibold text-[var(--color-text)]">{String(run.result?.query || run.input?.text || '-')}</div>
          </div>
        </div>
      </ReportBlock>

      <ReportBlock title="文档明细" eyebrow="Documents">
        <Table
          rowKey={(record, index) => record.id || record.url || `${record.title}-${index}`}
          dataSource={records}
          pagination={records.length > 10 ? { pageSize: 10 } : false}
          size="small"
          scroll={{ x: 920 }}
          columns={[
            {
              title: '文档',
              dataIndex: 'title',
              width: 430,
              render: (_value, record: JoyspaceSearchRecord) => (
                <div className="min-w-0">
                  <div className="line-clamp-2 font-semibold text-[var(--color-text)]">{record.title || '未命名文档'}</div>
                  {record.preview ? (
                    <div className="mt-1 line-clamp-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">{record.preview}</div>
                  ) : null}
                </div>
              ),
            },
            {
              title: '作者',
              dataIndex: 'author',
              width: 140,
              render: (_value, record: JoyspaceSearchRecord) => record.author || record.erp || '-',
            },
            {
              title: '范围',
              dataIndex: 'scope',
              width: 120,
              render: (value) => value ? <Tag className="!m-0">{String(value)}</Tag> : '-',
            },
            {
              title: '更新时间',
              dataIndex: 'updatedAt',
              width: 180,
              render: (value) => value || '-',
            },
            {
              title: '链接',
              dataIndex: 'url',
              width: 120,
              render: (value) => value ? (
                <a href={String(value)} target="_blank" rel="noreferrer">打开文档</a>
              ) : '-',
            },
          ]}
        />
      </ReportBlock>
    </div>
  );
};

const ToolSpecificResult: React.FC<{ run: ToolRunDetail }> = ({ run }) => {
  if (run.command === '$oxygen.search' && Array.isArray(run.result?.records) && run.result.records.length > 0) {
    return <OxygenProductResult run={run} />;
  }
  if (run.command === '$joyspace.search' && Array.isArray(run.result?.records) && run.result.records.length > 0) {
    return <JoyspaceSearchResult run={run} />;
  }

  const moduleResult = getModuleResult(run.result);
  if (!Object.keys(moduleResult).length) return null;
  if (run.result?.kind === 'persona') return <PersonaResult result={moduleResult} />;
  if (run.result?.kind === 'aesthetic') return <AestheticResult result={moduleResult} />;
  if (run.result?.kind === 'vision') return <VisionResult result={moduleResult} />;
  if (run.result?.kind === 'experience') return <ExperienceResult result={moduleResult} />;
  return null;
};

const ResultValue: React.FC<{ value: unknown; depth?: number }> = ({ value, depth = 0 }) => {
  if (Array.isArray(value)) {
    if (value.length === 0) return <div className="text-[13px] text-[var(--color-text-tertiary)]">空</div>;
    return (
      <div className={depth === 0 ? 'space-y-2' : 'space-y-1.5'}>
        {value.map((item, index) => (
          <div key={index} className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
            <ResultValue value={item} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  if (isPlainRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return <div className="text-[13px] text-[var(--color-text-tertiary)]">空对象</div>;
    return (
      <div className={depth === 0 ? 'space-y-1' : 'space-y-1'}>
        {entries.map(([key, item]) => (
          <div key={key} className={depth > 1 ? 'py-1' : 'tool-report-row py-2 first:border-t-0'}>
            <div className="mb-1 text-[12px] font-semibold text-[var(--color-text-tertiary)]">{key}</div>
            <ResultValue value={item} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  const text = formatValue(value);
  return (
    <div className="whitespace-pre-wrap break-words text-[13px] leading-6 text-[var(--color-text-secondary)]">
      {text}
    </div>
  );
};

const ProjectToolRunResult: React.FC = () => {
  const { projectId, runId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: runResponse, isLoading, error, refetch } = useQuery({
    queryKey: ['tool-run', runId],
    queryFn: async () => {
      const res = await api.get(`/tools/runs/${runId}`);
      return res.data;
    },
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      const run = query.state.data?.data as ToolRunDetail | undefined;
      return isRunningStatus(run?.status) ? 2000 : false;
    },
  });

  const run: ToolRunDetail | undefined = runResponse?.data;
  const candidates = run?.memoryCandidates || [];
  const confirmedMemories = run?.memories || [];
  const attachments = run?.input?.attachments || [];
  const hasSpecificResult = Boolean(run && Object.keys(getModuleResult(run.result)).length);
  const hasOxygenProductResult = Boolean(
    run?.command === '$oxygen.search' &&
    Array.isArray(run.result?.records) &&
    run.result.records.length > 0
  );
  const hasJoyspaceResult = Boolean(
    run?.command === '$joyspace.search' &&
    Array.isArray(run.result?.records) &&
    run.result.records.length > 0
  );
  const parameterSummary = summarizeParameters(run?.input?.parameters);
  const toolName = run ? getToolDisplayName(run.command, run.title) : '';
  const extraResultEntries = Object.entries(run?.result || {})
    .filter(([key, value]) => !hiddenResultKeys.has(key) && value !== undefined && value !== null && value !== '');

  const confirmMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await api.post(`/tools/memory-candidates/${candidateId}/confirm`);
      return res.data.data;
    },
    onSuccess: async () => {
      message.success('记忆已保存');
      await queryClient.invalidateQueries({ queryKey: ['tool-run', runId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '保存记忆失败');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await api.post(`/tools/memory-candidates/${candidateId}/reject`);
      return res.data.data;
    },
    onSuccess: async () => {
      message.success('已忽略候选记忆');
      await queryClient.invalidateQueries({ queryKey: ['tool-run', runId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '忽略候选失败');
    },
  });

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spin />
      </div>
    );
  }

  if (!run) {
    return (
      <div className="surface-panel mx-auto max-w-4xl p-6">
        <h1 className="m-0 text-[20px] font-semibold">工具结果不存在</h1>
      </div>
    );
  }

  return (
    <div className="tool-report-page mx-auto max-w-6xl animate-fade-in space-y-5 pb-10">
      <section className="tool-report-hero p-6 md:p-7">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="tool-report-chip">{toolName}</span>
          {getToolTechnicalName(run.command) && getToolTechnicalName(run.command) !== toolName ? (
            <span className="tool-report-chip">命令 {getToolTechnicalName(run.command)}</span>
          ) : null}
          <Tag color={run.status === 'completed' ? 'green' : run.status === 'failed' ? 'red' : 'gold'} className="!m-0 !rounded-full !border-0 !px-3 !py-1">
            {isRunningStatus(run.status) ? 'running' : run.status}
          </Tag>
          <span className="tool-report-chip">{formatTime(run.created_at)}</span>
        </div>
        <div className="grid gap-5 lg:grid-cols-[1fr_240px]">
          <div>
            <div className="tool-report-kicker mb-2">Tool Result</div>
            <h1 className="m-0 text-[30px] font-semibold leading-tight text-[var(--color-text)] md:text-[36px]">
              {run.title}
            </h1>
            <p className="m-0 mt-3 max-w-3xl text-[14px] leading-7 text-[var(--color-text-secondary)]">
              {isRunningStatus(run.status)
                ? '工具任务已创建，正在分析输入内容。完成后本页会自动更新。'
                : run.result?.summary || run.error || '暂无摘要'}
            </p>
          </div>
          <div className="flex flex-col justify-between gap-3 lg:items-end">
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/projects/${projectId}/tools/runs`)} className="btn-ghost">
                运行中心
              </Button>
              <Button icon={<ReloadOutlined />} onClick={() => refetch()} className="btn-ghost">
                刷新
              </Button>
            </div>
            <div className="grid w-full grid-cols-3 gap-2 lg:w-[240px]">
              <div className="tool-report-soft px-3 py-3 text-center">
                <div className="text-[20px] font-semibold text-[var(--color-text)]">{attachments.length}</div>
                <div className="text-[11px] text-[var(--color-text-tertiary)]">图片</div>
              </div>
              <div className="tool-report-soft px-3 py-3 text-center">
                <div className="text-[20px] font-semibold text-[var(--color-text)]">{parameterSummary.count}</div>
                <div className="text-[11px] text-[var(--color-text-tertiary)]">参数</div>
              </div>
              <div className="tool-report-soft px-3 py-3 text-center">
                <div className="text-[20px] font-semibold text-[var(--color-text)]">{candidates.length}</div>
                <div className="text-[11px] text-[var(--color-text-tertiary)]">记忆</div>
              </div>
            </div>
          </div>
        </div>
        {isRunningStatus(run.status) ? (
          <div className="mt-5 tool-report-soft px-4 py-4">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
              <LoadingOutlined />
              工具运行中
            </div>
            <Progress percent={66} status="active" showInfo={false} />
          </div>
        ) : null}
      </section>

      {error ? (
        <Alert
          type="error"
          showIcon
          message="工具运行状态加载失败"
          description={(error as any)?.response?.data?.error || (error as Error).message}
        />
      ) : null}

      <section className="tool-report-panel p-5 md:p-6">
        <SectionTitle title="分析结果" eyebrow="Analysis" />
        {isRunningStatus(run.status) ? (
          <Empty description="工具正在运行，完成后会展示分析结果" />
        ) : run.status === 'failed' ? (
          <Alert type="error" showIcon message="工具运行失败" description={run.error || '请检查输入后重新运行。'} />
        ) : (
          <div className="space-y-4">

            {run.result?.summary ? (
              <div className="rounded-[22px] bg-[var(--color-action)] px-5 py-5 text-[var(--color-action-contrast)]">
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.08em] opacity-70">Summary</div>
                <p className="m-0 whitespace-pre-wrap text-[15px] leading-7">
                  {run.result.summary}
                </p>
              </div>
            ) : null}

            {hasSpecificResult || hasOxygenProductResult || hasJoyspaceResult ? <ToolSpecificResult run={run} /> : null}
            {hasSpecificResult ? <ToolPlan run={run} /> : null}

            {!hasSpecificResult && !hasOxygenProductResult && !hasJoyspaceResult ? (run.result?.sections || []).map((section) => (
              <ReportBlock key={section.title} title={section.title}>
                <ul className="m-0 mt-2 space-y-1 pl-5 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                  {section.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </ReportBlock>
            )) : null}

            {!hasSpecificResult && !hasOxygenProductResult && !hasJoyspaceResult ? extraResultEntries.map(([key, value]) => (
              <ReportBlock key={key} title={key}>
                <ResultValue value={value} />
              </ReportBlock>
            )) : null}

            {run.result?.warnings?.length ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-6 text-amber-900">
                {run.result.warnings.join('；')}
              </div>
            ) : null}

            {!run.result || Object.keys(run.result).length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-4 py-5 text-[13px] text-[var(--color-text-secondary)]">
                当前工具结果为空。
              </div>
            ) : null}
          </div>
        )}
      </section>

      <section className="tool-report-panel p-5 md:p-6">
        <SectionTitle title="输入上下文" eyebrow="Input" />
        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div className="space-y-3">
            {(parameterSummary.title || parameterSummary.query || parameterSummary.planTask || run.input?.text) ? (
              <div className="tool-report-soft px-4 py-4">
                {parameterSummary.title ? <div className="mb-2 text-[14px] font-semibold text-[var(--color-text)]">{parameterSummary.title}</div> : null}
                <p className="m-0 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                  {parameterSummary.query || parameterSummary.planTask || truncateText(run.input?.text, 240) || '无输入文本'}
                </p>
                {parameterSummary.tags.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {parameterSummary.tags.map((tag) => <span key={tag} className="tool-report-chip">{tag}</span>)}
                  </div>
                ) : null}
              </div>
            ) : null}
            <Collapse
              ghost
              className="tool-report-collapse"
              items={[
                {
                  key: 'text',
                  label: '查看完整输入文本',
                  children: (
                    <div className="tool-report-soft px-4 py-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                      {run.input?.text || '无输入文本'}
                    </div>
                  ),
                },
                ...(run.input?.parameters && Object.keys(run.input.parameters).length > 0 ? [{
                  key: 'parameters',
                  label: `查看原始输入参数（${parameterSummary.count} 项）`,
                  children: <ResultValue value={run.input.parameters} />,
                }] : []),
                ...(!isRunningStatus(run.status) && run.status !== 'failed' ? [{
                  key: 'raw',
                  label: '查看完整原始结果 JSON',
                  children: (
                    <pre className="max-h-[520px] overflow-auto rounded-2xl bg-[var(--color-surface-muted)] p-4 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                      {JSON.stringify(run.result || {}, null, 2)}
                    </pre>
                  ),
                }] : []),
              ]}
            />
          </div>
          <div>
            {attachments.length > 0 ? (
              <div className="grid gap-3">
                {attachments.slice(0, 3).map((item) => (
                  <a
                    key={item.url}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group overflow-hidden rounded-2xl bg-[var(--color-surface-muted)] p-2 no-underline transition hover:shadow-[var(--shadow-card-hover-color)]"
                  >
                    <img src={item.url} alt={item.name} className="h-36 w-full rounded-xl object-contain" />
                    <div className="truncate px-2 py-2 text-[12px] font-medium text-[var(--color-text-secondary)] group-hover:text-[var(--color-text)]">{item.name}</div>
                  </a>
                ))}
              </div>
            ) : (
              <div className="tool-report-soft px-4 py-8 text-center text-[13px] text-[var(--color-text-secondary)]">没有上传图片</div>
            )}
          </div>
        </div>
      </section>

      {confirmedMemories.length > 0 ? (
        <section className="tool-report-panel p-5 md:p-6">
          <SectionTitle title="已写入记忆" eyebrow="Memory Store" right={<span className="tool-report-chip">{confirmedMemories.length} 条</span>} />
          <div className="space-y-3">
            {confirmedMemories.map((memory) => (
              <div key={memory.id} className="tool-report-soft px-4 py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Tag color={memory.memory_type === 'personal' ? 'purple' : 'blue'} className="!m-0">
                    {memory.memory_type === 'personal' ? '个人记忆' : '项目记忆'}
                  </Tag>
                  <Tag className="!m-0">{memory.type}</Tag>
                  <Tag color={memory.status === 'active' || !memory.status ? 'green' : 'default'} className="!m-0">
                    {memory.status || 'active'}
                  </Tag>
                </div>
                <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">{memory.title}</h3>
                <p className="m-0 mt-1 text-[13px] leading-6 text-[var(--color-text-secondary)]">{memory.content}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="tool-report-panel p-5 md:p-6">
        <SectionTitle title="记忆候选" eyebrow="Memory" right={<span className="tool-report-chip">{candidates.length} 条</span>} />
        {candidates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-4 py-5 text-[13px] text-[var(--color-text-secondary)]">
            当前工具结果没有生成候选记忆。
          </div>
        ) : (
          <div className="space-y-3">
            {candidates.map((candidate) => (
              <div key={candidate.id} className="tool-report-soft px-4 py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Tag color={candidate.target === 'personal' ? 'purple' : 'blue'} className="!m-0">
                    {candidate.target === 'personal' ? '个人记忆' : '项目记忆'}
                  </Tag>
                  <Tag className="!m-0">{candidate.type}</Tag>
                  <Tag color={candidate.status === 'pending' ? 'gold' : candidate.status === 'confirmed' ? 'green' : 'default'} className="!m-0">
                    {candidate.status}
                  </Tag>
                </div>
                <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">{candidate.title}</h3>
                <p className="m-0 mt-1 text-[13px] leading-6 text-[var(--color-text-secondary)]">{candidate.content}</p>
                {candidate.status === 'pending' ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="small"
                      type="primary"
                      loading={confirmMutation.isPending}
                      onClick={() => confirmMutation.mutate(candidate.id)}
                      className="btn-primary !h-8"
                    >
                      保存记忆
                    </Button>
                    <Button
                      size="small"
                      loading={rejectMutation.isPending}
                      onClick={() => rejectMutation.mutate(candidate.id)}
                      className="btn-ghost !h-8"
                    >
                      忽略
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <Button onClick={() => navigate(`/projects/${projectId}`)} className="btn-ghost" icon={<ClockCircleOutlined />}>
          返回项目
        </Button>
      </div>
    </div>
  );
};

export default ProjectToolRunResult;
