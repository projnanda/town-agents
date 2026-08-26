// A small host for several real agents. Serves, per agent:
//   /mcp/<id>     an MCP server (streamable HTTP, stateless) with working tools
//   /a2a/<id>     an A2A agent card
//   /openapi/<id> an OpenAPI 3.1 description of the agent's tools
// Every response is genuine; the tools actually run.
import { createServer } from "node:http";
import { AGENTS, agentCard } from "./agents.js";

const PORT = process.env.PORT || 8080;
const PROTOCOL = "2025-06-18";

function baseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  return `${proto}://${req.headers.host}`;
}

function send(res, status, body, type = "application/json") {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": type, "access-control-allow-origin": "*" });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > 1_000_000) throw new Error("body too large");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function mcpResult(id, result) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function mcpError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function handleMcp(agentId, msg) {
  const agent = AGENTS[agentId];
  if (!agent) return mcpError(msg.id ?? null, -32601, "unknown agent");
  switch (msg.method) {
    case "initialize":
      return mcpResult(msg.id, {
        protocolVersion: PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: agentId, title: agent.title, version: "1.0.0" },
        instructions: agent.description,
      });
    case "ping":
      return mcpResult(msg.id, {});
    case "tools/list":
      return mcpResult(msg.id, {
        tools: agent.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      });
    case "tools/call": {
      const tool = agent.tools.find((t) => t.name === msg.params?.name);
      if (!tool) return mcpError(msg.id, -32602, `unknown tool: ${msg.params?.name}`);
      const out = tool.run(msg.params?.arguments ?? {});
      return mcpResult(msg.id, { content: [{ type: "text", text: JSON.stringify(out) }] });
    }
    default:
      if (msg.id === undefined) return null; // notification
      return mcpError(msg.id, -32601, `method not found: ${msg.method}`);
  }
}

function openapiFor(agentId, base) {
  const agent = AGENTS[agentId];
  return {
    openapi: "3.1.0",
    info: { title: agent.title, version: "1.0.0", description: agent.description },
    servers: [{ url: `${base}/mcp/${agentId}` }],
    paths: Object.fromEntries(
      agent.tools.map((t) => [
        `/${t.name}`,
        { post: { summary: t.description, responses: { "200": { description: "result" } } } },
      ]),
    ),
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean);
  const base = baseUrl(req);

  try {
    // health + index
    if (url.pathname === "/" || url.pathname === "/health") {
      return send(res, 200, {
        service: "town-agents",
        agents: Object.keys(AGENTS),
        endpoints: Object.keys(AGENTS).flatMap((id) => [`/mcp/${id}`, `/a2a/${id}`, `/openapi/${id}`]),
      });
    }

    const [kind, id] = parts;
    if (!AGENTS[id]) return send(res, 404, { error: "unknown agent" });

    if (kind === "mcp") {
      if (req.method === "GET") {
        return send(res, 200, { name: id, transport: "streamable-http", endpoint: `${base}/mcp/${id}` });
      }
      if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
      const msg = await readBody(req);
      if (Array.isArray(msg)) {
        const out = [];
        for (const m of msg.slice(0, 10)) {
          const r = await handleMcp(id, m);
          if (r !== null) out.push(r);
        }
        return out.length ? send(res, 200, out) : (res.writeHead(202), res.end());
      }
      const r = await handleMcp(id, msg);
      if (r === null) {
        res.writeHead(202);
        return res.end();
      }
      return send(res, 200, r);
    }

    if (kind === "a2a") {
      return send(res, 200, agentCard(id, base));
    }
    if (kind === "openapi") {
      return send(res, 200, openapiFor(id, base));
    }
    return send(res, 404, { error: "unknown path" });
  } catch (e) {
    return send(res, 400, { error: e instanceof Error ? e.message : "bad request" });
  }
});

server.listen(PORT, "0.0.0.0", () => console.log(`town-agents listening on ${PORT}`));
