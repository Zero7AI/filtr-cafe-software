'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Button,
  Card,
  Chip,
  Label,
  Skeleton,
  Switch,
  Tabs,
} from '@heroui/react';
import {
  Bot,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Play,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useAdminContext } from '@/components/admin/AdminShell';
import { useToast } from '@/components/admin/ToastContext';
import { formatIstDateTime } from '@/lib/domain/ist';
import type { McpToolCatalogItem } from '@/lib/mcp/tools-meta';

interface McpConfigResponse {
  enabled: boolean;
  token: string;
  createdAt: number;
  rotatedAt: number;
  updatedBy: string;
  lastUsedAt: number;
  totalCalls: number;
}

type ClientSnippetTab = 'ANTIGRAVITY' | 'CHATGPT' | 'CURSOR_VSCODE' | 'CLAUDE_REMOTE' | 'CURL';

export default function AdminMcpPortalPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [revealToken, setRevealToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<ClientSnippetTab>('ANTIGRAVITY');

  const [config, setConfig] = useState<McpConfigResponse>({
    enabled: true,
    token: '',
    createdAt: 0,
    rotatedAt: 0,
    updatedBy: 'Admin',
    lastUsedAt: 0,
    totalCalls: 0,
  });
  const [tools, setTools] = useState<McpToolCatalogItem[]>([]);
  const originUrl = useSyncExternalStore(
    () => () => {},
    () => (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://filtrcoffee.vercel.app'),
    () => 'https://filtrcoffee.vercel.app'
  );
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    serverName?: string;
    toolCount?: number;
    message: string;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/mcp/config', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        if (d.config) setConfig(d.config);
        if (Array.isArray(d.tools)) setTools(d.tools);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig, refreshTick]);

  const mcpEndpoint = `${originUrl}/api/admin/mcp`;

  const copyText = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      pushToast(`Copied ${label}`, 'success');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      pushToast('Clipboard blocked — copy manually from box', 'error');
    }
  };

  const runAction = async (
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        pushToast(d.error || 'Failed to update MCP settings', 'error');
        return;
      }
      if (d.config) setConfig(d.config);
      setTestResult(null);
      pushToast(successMsg, 'success');
    } finally {
      setSaving(false);
    }
  };

  const runLiveTest = async () => {
    if (!config.token || !config.enabled) {
      pushToast('Enable MCP & generate a token before testing', 'error');
      return;
    }
    setTesting(true);
    const started = performance.now();
    try {
      const initRes = await fetch('/api/admin/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${config.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'filtr-admin-portal-test', version: '1.0.0' },
          },
        }),
      });
      const initJson = await initRes.json();
      if (!initRes.ok || initJson.error) {
        setTestResult({
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          message: initJson?.error?.message || initJson?.error || `HTTP ${initRes.status}`,
        });
        return;
      }

      const listRes = await fetch('/api/admin/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${config.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/list',
          params: {},
        }),
      });
      const listJson = await listRes.json();
      const latencyMs = Math.round(performance.now() - started);
      if (!listRes.ok || listJson.error) {
        setTestResult({
          ok: false,
          latencyMs,
          message: listJson?.error?.message || `HTTP ${listRes.status}`,
        });
        return;
      }

      const listedTools = Array.isArray(listJson?.result?.tools)
        ? listJson.result.tools
        : [];
      setTestResult({
        ok: true,
        latencyMs,
        serverName: initJson?.result?.serverInfo?.name || 'filtr-coffee-admin-mcp',
        toolCount: listedTools.length,
        message: `Connected & verified ${listedTools.length} live Admin MCP tools (${latencyMs}ms).`,
      });
      loadConfig();
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        message: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setTesting(false);
    }
  };

  const maskedToken = config.token
    ? `${config.token.slice(0, 14)}${'•'.repeat(18)}${config.token.slice(-6)}`
    : 'No active token — click Generate Token';

  const snippets = useMemo(() => {
    const tokenVal = config.token || '<GENERATE_TOKEN_ABOVE>';
    return {
      ANTIGRAVITY: JSON.stringify(
        {
          mcpServers: {
            'filtr-coffee-admin': {
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${tokenVal}`,
              },
            },
          },
        },
        null,
        2
      ),
      CHATGPT: `${mcpEndpoint}?token=${encodeURIComponent(tokenVal)}`,
      CURSOR_VSCODE: JSON.stringify(
        {
          mcpServers: {
            'filtr-coffee-admin': {
              type: 'http',
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${tokenVal}`,
              },
            },
          },
        },
        null,
        2
      ),
      CLAUDE_REMOTE: JSON.stringify(
        {
          mcpServers: {
            'filtr-coffee-admin': {
              command: 'npx',
              args: [
                '-y',
                'mcp-remote',
                mcpEndpoint,
                '--header',
                `Authorization:Bearer ${tokenVal}`,
              ],
            },
          },
        },
        null,
        2
      ),
      CURL: `curl -X POST "${mcpEndpoint}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -H "Authorization: Bearer ${tokenVal}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`,
    };
  }, [mcpEndpoint, config.token]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Admin Security & Status Header */}
      <Card className="border border-border/80">
        <Card.Content className="p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
                <Bot className="h-4 w-4" />
              </div>
              <h2 className="text-base font-bold">
                FILTR Admin MCP Server (AI Agent Access)
              </h2>
              <Chip
                size="sm"
                variant="soft"
                color={config.enabled && config.token ? 'success' : 'danger'}
              >
                {config.enabled && config.token ? 'ACTIVE' : 'PAUSED'}
              </Chip>
              <Chip size="sm" variant="soft" color="accent">
                Admin Read-Only
              </Chip>
            </div>
            <p className="text-xs text-muted max-w-2xl">
              Connect Antigravity, Cursor, Claude Desktop, ChatGPT, or custom AI agents directly to
              live FILTR Coffee sales, P&amp;L, kitchen stock, purchases, team payroll &amp; CRM.
              Only visible in the Admin Web Portal — never accessible to Staff.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-muted">
              <span>
                Total MCP Calls:{' '}
                <strong className="text-foreground">{config.totalCalls || 0}</strong>
              </span>
              <span>
                Last Connected:{' '}
                <strong className="text-foreground">
                  {config.lastUsedAt ? formatIstDateTime(config.lastUsedAt) : 'Never yet'}
                </strong>
              </span>
              {config.rotatedAt ? (
                <span>
                  Token Updated:{' '}
                  <strong className="text-foreground">
                    {formatIstDateTime(config.rotatedAt)}
                  </strong>{' '}
                  by {config.updatedBy}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Switch
              isSelected={config.enabled}
              isDisabled={saving || !config.token}
              onChange={(enabled) =>
                runAction(
                  { action: 'setEnabled', enabled },
                  enabled ? 'Enabled Admin MCP server' : 'Paused Admin MCP server'
                )
              }
              size="sm"
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label className="text-xs font-semibold">
                  {config.enabled ? 'Endpoint Enabled' : 'Endpoint Paused'}
                </Label>
              </Switch.Content>
            </Switch>
            <Button
              size="sm"
              variant="primary"
              isDisabled={testing || !config.enabled || !config.token}
              onPress={runLiveTest}
            >
              <Play className="h-3.5 w-3.5" />
              <span>{testing ? 'Testing...' : 'Test MCP Now'}</span>
            </Button>
          </div>
        </Card.Content>
      </Card>

      {testResult && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            testResult.ok
              ? 'border-success/40 bg-success/10 text-success'
              : 'border-danger/40 bg-danger/10 text-danger'
          }`}
        >
          <span className="font-semibold">
            {testResult.ok ? '✓ ' : '✕ '}
            {testResult.message}
          </span>
          {testResult.serverName && (
            <span className="font-mono text-[11px] opacity-85">
              {testResult.serverName} • {testResult.toolCount} tools
            </span>
          )}
        </div>
      )}

      {/* Copy-Paste Credentials + Client Snippets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Endpoint URL & Bearer Token */}
        <Card className="border border-border/80 lg:col-span-5 h-fit">
          <Card.Header className="px-5 pt-5 pb-2">
            <Card.Title className="text-sm font-bold flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-accent" />
              1. Endpoint &amp; Admin Bearer Token
            </Card.Title>
            <Card.Description className="text-xs">
              Keep this token private — anyone with it can read Admin analytics. Rotate anytime to
              revoke older agents.
            </Card.Description>
          </Card.Header>
          <Card.Content className="px-5 pb-5 space-y-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                MCP Server URL (Streamable HTTP)
              </p>
              <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-secondary px-3 py-2.5">
                <code className="text-xs font-mono text-foreground break-all flex-1">
                  {mcpEndpoint}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => copyText('url', mcpEndpoint, 'MCP Endpoint URL')}
                >
                  {copiedId === 'url' ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === 'url' ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Admin Bearer Token (`Authorization: Bearer ...`)
              </p>
              <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-secondary px-3 py-2.5">
                <code className="text-xs font-mono text-accent break-all flex-1">
                  {revealToken ? config.token || maskedToken : maskedToken}
                </code>
                <Button
                  size="sm"
                  isIconOnly
                  variant="ghost"
                  isDisabled={!config.token}
                  onPress={() => setRevealToken((r) => !r)}
                  aria-label={revealToken ? 'Hide MCP token' : 'Reveal MCP token'}
                >
                  {revealToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={!config.token}
                  onPress={() => copyText('token', config.token, 'Bearer Token')}
                >
                  {copiedId === 'token' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === 'token' ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                isDisabled={saving}
                onPress={() =>
                  runAction(
                    { action: 'rotateToken' },
                    'Generated new MCP token (previous token invalidated)'
                  )
                }
                className="flex-1"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${saving ? 'animate-spin' : ''}`} />
                <span>{config.token ? 'Rotate / New Token' : 'Generate Token'}</span>
              </Button>
              {config.token && (
                <Button
                  size="sm"
                  variant="danger-soft"
                  isDisabled={saving}
                  onPress={() =>
                    runAction(
                      { action: 'revokeToken' },
                      'Revoked MCP token & paused endpoint'
                    )
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Revoke</span>
                </Button>
              )}
            </div>

            <div className="rounded-xl border border-border/70 bg-surface-secondary/50 p-3 text-[11px] text-muted space-y-1">
              <p className="font-semibold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-success" />
                Admin Security Guarantees
              </p>
              <p>• Rejects unauthenticated callers &amp; Staff PIN cookies (`401`).</p>
              <p>• Never exposes passcodes (`access_policy_config`) or API keys.</p>
              <p>• Read-only toolset: agents can query analytics, never edit ledger.</p>
            </div>
          </Card.Content>
        </Card>

        {/* Right: Ready-to-Paste Config for Any Agent */}
        <Card className="border border-border/80 lg:col-span-7">
          <Card.Header className="px-5 pt-5 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <Card.Title className="text-sm font-bold flex items-center gap-2">
                <Terminal className="h-4 w-4 text-accent" />
                2. Copy-Paste Agent Configuration
              </Card.Title>
              <Card.Description className="text-xs">
                Pick your AI client below, copy the config, and paste it directly to grant Admin
                data access.
              </Card.Description>
            </div>
            <Button
              size="sm"
              variant="primary"
              onPress={() =>
                copyText('snippet', snippets[snippetTab], `${snippetTab} MCP Config`)
              }
            >
              {copiedId === 'snippet' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedId === 'snippet' ? 'Copied Config' : 'Copy Config'}</span>
            </Button>
          </Card.Header>
          <Card.Content className="px-5 pb-5 space-y-3">
            <Tabs
              selectedKey={snippetTab}
              onSelectionChange={(k) => setSnippetTab(String(k) as ClientSnippetTab)}
              variant="secondary"
              className="w-auto"
            >
              <Tabs.ListContainer>
                <Tabs.List aria-label="Agent MCP client format">
                  <Tabs.Tab id="ANTIGRAVITY" className="text-xs px-3">
                    Antigravity
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="CHATGPT" className="text-xs px-3">
                    ChatGPT
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="CURSOR_VSCODE" className="text-xs px-3">
                    Cursor / VS Code
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="CLAUDE_REMOTE" className="text-xs px-3">
                    Claude Desktop
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="CURL" className="text-xs px-3">
                    cURL Test
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>

            <pre className="rounded-2xl border border-border bg-black/90 text-emerald-300 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
              {snippets[snippetTab]}
            </pre>

            <p className="text-[11px] text-muted">
              {snippetTab === 'ANTIGRAVITY'
                ? 'Paste into C:\\Users\\<you>\\.gemini\\config\\mcp_config.json (older Antigravity IDE uses "serverUrl" instead of "url").'
                : snippetTab === 'CHATGPT'
                  ? 'In ChatGPT → Settings → Apps & Connectors (Developer Mode) → Create: paste this tokenized URL into MCP Server URL and select Authentication: No authentication.'
                  : snippetTab === 'CURSOR_VSCODE'
                    ? 'Paste into Cursor (`.cursor/mcp.json`) or VS Code (`mcp.json`).'
                    : snippetTab === 'CLAUDE_REMOTE'
                      ? 'Paste into Claude Desktop `claude_desktop_config.json` (uses `mcp-remote` bridge with Bearer header).'
                      : 'Run in any terminal to verify `tools/list` responds with all 10 FILTR tools.'}
            </p>
          </Card.Content>
        </Card>
      </div>

      {/* Tools Reference */}
      <Card className="border border-border/80">
        <Card.Header className="px-5 pt-5 pb-2">
          <Card.Title className="text-sm font-bold">
            Exposed Admin Data Tools ({tools.length})
          </Card.Title>
          <Card.Description className="text-xs">
            Connected agents also receive MCP resources `filtr://store/live-snapshot` and
            `filtr://store/data-catalog`.
          </Card.Description>
        </Card.Header>
        <Card.Content className="px-5 pb-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tools.map((tool) => (
              <div
                key={tool.name}
                className="rounded-xl border border-border/80 bg-surface-secondary/40 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-mono font-bold text-accent">{tool.name}</code>
                  <Chip size="sm" variant="soft" color="default">
                    {tool.category}
                  </Chip>
                </div>
                <p className="text-xs font-semibold text-foreground">{tool.title}</p>
                <p className="text-[11px] text-muted leading-relaxed">{tool.description}</p>
                <p className="text-[10px] font-mono text-muted/80 pt-0.5">
                  Sources: {tool.dataPoints}
                </p>
              </div>
            ))}
          </div>
        </Card.Content>
      </Card>
    </div>
  );
}
