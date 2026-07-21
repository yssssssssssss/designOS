import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import { z } from 'zod';
import { ResearchTaskType, researchTaskTypeSchema } from './researchSchemas';

const decisionNodeSchema = z.object({
  key: z.string().trim().min(1).max(120),
  question: z.string().trim().min(1).max(1000),
  applies_to: z.array(researchTaskTypeSchema).min(1),
  tier: z.enum(['core', 'optional']),
  trigger_conditions: z.array(z.string().trim().min(1).max(500)).min(1),
  related_tags: z.array(z.string().trim().min(1).max(120)).min(1),
}).strict();

const decisionGraphSchema = z.object({
  nodes: z.array(decisionNodeSchema).min(1).max(100),
}).strict().superRefine((graph, ctx) => {
  const seen = new Set<string>();
  graph.nodes.forEach((node, index) => {
    if (seen.has(node.key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nodes', index, 'key'],
        message: `duplicate decision node key: ${node.key}`,
      });
    }
    seen.add(node.key);
  });
});

type ParsedDecisionNode = z.infer<typeof decisionNodeSchema>;

export type DecisionNode = Readonly<Omit<
  ParsedDecisionNode,
  'applies_to' | 'trigger_conditions' | 'related_tags'
> & {
  applies_to: readonly ResearchTaskType[];
  trigger_conditions: readonly string[];
  related_tags: readonly string[];
}>;
export type DecisionGraph = Readonly<{ nodes: readonly DecisionNode[] }>;

const DEFAULT_GRAPH_PATH = path.resolve(__dirname, '../../../../..', 'orchestrator/decision-graph.yaml');
let cachedGraph: DecisionGraph | null = null;

function freezeGraph(graph: z.infer<typeof decisionGraphSchema>): DecisionGraph {
  const nodes = graph.nodes.map((node) => Object.freeze({
    ...node,
    applies_to: Object.freeze([...node.applies_to]),
    trigger_conditions: Object.freeze([...node.trigger_conditions]),
    related_tags: Object.freeze([...node.related_tags]),
  }));
  return Object.freeze({ nodes: Object.freeze(nodes) });
}

export function parseDecisionGraph(raw: string): DecisionGraph {
  const parsed = yaml.load(raw);
  return freezeGraph(decisionGraphSchema.parse(parsed));
}

export function loadDecisionGraph(filePath = DEFAULT_GRAPH_PATH): DecisionGraph {
  if (filePath === DEFAULT_GRAPH_PATH && cachedGraph) return cachedGraph;
  const graph = parseDecisionGraph(fs.readFileSync(filePath, 'utf8'));
  if (filePath === DEFAULT_GRAPH_PATH) cachedGraph = graph;
  return graph;
}

export function getEligibleNodes(
  taskType: ResearchTaskType,
  graph: DecisionGraph = loadDecisionGraph()
): readonly DecisionNode[] {
  researchTaskTypeSchema.parse(taskType);
  return Object.freeze(graph.nodes.filter((node) => node.applies_to.includes(taskType)));
}
