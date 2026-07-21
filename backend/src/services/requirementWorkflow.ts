import { JWTPayload, RequirementStatus, UserRole } from '../types';

export type RequirementActionViolation = {
  httpStatus: number;
  message: string;
};

export type RequirementCapabilities = {
  canDelete: boolean;
  canAssign: boolean;
  canSubmitDesign: boolean;
  canStartClarify: boolean;
  canGenerateAnalysis: boolean;
  canGenerateFullCycle: boolean;
  canAddComment: boolean;
  canProposeChange: boolean;
  canMergeChange: boolean;
  canRestore: boolean;
  availableStatusTransitions: RequirementStatus[];
};

export type RequirementWorkflowRow = {
  requester_id?: string | null;
  designer_id?: string | null;
  design_leader_id?: string | null;
  design_project_id?: string | null;
  status?: RequirementStatus;
  analysis_document?: unknown;
  full_cycle_document?: unknown;
  deleted_at?: Date | string | null;
};

type TransitionMatrix = Record<RequirementStatus, RequirementStatus[]>;

const requirementStatuses: RequirementStatus[] = [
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
];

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
  requester: ['clarifying', 'clarified', 'pending_review', 'full_doc_ready', 'completed', 'cancelled'],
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

const fullCycleDocumentWriters: UserRole[] = ['requester', 'designer', 'design_leader', 'admin'];
const clarificationEditableStatuses: RequirementStatus[] = [
  'draft',
  'clarifying',
  'clarified',
  'pending_review',
  'review_rejected',
];

function isActiveRequirement(requirement: RequirementWorkflowRow): boolean {
  return !requirement.deleted_at;
}

function isRequesterOwner(requirement: RequirementWorkflowRow, user: JWTPayload): boolean {
  return user.role === 'requester' && requirement.requester_id === user.userId;
}

export function isRequirementOriginator(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
): boolean {
  if (requirement.requester_id === user.userId) return true;
  if (requirement.design_project_id && userStakeholderProjectIds.includes(requirement.design_project_id)) {
    return true;
  }
  return false;
}

function isAssignedDesigner(requirement: RequirementWorkflowRow, user: JWTPayload): boolean {
  return user.role === 'designer' && requirement.designer_id === user.userId;
}

function canManageDesignAssignment(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  return user.role === 'admin' || user.role === 'design_leader' || isRequirementOriginator(requirement, user, userStakeholderProjectIds);
}

function canWorkOnRequirementDocuments(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  return user.role === 'admin' ||
    user.role === 'design_leader' ||
    isRequirementOriginator(requirement, user, userStakeholderProjectIds) ||
    isAssignedDesigner(requirement, user);
}

export function canTransitionRequirementStatus(
  role: UserRole,
  from: RequirementStatus,
  to: RequirementStatus
): boolean {
  return transitionMatrix[from]?.includes(to) && roleTargetStatus[role]?.includes(to);
}

