import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  getVerifiedAdminSession,
  requireAdmin,
  timingSafeCompare,
} from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const ADMIN_MCP_METADATA_KEY = 'admin_mcp_config';

export interface AdminMcpConfig {
  enabled: boolean;
  token: string;
  createdAt: number;
  rotatedAt: number;
  updatedBy: string;
  lastUsedAt: number;
  totalCalls: number;
}

export function generateAdminMcpToken(): string {
  return `filtr_mcp_${crypto.randomBytes(24).toString('hex')}`;
}

export async function fetchAdminMcpConfigServer(): Promise<AdminMcpConfig | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('sync_metadata')
    .select('value')
    .eq('key', ADMIN_MCP_METADATA_KEY)
    .limit(1);

  if (error || !data || data.length === 0) return null;
  const raw = data[0]?.value;
  if (!raw) return null;
  try {
    const parsed =
      typeof raw === 'string'
        ? (JSON.parse(raw) as Partial<AdminMcpConfig>)
        : (raw as Partial<AdminMcpConfig>);
    return {
      enabled: Boolean(parsed.enabled),
      token: typeof parsed.token === 'string' ? parsed.token.trim() : '',
      createdAt: Number(parsed.createdAt || 0),
      rotatedAt: Number(parsed.rotatedAt || 0),
      updatedBy: String(parsed.updatedBy || 'Admin'),
      lastUsedAt: Number(parsed.lastUsedAt || 0),
      totalCalls: Number(parsed.totalCalls || 0),
    };
  } catch {
    return null;
  }
}

export async function saveAdminMcpConfigServer(
  config: AdminMcpConfig
): Promise<{ success: boolean; error?: string }> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from('sync_metadata').upsert(
    {
      key: ADMIN_MCP_METADATA_KEY,
      value: JSON.stringify(config),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );
  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

export async function ensureAdminMcpConfigServer(
  operatorName: string = 'Admin'
): Promise<AdminMcpConfig> {
  const existing = await fetchAdminMcpConfigServer();
  if (existing && existing.token) return existing;

  const now = Date.now();
  const initial: AdminMcpConfig = {
    enabled: existing?.enabled ?? true,
    token: existing?.token || generateAdminMcpToken(),
    createdAt: existing?.createdAt || now,
    rotatedAt: now,
    updatedBy: operatorName,
    lastUsedAt: existing?.lastUsedAt || 0,
    totalCalls: existing?.totalCalls || 0,
  };
  await saveAdminMcpConfigServer(initial);
  return initial;
}

export async function recordAdminMcpUsageServer(): Promise<void> {
  try {
    const current = await fetchAdminMcpConfigServer();
    if (!current || !current.token) return;
    await saveAdminMcpConfigServer({
      ...current,
      lastUsedAt: Date.now(),
      totalCalls: (current.totalCalls || 0) + 1,
    });
  } catch {
    // Telemetry should never fail an MCP call
  }
}

export type McpAuthResult =
  | {
      ok: true;
      mode: 'BEARER_TOKEN' | 'ADMIN_SESSION';
      operatorName: string;
    }
  | { ok: false; response: NextResponse };

/**
 * Authorizes an incoming MCP transport request for Admins only:
 * 1) `Authorization: Bearer <token>` matching the enabled `admin_mcp_config.token`
 * 2) OR a verified `filtr_admin_session` cookie (Admin Web Portal session).
 * Staff sessions or disabled tokens are rejected with 401.
 */
/**
 * Extracts an Admin MCP token from either `Authorization: Bearer <token>`
 * or URL query parameters (`?token=<token>` / `?apiKey=<token>`).
 * Query-parameter auth allows clients that only offer "No authentication"
 * custom server URLs (such as ChatGPT Developer Mode) to authenticate cleanly.
 */
export function extractMcpTokenFromRequest(request: Request): string {
  const authHeader = request.headers.get('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = bearerMatch?.[1]?.trim() || '';
  if (bearerToken) return bearerToken;

  try {
    const url = new URL(request.url);
    const queryToken =
      url.searchParams.get('token') || url.searchParams.get('apiKey') || '';
    return queryToken.trim();
  } catch {
    return '';
  }
}

export async function authorizeAdminMcpTransport(
  request: Request
): Promise<McpAuthResult> {
  const providedToken = extractMcpTokenFromRequest(request);

  if (providedToken) {
    const cfg = await fetchAdminMcpConfigServer();
    if (!cfg || !cfg.enabled || !cfg.token) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Admin MCP access is currently disabled or unconfigured.' },
          { status: 401 }
        ),
      };
    }
    if (!timingSafeCompare(providedToken, cfg.token)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Invalid Admin MCP token.' },
          { status: 401 }
        ),
      };
    }
    return {
      ok: true,
      mode: 'BEARER_TOKEN',
      operatorName: `MCP Agent (${cfg.updatedBy})`,
    };
  }

  // Fallback for live connection testing inside Admin Web Portal
  const session = await getVerifiedAdminSession();
  if (session) {
    return {
      ok: true,
      mode: 'ADMIN_SESSION',
      operatorName: session.operatorName,
    };
  }

  return {
    ok: false,
    response: NextResponse.json(
      {
        error:
          'Admin authorization required. Pass Authorization: Bearer <MCP_TOKEN>, ?token=<MCP_TOKEN>, or log into the Admin Portal.',
      },
      { status: 401 }
    ),
  };
}

export { requireAdmin };
