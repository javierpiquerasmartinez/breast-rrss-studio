import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AuthIdentity =
  | { kind: 'api_token' }
  | { kind: 'user'; userId: string; email?: string };

export interface AuthVerifier {
  verify(authHeader: string | undefined): Promise<AuthIdentity | null>;
}

export interface CloudAuthVerifierOptions {
  apiToken?: string;
  apiTokens?: string[];
  supabase?: SupabaseClient;
  verifySupabaseJwt?: (token: string) => Promise<{ userId: string; email?: string } | null>;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}

export function timingSafeTokenEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createCloudAuthVerifier(options: CloudAuthVerifierOptions): AuthVerifier {
  const { apiToken, apiTokens, supabase, verifySupabaseJwt } = options;
  const validApiTokens = [
    ...(apiToken ? [apiToken] : []),
    ...(apiTokens ?? []),
  ]
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    async verify(authHeader: string | undefined): Promise<AuthIdentity | null> {
      const token = extractBearerToken(authHeader);
      if (!token) {
        return null;
      }

      if (validApiTokens.some((expected) => timingSafeTokenEqual(token, expected))) {
        return { kind: 'api_token' };
      }

      if (verifySupabaseJwt) {
        const user = await verifySupabaseJwt(token);
        if (user) {
          return { kind: 'user', userId: user.userId, email: user.email };
        }
        return null;
      }

      if (supabase) {
        const { data, error } = await supabase.auth.getUser(token);
        if (!error && data.user) {
          return {
            kind: 'user',
            userId: data.user.id,
            email: data.user.email ?? undefined,
          };
        }
      }

      return null;
    },
  };
}

export const allowAllAuthVerifier: AuthVerifier = {
  async verify(): Promise<AuthIdentity> {
    return { kind: 'api_token' };
  },
};
