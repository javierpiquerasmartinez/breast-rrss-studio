import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { buildServer } from './app.js';
import { createCloudAuthVerifier } from './auth.js';
import { SupabaseContextStore } from './context-repository.js';
import { R2MediaStorage } from './media-storage.js';
import { SupabasePieceStore } from './piece-repository.js';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Falta la variable de entorno obligatoria: ${name}`);
  }
  return value;
}

export async function buildCloudServerFromEnv(options?: {
  logger?: boolean;
  staticDir?: string;
}): Promise<FastifyInstance> {
  const supabaseUrl = requireEnv('SUPABASE_URL');
  const supabaseServiceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  const rawTokens = [
    ...(process.env.STUDIO_API_TOKEN ? [process.env.STUDIO_API_TOKEN] : []),
    ...(process.env.STUDIO_API_TOKENS ? process.env.STUDIO_API_TOKENS.split(',') : []),
  ]
    .map((t) => t.trim())
    .filter(Boolean);
  if (rawTokens.length === 0) {
    throw new Error('Falta STUDIO_API_TOKEN o STUDIO_API_TOKENS en las variables de entorno.');
  }
  const r2AccountId = requireEnv('R2_ACCOUNT_ID');
  const r2AccessKeyId = requireEnv('R2_ACCESS_KEY_ID');
  const r2SecretAccessKey = requireEnv('R2_SECRET_ACCESS_KEY');
  const r2BucketName = requireEnv('R2_BUCKET_NAME');

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const pieceStore = new SupabasePieceStore(supabase);
  const contextStore = new SupabaseContextStore(supabase);
  const mediaStorage = new R2MediaStorage({
    accountId: r2AccountId,
    accessKeyId: r2AccessKeyId,
    secretAccessKey: r2SecretAccessKey,
    bucketName: r2BucketName,
  });
  const authVerifier = createCloudAuthVerifier({
    apiTokens: rawTokens,
    supabase,
  });

  const rootDir = process.cwd();
  const docsDir = path.resolve(rootDir, 'docs');

  return buildServer({
    pieceStore,
    contextStore,
    mediaStorage,
    authVerifier,
    docsDir,
    cronSecret: process.env.CRON_SECRET?.trim() || undefined,
    staticDir: options?.staticDir,
    logger: options?.logger ?? false,
  });
}
