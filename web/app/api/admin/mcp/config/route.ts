import { NextRequest, NextResponse } from 'next/server';
import {
  ensureAdminMcpConfigServer,
  fetchAdminMcpConfigServer,
  generateAdminMcpToken,
  requireAdmin,
  saveAdminMcpConfigServer,
} from '@/lib/mcp/auth';
import { MCP_TOOLS_CATALOG } from '@/lib/mcp/tools-meta';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const config = await ensureAdminMcpConfigServer(auth.session.operatorName);
    return NextResponse.json({
      config,
      tools: MCP_TOOLS_CATALOG,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load MCP config' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const existing = await fetchAdminMcpConfigServer();
    const now = Date.now();

    if (action === 'rotateToken') {
      const nextConfig = {
        enabled: true,
        token: generateAdminMcpToken(),
        createdAt: existing?.createdAt || now,
        rotatedAt: now,
        updatedBy: auth.session.operatorName,
        lastUsedAt: existing?.lastUsedAt || 0,
        totalCalls: existing?.totalCalls || 0,
      };
      const saveRes = await saveAdminMcpConfigServer(nextConfig);
      if (!saveRes.success) {
        return NextResponse.json({ error: saveRes.error || 'Save failed' }, { status: 500 });
      }
      return NextResponse.json({ success: true, config: nextConfig });
    }

    if (action === 'setEnabled') {
      const enabled = Boolean(body?.enabled);
      const current = await ensureAdminMcpConfigServer(auth.session.operatorName);
      const nextConfig = {
        ...current,
        enabled,
        updatedBy: auth.session.operatorName,
      };
      const saveRes = await saveAdminMcpConfigServer(nextConfig);
      if (!saveRes.success) {
        return NextResponse.json({ error: saveRes.error || 'Save failed' }, { status: 500 });
      }
      return NextResponse.json({ success: true, config: nextConfig });
    }

    if (action === 'revokeToken') {
      const nextConfig = {
        enabled: false,
        token: '',
        createdAt: existing?.createdAt || now,
        rotatedAt: now,
        updatedBy: auth.session.operatorName,
        lastUsedAt: existing?.lastUsedAt || 0,
        totalCalls: existing?.totalCalls || 0,
      };
      const saveRes = await saveAdminMcpConfigServer(nextConfig);
      if (!saveRes.success) {
        return NextResponse.json({ error: saveRes.error || 'Save failed' }, { status: 500 });
      }
      return NextResponse.json({ success: true, config: nextConfig });
    }

    return NextResponse.json({ error: 'Unknown MCP config action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update MCP config' },
      { status: 500 }
    );
  }
}
