import assert from 'assert';
import {
  canGenerateFullCycleDocument,
  canTransitionRequirementStatus,
  hasMeaningfulDocument,
  normalizeTags,
} from '../services/requirementWorkflow';
import {
  formatValidationIssues,
  optionalUuidSchema,
  tagsInputSchema,
} from '../utils/validation';

assert.equal(canTransitionRequirementStatus('requester', 'draft', 'clarifying'), true);
assert.equal(canTransitionRequirementStatus('requester', 'draft', 'completed'), false);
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
assert.equal(canGenerateFullCycleDocument('requester', 'pending_review'), false);
assert.equal(canGenerateFullCycleDocument('designer', 'full_doc_ready'), true);
assert.equal(canGenerateFullCycleDocument('designer', 'draft'), false);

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
