import { McpServer } from "@modelcontextprotocol/server";
import { hasMcpScope } from "./shared";
import type { McpActor } from "./shared";
import { registerReadTools } from "./read-tools";
import { registerWriteTools } from "./write-tools";

export function buildMcpServer(actor: McpActor): McpServer {
  const server = new McpServer({ name: "embassy-admin", version: "1.0.0" });

  if (hasMcpScope(actor, "admin:read")) {
    registerReadTools(server, actor);
  }
  if (hasMcpScope(actor, "admin:write")) {
    registerWriteTools(server, actor);
  }

  return server;
}
