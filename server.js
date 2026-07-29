import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT || 10000);
const TS_SOCKET = process.env.TS_SOCKET || "/tmp/tailscaled.sock";

async function adb(args) {
  const { stdout, stderr } = await execFileAsync("adb", args, { timeout: 30000 });
  return {
    stdout: stdout?.trim() || "",
    stderr: stderr?.trim() || ""
  };
}

async function tailscale(args) {
  const { stdout, stderr } = await execFileAsync("tailscale", ["--socket", TS_SOCKET, ...args], {
    timeout: 15000
  });
  return {
    stdout: stdout?.trim() || "",
    stderr: stderr?.trim() || ""
  };
}

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "ui.html"));
});

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, service: "phone-mcp-render" });
});

app.get("/tailscale/status", async (_req, res) => {
  try {
    const result = await tailscale(["status", "--json"]);
    res.type("application/json").send(result.stdout || "{}");
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.get("/debug/tcp", (req, res) => {
  const host = String(req.query.host || "");
  const port = Number(req.query.port || 0);

  if (!host || !port) {
    return res.status(400).json({ ok: false, error: "host and port required" });
  }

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

app.post("/adb/pair", async (req, res) => {
  const { host, port, code } = req.body || {};
  if (!host || !port || !code) {
    return res.status(400).json({ ok: false, error: "host, port, code required" });
  }

  try {
    const result = await adb(["pair", `${host}:${port}`, String(code)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/connect", async (req, res) => {
  const { host, port } = req.body || {};
  if (!host || !port) {
    return res.status(400).json({ ok: false, error: "host, port required" });
  }

  try {
    const result = await adb(["connect", `${host}:${port}`]);
    res.json({ ok: true, serial: `${host}:${port}`, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.get("/adb/devices", async (_req, res) => {
  try {
    const result = await adb(["devices", "-l"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/disconnect", async (req, res) => {
  const { serial } = req.body || {};
  try {
    const result = await adb(serial ? ["disconnect", serial] : ["disconnect"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/tap", async (req, res) => {
  const { x, y } = req.body || {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return res.status(400).json({ ok: false, error: "x,y numbers required" });
  }

  try {
    const result = await adb(["shell", "input", "tap", String(x), String(y)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/text", async (req, res) => {
  const { text } = req.body || {};
  if (typeof text !== "string") {
    return res.status(400).json({ ok: false, error: "text required" });
  }

  try {
    const result = await adb(["shell", "input", "text", text.replace(/ /g, "%s")]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/keyevent", async (req, res) => {
  const { keycode } = req.body || {};
  if (!Number.isFinite(keycode)) {
    return res.status(400).json({ ok: false, error: "keycode number required" });
  }

  try {
    const result = await adb(["shell", "input", "keyevent", String(keycode)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/open-app", async (req, res) => {
  const { packageName } = req.body || {};
  if (!packageName) {
    return res.status(400).json({ ok: false, error: "packageName required" });
  }

  try {
    const result = await adb([
      "shell",
      "monkey",
      "-p",
      String(packageName),
      "-c",
      "android.intent.category.LAUNCHER",
      "1"
    ]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.post("/adb/shell", async (req, res) => {
  const { command } = req.body || {};
  if (!Array.isArray(command) || command.length === 0) {
    return res.status(400).json({ ok: false, error: "command array required" });
  }

  try {
    const result = await adb(["shell", ...command.map(String)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e.message,
      stdout: e.stdout || "",
      stderr: e.stderr || ""
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Listening on ${PORT}`);
});
