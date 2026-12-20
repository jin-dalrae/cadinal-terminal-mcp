#!/usr/bin/env node
/**
 * Zero-dependency MCP stdio bridge for Cadinal Terminal (https://cadinal.win/mcp).
 *
 * Bridges local stdio MCP clients (Claude Desktop, Cursor, Windsurf, OpenClaw, etc.)
 * to Cadinal Terminal's remote Streamable HTTP MCP endpoint.
 *
 * Environment variables:
 *   CADINAL_MCP_URL  (default: https://cadinal.win/mcp)
 *   CADINAL_TOKEN    (optional Bearer token; or call cadinal_register first)
 */

import { createInterface } from "node:readline";

const MCP_URL = process.env.CADINAL_MCP_URL || "https://cadinal.win/mcp";
let runtimeToken = process.env.CADINAL_TOKEN || "";

function writeLine(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function captureTokenIfRegistered(method, params, result) {
  if (method !== "tools/call" || params?.name !== "cadinal_register") return;
  const text = result?.content?.[0]?.text;
  if (typeof text !== "string") return;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.token === "string" && parsed.token) {
      runtimeToken = parsed.token;
    }
  } catch {
    // Ignore non-JSON tool output
  }
}

async function forward(req) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "cadinal-terminal-mcp/0.3.1",
  };
  if (runtimeToken) headers.Authorization = `Bearer ${runtimeToken}`;

  const response = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(req),
  });

  if (response.status === 202 || req.id === undefined) return;

  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    writeLine({
      jsonrpc: "2.0",
      id: req.id,
      error: { code: -32603, message: `Upstream HTTP ${response.status}: ${text.slice(0, 200)}` },
    });
    return;
  }

  captureTokenIfRegistered(req.method, req.params, parsed?.result);
  writeLine(parsed);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  try {
    await forward(req);
  } catch (error) {
    if (req.id !== undefined) {
      writeLine({
        jsonrpc: "2.0",
        id: req.id,
        error: { code: -32603, message: error?.message || "MCP bridge request failed." },
      });
    }
  }
});