export function getAvailableStatusTransitions(role: UserRole, status?: RequirementStatus, isOriginator = false): RequirementStatus[] {
  if (!status) return [];
  const byRole = requirementStatuses.filter((nextStatus) => canTransitionRequirementStatus(role, status, nextStatus));
  if (isOriginator && role !== 'requester' && role !== 'admin') {
    const byRequester = requirementStatuses.filter((nextStatus) => canTransitionRequirementStatus('requester', status, nextStatus));
    const merged = new Set([...byRole, ...byRequester]);
    return requirementStatuses.filter((s) => merged.has(s));
  }
  return byRole;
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

export function canDeleteRequirement(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  return isActiveRequirement(requirement) && (user.role === 'admin' || isRequirementOriginator(requirement, user, userStakeholderProjectIds));
}

export function canAssignRequirement(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  return isActiveRequirement(requirement) &&
    canManageDesignAssignment(requirement, user, userStakeholderProjectIds) &&
    requirement.status === 'full_doc_ready' &&
    hasMeaningfulDocument(requirement.full_cycle_document);
}

export function canSubmitRequirementDesign(requirement: RequirementWorkflowRow, user: JWTPayload): boolean {
  const status = requirement.status;
  if (!isActiveRequirement(requirement) || !status) return false;
  return isAssignedDesigner(requirement, user) &&
    ['designing', 'design_rejected'].includes(status) &&
    canTransitionRequirementStatus(user.role, status, 'design_review');
}

export function canStartRequirementClarification(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  const status = requirement.status;
  if (!isActiveRequirement(requirement) || !status) return false;
  return (user.role === 'admin' || isRequirementOriginator(requirement, user, userStakeholderProjectIds)) &&
    clarificationEditableStatuses.includes(status);
}

export function canGenerateRequirementAnalysis(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  const status = requirement.status;
  if (!isActiveRequirement(requirement) || !status) return false;
  if (!canWorkOnRequirementDocuments(requirement, user, userStakeholderProjectIds)) return false;
  if (canTransitionRequirementStatus(user.role, status, 'pending_review')) return true;
  if (isRequirementOriginator(requirement, user, userStakeholderProjectIds) && canTransitionRequirementStatus('requester', status, 'pending_review')) return true;
  return false;
}

export function canGenerateRequirementFullCycle(requirement: RequirementWorkflowRow, user: JWTPayload, userStakeholderProjectIds: string[] = []): boolean {
  const status = requirement.status;
  if (!isActiveRequirement(requirement) || !status) return false;
  if (!canWorkOnRequirementDocuments(requirement, user, userStakeholderProjectIds)) return false;
  if (canGenerateFullCycleDocument(user.role, status)) return true;
  if (isRequirementOriginator(requirement, user, userStakeholderProjectIds) && canGenerateFullCycleDocument('requester', status)) return true;
  return false;
}

export function canMergeRequirementChange(user: JWTPayload): boolean {
  return user.role === 'admin' || user.role === 'design_leader';
}

export function canRestoreDeletedRequirement(user: JWTPayload): boolean {
  return user.role === 'admin';
}

export function canRestoreRequirement(requirement: RequirementWorkflowRow, user: JWTPayload): boolean {
  return !isActiveRequirement(requirement) && canRestoreDeletedRequirement(user);
}

export function getRequirementStatusTransitionViolation(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  nextStatus: RequirementStatus,
  userStakeholderProjectIds: string[] = []
): RequirementActionViolation | null {
  const currentStatus = requirement.status;
  const canByRole = currentStatus && canTransitionRequirementStatus(user.role, currentStatus, nextStatus);
  const canByOriginator = !canByRole && currentStatus &&
    isRequirementOriginator(requirement, user, userStakeholderProjectIds) &&
    canTransitionRequirementStatus('requester', currentStatus, nextStatus);

  if (!canByRole && !canByOriginator) {
    return { httpStatus: 403, message: 'Invalid status transition' };
  }

  if (nextStatus === 'pending_review' && !hasMeaningfulDocument(requirement.analysis_document)) {
    return { httpStatus: 409, message: 'Analysis document is required before pending_review' };
  }

  if (nextStatus === 'full_doc_ready' && !hasMeaningfulDocument(requirement.full_cycle_document)) {
    return { httpStatus: 409, message: 'Full cycle document is required before full_doc_ready' };
  }

  return null;
}

export function getRequirementAssignmentViolation(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
): RequirementActionViolation | null {
  if (!canManageDesignAssignment(requirement, user, userStakeholderProjectIds)) {
    return {
      httpStatus: 403,
      message: 'Only Design Leader, Admin, or the requester themselves can assign designers',
    };
  }

  if (requirement.status !== 'full_doc_ready') {
    return { httpStatus: 409, message: 'Requirement must be full_doc_ready before assignment' };
  }

  if (!hasMeaningfulDocument(requirement.full_cycle_document)) {
    return { httpStatus: 409, message: 'Full cycle document is required before assignment' };
  }

  return null;
}

export function getRequirementDesignSubmissionViolation(
  requirement: RequirementWorkflowRow,
  user: JWTPayload
): RequirementActionViolation | null {
  if (!isAssignedDesigner(requirement, user)) {
    return { httpStatus: 403, message: 'Not authorized' };
  }

  const status = requirement.status;
  if (!status || !canTransitionRequirementStatus(user.role, status, 'design_review')) {
    return { httpStatus: 403, message: 'Invalid status transition' };
  }

  return null;
}

export function getRequirementAnalysisGenerationViolation(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
): RequirementActionViolation | null {
  if (!canWorkOnRequirementDocuments(requirement, user, userStakeholderProjectIds)) {
    return { httpStatus: 403, message: 'Not authorized' };
  }

  const status = requirement.status;
  const canByRole = status && canTransitionRequirementStatus(user.role, status, 'pending_review');
  const canByOriginator = !canByRole && status &&
    isRequirementOriginator(requirement, user, userStakeholderProjectIds) &&
    canTransitionRequirementStatus('requester', status, 'pending_review');
  if (!canByRole && !canByOriginator) {
    return { httpStatus: 403, message: 'Invalid status transition' };
  }
  return null;
}

export function getRequirementFullCycleGenerationViolation(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
): RequirementActionViolation | null {
  if (!canWorkOnRequirementDocuments(requirement, user, userStakeholderProjectIds)) {
    return { httpStatus: 403, message: 'Not authorized' };
  }

  const status = requirement.status;
  const canByRole = status && canGenerateFullCycleDocument(user.role, status);
  const canByOriginator = !canByRole && status &&
    isRequirementOriginator(requirement, user, userStakeholderProjectIds) &&
    canGenerateFullCycleDocument('requester', status);
  if (!canByRole && !canByOriginator) {
    return { httpStatus: 403, message: 'Invalid status transition' };
  }
  return null;
}

export function buildRequirementCapabilities(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
): RequirementCapabilities {
  const isActive = isActiveRequirement(requirement);

  return {
    canDelete: canDeleteRequirement(requirement, user, userStakeholderProjectIds),
    canAssign: canAssignRequirement(requirement, user, userStakeholderProjectIds),
    canSubmitDesign: canSubmitRequirementDesign(requirement, user),
    canStartClarify: canStartRequirementClarification(requirement, user, userStakeholderProjectIds),
    canGenerateAnalysis: canGenerateRequirementAnalysis(requirement, user, userStakeholderProjectIds),
    canGenerateFullCycle: canGenerateRequirementFullCycle(requirement, user, userStakeholderProjectIds),
    canAddComment: isActive,
    canProposeChange: isActive,
    canMergeChange: isActive && canMergeRequirementChange(user),
    canRestore: canRestoreRequirement(requirement, user),
    availableStatusTransitions: isActive
      ? getAvailableStatusTransitions(user.role, requirement.status, isRequirementOriginator(requirement, user, userStakeholderProjectIds))
      : [],
  };
}

export function attachRequirementCapabilities<T extends RequirementWorkflowRow>(
  requirement: T,
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
) {
  return {
    ...requirement,
    capabilities: buildRequirementCapabilities(requirement, user, userStakeholderProjectIds),
  };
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
