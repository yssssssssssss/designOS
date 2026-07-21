import path from 'path';
import { Pool } from 'pg';
import { query, pool as targetPool } from '../utils/db';
import {
  syncJdSpecAssets,
  syncTaobaoCompetitors,
  taobaoDatabaseUrlFromEnv,
} from '../services/externalKnowledgeSync';

function flag(name: string) {
  return process.argv.includes(name);
}

function envFlag(name: string, defaultValue = true) {
  const value = (process.env[name] || '').trim().toLowerCase();
  if (!value) return defaultValue;
  return !['0', 'false', 'no', 'off'].includes(value);
}

function defaultJdReferencesDir() {
  return path.resolve(
    __dirname,
    '../../../../../jdc/jm-checktool/web/jm-ai-design-app_jd/references'
  );
}

async function main() {
  const taobaoOnly = flag('--taobao-only');
  const jdOnly = flag('--jd-only');
  const syncTaobao = !jdOnly && envFlag('SYNC_TAOBAO_COMPETITORS', true);
  const syncJd = !taobaoOnly && envFlag('SYNC_JD_COMPONENTS', true);

  if (syncTaobao) {
    const sourcePool = new Pool({
      connectionString: taobaoDatabaseUrlFromEnv(),
      max: 4,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 3000,
    });
    try {
      const limit = parseInt(process.env.TAOBAO_SYNC_LIMIT || '200', 10);
      const result = await syncTaobaoCompetitors(sourcePool.query.bind(sourcePool), query, limit);
      console.log(`Synced taobao competitors: read=${result.read}, upserted=${result.upserted}`);
    } finally {
      await sourcePool.end();
    }
  }

  if (syncJd) {
    const referencesDir = process.env.JD_COMPONENT_REFERENCES_DIR || defaultJdReferencesDir();
    const assetBaseUrl = process.env.JD_COMPONENT_ASSET_BASE_URL || 'http://127.0.0.1:8011';
    const result = await syncJdSpecAssets(referencesDir, assetBaseUrl, query);
    console.log(`Synced JD components: read=${result.read}, upserted=${result.upserted}`);
  }
}

main()
  .then(async () => {
    await targetPool.end();
  })
  .catch(async (err) => {
    console.error('External knowledge sync failed:', err);
    await targetPool.end();
    process.exit(1);
  });
