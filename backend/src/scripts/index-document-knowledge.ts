import path from 'path';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';

import { pool } from '../utils/db';
import { indexMarkdownCollection } from '../services/documentKnowledgeService';

function readArg(name: string) {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) return process.argv[index + 1];
  return undefined;
}

async function main() {
  const rootPath = readArg('path') || path.resolve(__dirname, '../../../data/2C-DesignWiki-4e72621');
  const name = readArg('name') || '2C DesignWiki';
  const projectId = readArg('project-id') || null;
  const excludeArg = readArg('exclude') || '';
  const excludePaths = excludeArg.split(',').map((item) => item.trim()).filter(Boolean);

  const result = await indexMarkdownCollection({
    name,
    rootPath,
    projectId,
    sourceType: 'markdown_wiki',
    metadata: {
      indexedBy: 'index-document-knowledge',
    },
    excludePaths,
  });

  console.log(JSON.stringify({
    collection: {
      id: result.collection.id,
      name: result.collection.name,
      rootPath: result.collection.root_path,
    },
    stats: result.stats,
  }, null, 2));
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error('Document knowledge indexing failed:', err);
    await pool.end();
    process.exit(1);
  });
