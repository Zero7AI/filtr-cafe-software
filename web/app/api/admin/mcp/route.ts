import { NextResponse } from 'next/server';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
  authorizeAdminMcpTransport,
  recordAdminMcpUsageServer,
} from '@/lib/mcp/auth';
import { createFiltrAdminMcpServer } from '@/lib/mcp/filtr-mcp-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Ensures Streamable HTTP POST clients that omit `text/event-stream` in `Accept`
 * still negotiate cleanly with `enableJsonResponse: true`.
 */
async function normalizeMcpPostRequest(request: Request): Promise<Request> {
  const accept = (request.headers.get('accept') || '').toLowerCase();
  if (accept.includes('application/json') && accept.includes('text/event-stream')) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.set('accept', 'application/json, text/event-stream');
  const body = await request.arrayBuffer();
  return new Request(request.url, {
    method: 'POST',
    headers,
    body,
  });
}

export async function POST(request: Request) {
  const auth = await authorizeAdminMcpTransport(request);
  if (!auth.ok) return auth.response;

  const server = createFiltrAdminMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const normalizedReq = await normalizeMcpPostRequest(request);
    const response = await transport.handleRequest(normalizedReq);
    // Track usage asynchronously after response builds without blocking tool latency
    void recordAdminMcpUsageServer();
    return response;
  } catch (err) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error',
        },
        id: null,
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const auth = await authorizeAdminMcpTransport(request);
  if (!auth.ok) return auth.response;

  // Stateless serverless Streamable HTTP servers reject unsolicited SSE GET with 405 per MCP spec
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed: send JSON-RPC POST requests to this stateless MCP endpoint.',
      },
      id: null,
    },
    { status: 405, headers: { Allow: 'POST, OPTIONS' } }
  );
}

export async function DELETE(request: Request) {
  const auth = await authorizeAdminMcpTransport(request);
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless MCP server does not hold persistent sessions to close.',
      },
      id: null,
    },
    { status: 405, headers: { Allow: 'POST, OPTIONS' } }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: 'POST, GET, DELETE, OPTIONS',
    },
  });
}
