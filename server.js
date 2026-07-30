import express from "express";
import { execFile, execSync } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import os from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { z } from "zod";

const execFileAsync = promisify(execFile);
const app = express();

const PORT = Number(process.env.PORT || 10000);
const TS_SOCKET = process.env.TS_SOCKET || "/tmp/tailscaled.sock";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function adb(args, serial = null) {
  const finalArgs = serial ? ["-s", serial, ...args] : args;
  const { stdout, stderr } = await execFileAsync("adb", finalArgs, { timeout: 30000 });
  return { stdout: stdout?.trim() || "", stderr: stderr?.trim() || "" };
}

const mcp = new McpServer({
  name: "Android Phone Control",
  version: "1.0.0",
  description: "MCP server to control Android devices over ADB via Tailscale"
});

mcp.tool(
  "adb_connect",
  "Connect to an Android device over ADB",
  {
    host: z.string().describe("Tailscale IP of the device"),
    port: z.number().default(5555).describe("ADB port (usually 5555)")
  },
  async ({ host, port }) => {
    const serial = `${host}:${port}`;
    const result = await adb(["connect", serial]);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_disconnect",
  "Disconnect an Android device",
  {
    serial: z.string().optional().describe("Device serial (host:port). If omitted, disconnects all.")
  },
  async ({ serial }) => {
    const args = serial ? ["disconnect", serial] : ["disconnect"];
    const result = await adb(args);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_devices",
  "List connected ADB devices",
  {},
  async () => {
    const result = await adb(["devices", "-l"]);
    return {
      content: [{ type: "text", text: result.stdout || "No devices connected" }]
    };
  }
);

mcp.tool(
  "adb_tap",
  "Tap at specific coordinates on the device screen",
  {
    serial: z.string().describe("Device serial (host:port)"),
    x: z.number().describe("X coordinate"),
    y: z.number().describe("Y coordinate")
  },
  async ({ serial, x, y }) => {
    const result = await adb(["shell", "input", "tap", String(x), String(y)], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_swipe",
  "Swipe from one coordinate to another",
  {
    serial: z.string().describe("Device serial (host:port)"),
    x1: z.number().describe("Start X"),
    y1: z.number().describe("Start Y"),
    x2: z.number().describe("End X"),
    y2: z.number().describe("End Y"),
    duration: z.number().optional().default(300).describe("Duration in ms")
  },
  async ({ serial, x1, y1, x2, y2, duration }) => {
    const result = await adb(["shell", "input", "swipe", String(x1), String(y1), String(x2), String(y2), String(duration)], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_text",
  "Type text on the device",
  {
    serial: z.string().describe("Device serial (host:port)"),
    text: z.string().describe("Text to type")
  },
  async ({ serial, text }) => {
    const result = await adb(["shell", "input", "text", text.replace(/ /g, "%s")], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_keyevent",
  "Send a key event to the device",
  {
    serial: z.string().describe("Device serial (host:port)"),
    keycode: z.number().describe("Android keycode (e.g. 3=HOME, 4=BACK, 26=POWER, 24=VOLUME_UP, 25=VOLUME_DOWN)")
  },
  async ({ serial, keycode }) => {
    const result = await adb(["shell", "input", "keyevent", String(keycode)], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_open_app",
  "Open an app by package name",
  {
    serial: z.string().describe("Device serial (host:port)"),
    packageName: z.string().describe("Android package name (e.g. com.android.chrome)")
  },
  async ({ serial, packageName }) => {
    const result = await adb(["shell", "monkey", "-p", packageName, "-c", "android.intent.category.LAUNCHER", "1"], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_shell",
  "Run an arbitrary shell command on the device",
  {
    serial: z.string().describe("Device serial (host:port)"),
    command: z.array(z.string()).describe("Shell command as array of arguments (e.g. [\"getprop\", \"ro.product.model\"])")
  },
  async ({ serial, command }) => {
    const result = await adb(["shell", ...command.map(String)], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_screenshot",
  "Take a screenshot and return it as base64 PNG",
  {
    serial: z.string().describe("Device serial (host:port)")
  },
  async ({ serial }) => {
    const result = await adb(["exec-out", "screencap", "-p"], serial);
    const base64 = Buffer.from(result.stdout).toString("base64");
    return {
      content: [
        { type: "text", text: `Screenshot taken (${base64.length} bytes base64)` },
        { type: "image", data: base64, mimeType: "image/png" }
      ]
    };
  }
);

mcp.tool(
  "adb_airplane",
  "Toggle airplane mode on/off",
  {
    serial: z.string().describe("Device serial (host:port)"),
    enable: z.boolean().describe("true to enable, false to disable")
  },
  async ({ serial, enable }) => {
    const val = enable ? "1" : "0";
    const result = await adb(["shell", "settings", "put", "global", "airplane_mode_on", val], serial);
    await adb(["shell", "am", "broadcast", "-a", "android.intent.action.AIRPLANE_MODE"], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, airplane_mode: enable, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_wifi",
  "Toggle WiFi on/off",
  {
    serial: z.string().describe("Device serial (host:port)"),
    enable: z.boolean().describe("true to enable, false to disable")
  },
  async ({ serial, enable }) => {
    const cmd = enable ? "svc wifi enable" : "svc wifi disable";
    const result = await adb(["shell", cmd], serial);
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, serial, wifi_enabled: enable, ...result }) }]
    };
  }
);

mcp.tool(
  "adb_list_apps",
  "List installed packages matching a filter",
  {
    serial: z.string().describe("Device serial (host:port)"),
    filter: z.string().optional().default("").describe("Optional filter string (e.g. 'chrome')")
  },
  async ({ serial, filter }) => {
    const args = ["shell", "pm", "list", "packages", "--user", "0"];
    if (filter) args.push("|", "grep", "-i", filter);
    const result = await adb(args, serial);
    return {
      content: [{ type: "text", text: result.stdout || "No packages found" }]
    };
  }
);

const transports = new Map();

app.get("/mcp", (req, res) => {
  const transport = new SSEServerTransport("/mcp", res);
  const id = crypto.randomUUID();
  transports.set(id, transport);
  res.on("close", () => transports.delete(id));
  mcp.connect(transport);
});

app.post("/mcp", (req, res) => {
  const transport = transports.get(req.query.sessionId);
  if (!transport) {
    res.status(404).json({ error: "No active SSE session" });
    return;
  }
  transport.handlePostMessage(req, res);
});

app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "ui.html"));
});

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, service: "adbpri-render-ui" });
});

app.get("/tailscale/status", async (_req, res) => {
  try {
    const out = await execFileAsync("tailscale", ["--socket", TS_SOCKET, "status", "--json"], { timeout: 15000 });
    res.type("application/json").send(out.stdout || "{}");
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.get("/debug/tcp", (req, res) => {
  const host = String(req.query.host || "");
  const port = Number(req.query.port || 0);
  if (!host || !port) return res.status(400).json({ ok: false, error: "host and port required" });

  const socket = new net.Socket();
  let finished = false;
  socket.setTimeout(5000);

  socket.connect(port, host, () => {
    if (finished) return;
    finished = true;
    socket.destroy();
    res.json({ ok: true, host, port, reachable: true });
  });

  socket.on("timeout", () => {
    if (finished) return;
    finished = true;
    socket.destroy();
    res.status(504).json({ ok: false, host, port, error: "timeout" });
  });

  socket.on("error", (err) => {
    if (finished) return;
    finished = true;
    socket.destroy();
    res.status(500).json({ ok: false, host, port, error: err.message });
  });
});

app.get("/debug/env", (_req, res) => {
  res.json({ ok: true, port: PORT, tsSocket: TS_SOCKET, tsHostname: process.env.TS_HOSTNAME || null, hasTsAuthKey: Boolean(process.env.TS_AUTHKEY) });
});

app.post("/adb/pair", async (req, res) => {
  const { host, port, code } = req.body || {};
  if (!host || !port || !code) return res.status(400).json({ ok: false, error: "host, port, code required" });
  try {
    const result = await adb(["pair", `${host}:${port}`, String(code)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/connect", async (req, res) => {
  const { host, port } = req.body || {};
  if (!host || !port) return res.status(400).json({ ok: false, error: "host, port required" });
  const serial = `${host}:${port}`;
  try {
    const result = await adb(["connect", serial]);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.get("/adb/devices", async (_req, res) => {
  try {
    const result = await adb(["devices", "-l"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/disconnect", async (req, res) => {
  const { serial } = req.body || {};
  try {
    const result = await adb(serial ? ["disconnect", serial] : ["disconnect"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/tap", async (req, res) => {
  const { serial, x, y } = req.body || {};
  if (!serial || !Number.isFinite(x) || !Number.isFinite(y)) return res.status(400).json({ ok: false, error: "serial, x, y required" });
  try {
    const result = await adb(["shell", "input", "tap", String(x), String(y)], serial);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/text", async (req, res) => {
  const { serial, text } = req.body || {};
  if (!serial || typeof text !== "string") return res.status(400).json({ ok: false, error: "serial, text required" });
  try {
    const result = await adb(["shell", "input", "text", text.replace(/ /g, "%s")], serial);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/keyevent", async (req, res) => {
  const { serial, keycode } = req.body || {};
  if (!serial || !Number.isFinite(keycode)) return res.status(400).json({ ok: false, error: "serial, keycode required" });
  try {
    const result = await adb(["shell", "input", "keyevent", String(keycode)], serial);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/open-app", async (req, res) => {
  const { serial, packageName } = req.body || {};
  if (!serial || !packageName) return res.status(400).json({ ok: false, error: "serial, packageName required" });
  try {
    const result = await adb(["shell", "monkey", "-p", String(packageName), "-c", "android.intent.category.LAUNCHER", "1"], serial);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.post("/adb/shell", async (req, res) => {
  const { serial, command } = req.body || {};
  if (!serial || !Array.isArray(command) || command.length === 0) return res.status(400).json({ ok: false, error: "serial and command array required" });
  try {
    const result = await adb(["shell", ...command.map(String)], serial);
    res.json({ ok: true, serial, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, stdout: e.stdout || "", stderr: e.stderr || "" });
  }
});

app.get("/debug/sysinfo", (_req, res) => {
  try {
    const cpuModel = execSync("cat /proc/cpuinfo | grep 'model name' | head -1", { timeout: 5000 }).toString().trim();
    const cpuCores = os.cpus().length;
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const uptime = os.uptime();
    const loadavg = os.loadavg();
    res.json({
      ok: true,
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      release: os.release(),
      cpu: { model: cpuModel.replace("model name\t: ", ""), cores: cpuCores },
      memory: { total: totalMem, free: freeMem, totalGB: (totalMem / 1073741824).toFixed(2), freeGB: (freeMem / 1073741824).toFixed(2) },
      uptime: { seconds: uptime, hours: (uptime / 3600).toFixed(1) },
      loadavg: { "1m": loadavg[0], "5m": loadavg[1], "15m": loadavg[2] }
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Listening on ${PORT}`);
});
