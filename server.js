import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT || 10000);
const TS_SOCKET = process.env.TS_SOCKET || "/tmp/tailscaled.sock";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function adb(args, serial = null) {
  const finalArgs = serial ? ["-s", serial, ...args] : args;
  const { stdout, stderr } = await execFileAsync("adb", finalArgs, { timeout: 30000 });
  return { stdout: stdout?.trim() || "", stderr: stderr?.trim() || "" };
}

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

app.get("/mcp/config", (req, res) => {
  const base = `${req.protocol}://${req.get("host")}`;
  res.json({
    ok: true,
    name: "Android Phone Control",
    description: "Control Android over Tailscale ADB via Render",
    mcp_server_url: base,
    suggested_tools: [
      { name: "adb_connect", path: "/adb/connect", method: "POST", body: { host: "100.x.y.z", port: 5555 } },
      { name: "adb_devices", path: "/adb/devices", method: "GET" },
      { name: "adb_tap", path: "/adb/tap", method: "POST", body: { serial: "100.x.y.z:5555", x: 540, y: 1800 } },
      { name: "adb_text", path: "/adb/text", method: "POST", body: { serial: "100.x.y.z:5555", text: "hello" } },
      { name: "adb_keyevent", path: "/adb/keyevent", method: "POST", body: { serial: "100.x.y.z:5555", keycode: 3 } },
      { name: "adb_open_app", path: "/adb/open-app", method: "POST", body: { serial: "100.x.y.z:5555", packageName: "com.android.chrome" } }
    ]
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Listening on ${PORT}`);
});
