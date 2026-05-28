import { RequirementStatus, UserRole } from '../types';

type TransitionMatrix = Record<RequirementStatus, RequirementStatus[]>;

const transitionMatrix: TransitionMatrix = {
  draft: ['clarifying', 'cancelled'],
  clarifying: ['clarified', 'draft', 'cancelled'],
  clarified: ['pending_review', 'cancelled'],
  pending_review: ['full_doc_ready', 'review_rejected', 'cancelled'],
  review_rejected: ['clarified', 'pending_review', 'cancelled'],
  full_doc_ready: ['designing', 'cancelled'],
  designing: ['design_review', 'cancelled'],
  design_review: ['pending_acceptance', 'design_rejected', 'cancelled'],
  design_rejected: ['designing', 'design_review', 'cancelled'],
  pending_acceptance: ['completed', 'design_rejected', 'cancelled'],
  completed: [],
  cancelled: [],
};

const roleTargetStatus: Record<UserRole, RequirementStatus[]> = {
  requester: ['clarifying', 'clarified', 'completed', 'cancelled'],
  designer: ['pending_review', 'full_doc_ready', 'designing', 'design_review'],
  design_leader: ['full_doc_ready', 'designing', 'design_rejected', 'pending_acceptance', 'cancelled'],
  admin: [
    'draft',
    'clarifying',
    'clarified',
    'pending_review',
    'review_rejected',
    'full_doc_ready',
    'designing',
    'design_review',
    'design_rejected',
    'pending_acceptance',
    'completed',
    'cancelled',
  ],
};

const fullCycleDocumentWriters: UserRole[] = ['designer', 'design_leader', 'admin'];

export function canTransitionRequirementStatus(
  role: UserRole,
  from: RequirementStatus,
  to: RequirementStatus
): boolean {
  return transitionMatrix[from]?.includes(to) && roleTargetStatus[role]?.includes(to);
}

export function canGenerateFullCycleDocument(role: UserRole, status: RequirementStatus): boolean {
  if (status === 'pending_review') {
    return canTransitionRequirementStatus(role, status, 'full_doc_ready');
  }

  if (status === 'full_doc_ready') {
    return fullCycleDocumentWriters.includes(role);
  }

  return false;
}

export function hasMeaningfulDocument(input: unknown): boolean {
  if (!input) return false;
  if (typeof input === 'string') return input.trim().length > 0;
  if (typeof input !== 'object') return false;
  return Object.keys(input as Record<string, unknown>).length > 0;
}

export function normalizeTags(input: unknown): string[] {
  const rawTags = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,，、]/)
      : [];

  return Array.from(
    new Set(
      rawTags
        .map((tag) => String(tag).trim())
        .filter(Boolean)
    )
  );
}

export function normalizeOptionalText(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  const text = String(input).trim();
  return text || null;
}
