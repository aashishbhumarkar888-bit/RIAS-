import { readFile } from "node:fs/promises";
import path from "node:path";

export interface McpServerConfig {
  name: string;
  url: string;
  bearerToken?: string;
  description?: string;
}

export interface McpToolInfo {
  server: string;
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export async function loadMcpServers(): Promise<McpServerConfig[]> {
  const envRaw = process.env.MCP_SERVERS_JSON?.trim();
  if (envRaw) {
    try {
      const parsed = JSON.parse(envRaw) as McpServerConfig[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Ignore malformed env JSON
    }
  }

  try {
    const fileRaw = await readFile(
      path.join(process.cwd(), "config", "mcp_servers.json"),
      "utf8"
    );
    const parsed = JSON.parse(fileRaw) as McpServerConfig[];
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Optional config
  }

  return [];
}

async function mcpJsonRpc(
  server: McpServerConfig,
  method: string,
  params: Record<string, unknown> = {}
): Promise<unknown> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (server.bearerToken) {
    headers.Authorization = `Bearer ${server.bearerToken}`;
  }

  const res = await fetch(server.url, {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method,
      params,
    }),
  });

  if (!res.ok) {
    throw new Error(`MCP server "${server.name}" returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    result?: unknown;
    error?: { message?: string };
  };
  if (json.error) {
    throw new Error(json.error.message || `MCP error on ${server.name}`);
  }
  return json.result;
}

export async function listMcpServerTools(
  serverName?: string
): Promise<{ servers: string[]; tools: McpToolInfo[] }> {
  const servers = await loadMcpServers();
  const targets = serverName
    ? servers.filter((s) => s.name.toLowerCase() === serverName.toLowerCase())
    : servers;

  const tools: McpToolInfo[] = [];
  for (const s of targets) {
    try {
      const res = (await mcpJsonRpc(s, "tools/list")) as {
        tools?: Array<{
          name: string;
          description?: string;
          inputSchema?: unknown;
        }>;
      };
      for (const t of res?.tools || []) {
        tools.push({
          server: s.name,
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        });
      }
    } catch {
      // Skip offline server cleanly
    }
  }

  return {
    servers: servers.map((s) => s.name),
    tools,
  };
}

export async function callMcpTool(params: {
  serverName: string;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<unknown> {
  const servers = await loadMcpServers();
  const server = servers.find(
    (s) => s.name.toLowerCase() === params.serverName.toLowerCase()
  );
  if (!server) {
    throw new Error(
      `MCP server "${params.serverName}" not configured. Add it to MCP_SERVERS_JSON or config/mcp_servers.json.`
    );
  }

  return mcpJsonRpc(server, "tools/call", {
    name: params.toolName,
    arguments: params.args,
  });
}
