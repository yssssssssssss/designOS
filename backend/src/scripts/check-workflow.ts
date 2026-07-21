import assert from 'assert';
import {
  buildRequirementCapabilities,
  canAssignRequirement,
  canDeleteRequirement,
  canGenerateFullCycleDocument,
  canGenerateRequirementAnalysis,
  canGenerateRequirementFullCycle,
  canMergeRequirementChange,
  canRestoreRequirement,
  canSubmitRequirementDesign,
  canTransitionRequirementStatus,
  getAvailableStatusTransitions,
  getRequirementAssignmentViolation,
  getRequirementDesignSubmissionViolation,
  getRequirementAnalysisGenerationViolation,
  getRequirementFullCycleGenerationViolation,
  getRequirementStatusTransitionViolation,
  hasMeaningfulDocument,
  normalizeTags,
} from '../services/requirementWorkflow';
import { JWTPayload } from '../types';
import {
  formatValidationIssues,
  optionalUuidSchema,
  tagsInputSchema,
} from '../utils/validation';

assert.equal(canTransitionRequirementStatus('requester', 'draft', 'clarifying'), true);
assert.equal(canTransitionRequirementStatus('requester', 'draft', 'completed'), false);
assert.equal(canTransitionRequirementStatus('requester', 'clarified', 'pending_review'), true);
assert.equal(canTransitionRequirementStatus('requester', 'pending_review', 'full_doc_ready'), true);
assert.equal(canTransitionRequirementStatus('designer', 'clarified', 'pending_review'), true);
assert.equal(canTransitionRequirementStatus('designer', 'clarified', 'full_doc_ready'), false);
assert.equal(canTransitionRequirementStatus('designer', 'full_doc_ready', 'designing'), true);
assert.equal(canTransitionRequirementStatus('designer', 'draft', 'designing'), false);
assert.equal(canTransitionRequirementStatus('designer', 'designing', 'design_review'), true);
assert.equal(canTransitionRequirementStatus('designer', 'full_doc_ready', 'design_review'), false);
assert.equal(canTransitionRequirementStatus('design_leader', 'design_review', 'pending_acceptance'), true);
assert.equal(canTransitionRequirementStatus('design_leader', 'full_doc_ready', 'designing'), true);
assert.equal(canTransitionRequirementStatus('design_leader', 'full_doc_ready', 'pending_acceptance'), false);
assert.equal(canTransitionRequirementStatus('admin', 'completed', 'draft'), false);
assert.equal(canTransitionRequirementStatus('admin', 'draft', 'cancelled'), true);

assert.equal(canGenerateFullCycleDocument('designer', 'pending_review'), true);
assert.equal(canGenerateFullCycleDocument('requester', 'pending_review'), true);
assert.equal(canGenerateFullCycleDocument('designer', 'full_doc_ready'), true);
assert.equal(canGenerateFullCycleDocument('designer', 'draft'), false);

assert.deepEqual(getAvailableStatusTransitions('requester', 'draft'), ['clarifying', 'cancelled']);
assert.deepEqual(getAvailableStatusTransitions('designer', 'full_doc_ready'), ['designing']);

const requester: JWTPayload = { userId: 'requester-1', username: 'requester', role: 'requester' };
const otherRequester: JWTPayload = { userId: 'requester-2', username: 'other', role: 'requester' };
const designer: JWTPayload = { userId: 'designer-1', username: 'designer', role: 'designer' };
const designLeader: JWTPayload = { userId: 'leader-1', username: 'leader', role: 'design_leader' };
const admin: JWTPayload = { userId: 'admin-1', username: 'admin', role: 'admin' };
const baseRequirement = {
  requester_id: requester.userId,
  designer_id: designer.userId,
  status: 'full_doc_ready' as const,
  analysis_document: { content: 'analysis' },
  full_cycle_document: { content: 'full cycle' },
  deleted_at: null,
};

assert.equal(canDeleteRequirement(baseRequirement, requester), true);
assert.equal(canDeleteRequirement(baseRequirement, otherRequester), false);
assert.equal(canDeleteRequirement(baseRequirement, admin), true);

assert.equal(canAssignRequirement(baseRequirement, requester), true);
assert.equal(canAssignRequirement(baseRequirement, designLeader), true);
assert.equal(canAssignRequirement({ ...baseRequirement, status: 'pending_review' }, designLeader), false);
assert.equal(canAssignRequirement({ ...baseRequirement, full_cycle_document: {} }, admin), false);
assert.deepEqual(getRequirementAssignmentViolation(baseRequirement, otherRequester), {
  httpStatus: 403,
  message: 'Only Design Leader, Admin, or the requester themselves can assign designers',
});
assert.deepEqual(getRequirementAssignmentViolation({ ...baseRequirement, status: 'pending_review' }, admin), {
  httpStatus: 409,
  message: 'Requirement must be full_doc_ready before assignment',
});

