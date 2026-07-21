import {
  MarkdownSkill,
  listMarkdownSkills,
} from '../../../services/markdownSkillRegistry';
import {
  listToolRuntimeStatuses,
  listTools,
} from '../../../services/toolRegistry';
import {
  capabilityAvailabilitySchema,
  capabilityRiskSchema,
  capabilityTypeSchema,
} from '../domain/researchSchemas';
import { z } from 'zod';

const capabilityDescriptorSchema = z.object({
  id: z.string().trim().min(1).max(160),
  type: capabilityTypeSchema,
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().min(1).max(2000),
  tags: z.array(z.string().trim().min(1).max(120)),
  risk: capabilityRiskSchema,
  status: z.enum(['active', 'draft', 'deprecated']),
  availability: capabilityAvailabilitySchema,
  fallback: z.boolean(),
  degradation_notice: z.string().trim().min(1).max(1000).nullable(),
  input_schema_summary: z.record(z.unknown()),
}).strict();

export type CapabilityDescriptor = z.infer<typeof capabilityDescriptorSchema>;

type ToolMetadata = {
  tags: string[];
  risk: CapabilityDescriptor['risk'];
  fallback: boolean;
};

export const RESEARCH_CAPABILITY_METADATA: Readonly<Record<string, ToolMetadata>> = Object.freeze({
  '$memory.search': { tags: ['knowledge', 'research_design'], risk: 'low', fallback: false },
  '$project.context': { tags: ['context', 'research_design'], risk: 'low', fallback: false },
  '$project.sources': { tags: ['source', 'evidence'], risk: 'low', fallback: false },
  '$project.gaps': { tags: ['research_design', 'method'], risk: 'low', fallback: false },
  '$project.next': { tags: ['method', 'recommendation'], risk: 'low', fallback: false },
  '$oxygen.search': { tags: ['competitive', 'benchmark'], risk: 'medium', fallback: false },
  '$oxygen.comments': { tags: ['voc', 'qualitative'], risk: 'medium', fallback: false },
  '$research.persona': { tags: ['persona', 'segmentation'], risk: 'low', fallback: true },
  '$research.aesthetic': { tags: ['eye_tracking', 'usability'], risk: 'low', fallback: true },
  '$research.vision': { tags: ['usability', 'experience'], risk: 'low', fallback: true },
  '$research.experience': { tags: ['competitive', 'benchmark', 'experience'], risk: 'low', fallback: true },
});

type SerializedTool = ReturnType<typeof listTools>[number];
type RuntimeStatuses = Awaited<ReturnType<typeof listToolRuntimeStatuses>>;

export type CapabilityCatalogDependencies = {
  tools?: SerializedTool[];
  skills?: MarkdownSkill[];
  runtimeStatuses?: RuntimeStatuses;
};

function normalizeTags(tags: string[]) {
  const aliases: Record<string, string> = {
    competitor: 'competitive',
    '竞品': 'competitive',
    '竞品分析': 'competitive',
    '用户反馈': 'voc',
    '用户之声': 'voc',
  };
  return Array.from(new Set(tags.flatMap((tag) => {
    const normalized = tag.trim().toLowerCase();
    if (!normalized) return [];
    return aliases[normalized] ? [normalized, aliases[normalized]] : [normalized];
  })));
}

function skillDescriptor(skill: MarkdownSkill): CapabilityDescriptor {
  return capabilityDescriptorSchema.parse({
    id: skill.command,
    type: 'skill',
    title: skill.title,
    description: skill.description,
    tags: normalizeTags(skill.tags),
    risk: 'low',
    status: skill.enabled ? 'active' : 'draft',
    availability: 'ready',
    fallback: false,
    degradation_notice: null,
    input_schema_summary: { requiresInput: skill.requiresInput },
  });
}

function toolDescriptors(tools: SerializedTool[], runtimeStatuses: RuntimeStatuses) {
  const toolByCommand = new Map(tools.map((tool) => [tool.command, tool]));
  const runtimeByCommand = new Map(runtimeStatuses.tools.map((status) => [status.command, status]));

  return Object.entries(RESEARCH_CAPABILITY_METADATA).map(([command, metadata]) => {
    const tool = toolByCommand.get(command);
    if (!tool) throw new Error(`research capability tool is not registered: ${command}`);
    const runtime = runtimeByCommand.get(command);
    const availability = runtime?.status || 'ready';
    if (availability === 'degraded' && !metadata.fallback) {
      return capabilityDescriptorSchema.parse({
        id: tool.command,
        type: 'tool',
        title: tool.title,
        description: tool.description,
        tags: normalizeTags(metadata.tags),
        risk: metadata.risk,
        status: 'active',
        availability: 'unavailable',
        fallback: false,
        degradation_notice: runtime?.message || 'Tool dependency is degraded without fallback',
        input_schema_summary: { requiresInput: tool.requiresInput },
      });
    }
    return capabilityDescriptorSchema.parse({
      id: tool.command,
      type: 'tool',
      title: tool.title,
      description: tool.description,
      tags: normalizeTags(metadata.tags),
      risk: metadata.risk,
      status: 'active',
      availability,
      fallback: metadata.fallback,
      degradation_notice: availability === 'degraded' ? runtime?.message || 'Using configured fallback' : null,
      input_schema_summary: { requiresInput: tool.requiresInput },
    });
  });
}

export async function buildCapabilityCatalog(
  dependencies: CapabilityCatalogDependencies = {}
): Promise<CapabilityDescriptor[]> {
  const tools = dependencies.tools || listTools();
  const skills = dependencies.skills || await listMarkdownSkills({ includeDisabled: true });
  const runtimeStatuses = dependencies.runtimeStatuses || await listToolRuntimeStatuses();
  const descriptors = [
    ...skills.map(skillDescriptor),
    ...toolDescriptors(tools, runtimeStatuses),
  ];
  const ids = descriptors.map((descriptor) => descriptor.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error('research capability ids must be globally unique');
  }
  return descriptors;
}

export function availableCapabilities(capabilities: CapabilityDescriptor[]) {
  return capabilities.filter((capability) => (
    capability.status === 'active'
    && capability.availability !== 'unavailable'
    && (capability.availability !== 'degraded' || capability.fallback)
  ));
}
