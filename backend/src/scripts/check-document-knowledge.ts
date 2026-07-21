import assert from 'assert';
import path from 'path';
import { pool, runWithRollback } from '../utils/db';
import {
  buildDocumentContextPrompt,
  debugSearchDocumentChunks,
  indexMarkdownCollection,
  searchDocumentChunks,
} from '../services/documentKnowledgeService';

async function main() {
  await runWithRollback(async () => {
    const rootPath = path.resolve(__dirname, '../../../data/2C-DesignWiki-4e72621');
    const result = await indexMarkdownCollection({
      name: '2C DesignWiki Smoke',
      rootPath,
      sourceType: 'markdown_wiki',
      metadata: { smoke: true },
    });

    assert.ok(result.collection.id, 'collection should be created');
    assert.ok(result.stats.scanned > 200, 'should scan the DesignWiki markdown files');
    assert.ok(result.stats.indexed > 200, 'should index markdown files');
    assert.ok(result.stats.chunks >= result.stats.indexed, 'should create chunks');

    const v16 = await searchDocumentChunks({
      collectionId: result.collection.id,
      text: 'V16 token 命名 V15 区别',
      limit: 12,
    });
    assert.ok(v16.length > 0, 'should find V16 token related chunks');
    assert.ok(
      v16.some((chunk) => chunk.relativePath.includes('jd-design-system-md-v16')),
      'V16 query should prefer V16 documents'
    );

    const relay = await searchDocumentChunks({
      collectionId: result.collection.id,
      text: 'Relay design-md spec-page skill',
      limit: 5,
    });
    assert.ok(relay.length > 0, 'should find Relay/design-md related chunks');

    const prompt = buildDocumentContextPrompt(relay);
    assert.ok(prompt.includes('原始资料证据'), 'prompt should mark chunks as document evidence');
    assert.ok(prompt.includes(relay[0].relativePath), 'prompt should include source path');

    const debug = await debugSearchDocumentChunks({
      collectionId: result.collection.id,
      text: 'design-md-to-spec-page skill 输入输出',
      limit: 3,
    });
    assert.ok(debug.keywords.includes('design-md-to-spec-page'), 'debug search should expose exact query tokens');
    assert.ok(debug.results.length > 0, 'debug search should return results');
    assert.ok(debug.results[0].scoreBreakdown, 'debug search should include score breakdown');
    assert.equal(
      debug.results[0].score,
      debug.results[0].scoreBreakdown?.total,
      'debug score should match score breakdown total'
    );
  });

  console.log('Document knowledge smoke checks passed');
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error('Document knowledge smoke checks failed:', err);
    await pool.end();
    process.exit(1);
  });
