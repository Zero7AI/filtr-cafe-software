import assert from 'node:assert/strict';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { timingSafeCompare } from '../admin-auth';
import { extractMcpTokenFromRequest } from './auth';
import { createFiltrAdminMcpServer } from './filtr-mcp-server';
import { MCP_TOOLS_CATALOG } from './tools-meta';

async function dispatchStatelessMcp(body: Record<string, unknown>) {
  const server = createFiltrAdminMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const req = new Request('http://localhost/api/admin/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
    });
    const res = await transport.handleRequest(req);
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, unknown>;
  } finally {
    await server.close();
  }
}

async function runMcpProtocolTests() {
  // 1. Initialize handshake
  const initPayload = (await dispatchStatelessMcp({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'unit-test-client', version: '1.0.0' },
    },
  })) as {
    result?: { serverInfo?: { name?: string }; capabilities?: { tools?: unknown; resources?: unknown } };
  };
  assert.equal(initPayload.result?.serverInfo?.name, 'filtr-coffee-admin-mcp');
  assert.ok(initPayload.result?.capabilities?.tools);
  assert.ok(initPayload.result?.capabilities?.resources);

  // 2. Tools list matches catalog count & read-only annotations
  const listPayload = (await dispatchStatelessMcp({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {},
  })) as {
    result?: { tools?: Array<{ name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }> };
  };
  const listedTools = listPayload.result?.tools || [];
  assert.equal(listedTools.length, MCP_TOOLS_CATALOG.length);
  for (const catalogTool of MCP_TOOLS_CATALOG) {
    const found = listedTools.find((t) => t.name === catalogTool.name);
    assert.ok(found, `Missing MCP tool ${catalogTool.name}`);
    assert.equal(found.annotations?.readOnlyHint, true);
    assert.equal(found.annotations?.destructiveHint, false);
  }

  // 3. Resources list exposes live snapshot + data catalog
  const resPayload = (await dispatchStatelessMcp({
    jsonrpc: '2.0',
    id: 3,
    method: 'resources/list',
    params: {},
  })) as {
    result?: { resources?: Array<{ uri: string }> };
  };
  const uris = (resPayload.result?.resources || []).map((r) => r.uri);
  assert.ok(uris.includes('filtr://store/live-snapshot'));
  assert.ok(uris.includes('filtr://store/data-catalog'));

  // 4. Token timing-safe check sanity & header/query extraction
  assert.equal(timingSafeCompare('filtr_mcp_abc', 'filtr_mcp_abc'), true);
  assert.equal(timingSafeCompare('filtr_mcp_abc', 'filtr_mcp_xyz'), false);

  assert.equal(
    extractMcpTokenFromRequest(
      new Request('https://filtrcoffee.vercel.app/api/admin/mcp?token=query_tok', {
        headers: { Authorization: 'Bearer header_tok' },
      })
    ),
    'header_tok'
  );
  assert.equal(
    extractMcpTokenFromRequest(
      new Request('https://filtrcoffee.vercel.app/api/admin/mcp?token=chatgpt_tok')
    ),
    'chatgpt_tok'
  );
  assert.equal(
    extractMcpTokenFromRequest(
      new Request('https://filtrcoffee.vercel.app/api/admin/mcp?apiKey=alt_tok')
    ),
    'alt_tok'
  );
  assert.equal(
    extractMcpTokenFromRequest(new Request('https://filtrcoffee.vercel.app/api/admin/mcp')),
    ''
  );

  console.log(`ALL MCP PROTOCOL TESTS PASSED (${listedTools.length} tools, ${uris.length} resources)`);
}

runMcpProtocolTests();