assert.equal(canSubmitRequirementDesign({ ...baseRequirement, status: 'designing' }, designer), true);
assert.equal(canSubmitRequirementDesign({ ...baseRequirement, status: 'designing' }, designLeader), false);
assert.equal(canSubmitRequirementDesign({ ...baseRequirement, status: 'full_doc_ready' }, designer), false);
assert.deepEqual(getRequirementDesignSubmissionViolation({ ...baseRequirement, status: 'designing' }, designLeader), {
  httpStatus: 403,
  message: 'Not authorized',
});

assert.equal(canMergeRequirementChange(designLeader), true);
assert.equal(canMergeRequirementChange(admin), true);
assert.equal(canMergeRequirementChange(requester), false);
assert.equal(canRestoreRequirement({ ...baseRequirement, deleted_at: new Date().toISOString() }, admin), true);
assert.equal(canRestoreRequirement(baseRequirement, admin), false);

const clarifiedRequirement = {
  requester_id: requester.userId,
  designer_id: null,
  status: 'clarified' as const,
  analysis_document: null,
  full_cycle_document: null,
  deleted_at: null,
};
assert.equal(canGenerateRequirementAnalysis(clarifiedRequirement, requester), true);
assert.equal(canGenerateRequirementAnalysis(clarifiedRequirement, otherRequester), false);
assert.equal(canGenerateRequirementAnalysis(clarifiedRequirement, designer), false);
assert.equal(canGenerateRequirementAnalysis({ ...clarifiedRequirement, designer_id: designer.userId }, designer), true);
assert.equal(canGenerateRequirementFullCycle({ ...clarifiedRequirement, status: 'pending_review', analysis_document: { content: 'analysis' } }, requester), true);
assert.equal(canGenerateRequirementFullCycle({ ...clarifiedRequirement, status: 'pending_review', analysis_document: { content: 'analysis' } }, otherRequester), false);
assert.deepEqual(getRequirementAnalysisGenerationViolation(clarifiedRequirement, otherRequester), {
  httpStatus: 403,
  message: 'Not authorized',
});
assert.deepEqual(
  getRequirementFullCycleGenerationViolation(
    { ...clarifiedRequirement, status: 'pending_review', analysis_document: { content: 'analysis' } },
    otherRequester
  ),
  {
    httpStatus: 403,
    message: 'Not authorized',
  }
);

assert.deepEqual(getRequirementStatusTransitionViolation(baseRequirement, requester, 'pending_review'), {
  httpStatus: 403,
  message: 'Invalid status transition',
});
assert.deepEqual(getRequirementStatusTransitionViolation(clarifiedRequirement, requester, 'pending_review'), {
  httpStatus: 409,
  message: 'Analysis document is required before pending_review',
});
assert.deepEqual(
  getRequirementStatusTransitionViolation({ ...baseRequirement, status: 'clarified', analysis_document: {} }, designer, 'pending_review'),
  {
    httpStatus: 409,
    message: 'Analysis document is required before pending_review',
  }
);

const capabilities = buildRequirementCapabilities(baseRequirement, requester);
assert.equal(capabilities.canDelete, true);
assert.equal(capabilities.canAssign, true);
assert.equal(capabilities.canSubmitDesign, false);
assert.deepEqual(capabilities.availableStatusTransitions, ['cancelled']);

assert.equal(hasMeaningfulDocument(undefined), false);
assert.equal(hasMeaningfulDocument({}), false);
assert.equal(hasMeaningfulDocument({ content: 'ok' }), true);

assert.deepEqual(normalizeTags([' app ', 'h5', 'app', '']), ['app', 'h5']);
assert.deepEqual(normalizeTags('app, h5，web、pc'), ['app', 'h5', 'web', 'pc']);
assert.deepEqual(normalizeTags(undefined), []);

assert.equal(optionalUuidSchema.safeParse('').success, true);
assert.equal(optionalUuidSchema.safeParse('not-a-uuid').success, false);
assert.equal(tagsInputSchema.safeParse(['app', 'h5']).success, true);
const invalidTags = tagsInputSchema.safeParse({ tag: 'app' });
assert.equal(invalidTags.success, false);
if (invalidTags.success) {
  throw new Error('invalid tag input should fail');
}
assert.deepEqual(formatValidationIssues(invalidTags.error), [
  { path: '', message: 'Invalid input' },
]);

console.log('workflow checks passed');
