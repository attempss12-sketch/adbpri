import express from "express";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT || 10000);

async function adb(args) {
  const { stdout, stderr } = await execFileAsync("adb", args, { timeout: 30000 });
  return { stdout: stdout?.trim() || "", stderr: stderr?.trim() || "" };
}

app.get("/healthz", (_req, res) => res.json({ ok: true }));

app.post("/adb/pair", async (req, res) => {
  const { host, port, code } = req.body || {};
  if (!host || !port || !code) return res.status(400).json({ ok: false, error: "host, port, code required" });
  try {
    const result = await adb(["pair", `${host}:${port}`, String(code)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/connect", async (req, res) => {
  const { host, port } = req.body || {};
  if (!host || !port) return res.status(400).json({ ok: false, error: "host, port required" });
  try {
    const result = await adb(["connect", `${host}:${port}`]);
    res.json({ ok: true, serial: `${host}:${port}`, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get("/adb/devices", async (_req, res) => {
  try {
    const result = await adb(["devices", "-l"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/disconnect", async (req, res) => {
  const { serial } = req.body || {};
  try {
    const result = await adb(serial ? ["disconnect", serial] : ["disconnect"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/tap", async (req, res) => {
  const { x, y } = req.body || {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) return res.status(400).json({ ok: false, error: "x,y numbers required" });
  try {
    const result = await adb(["shell", "input", "tap", String(x), String(y)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/text", async (req, res) => {
  const { text } = req.body || {};
  if (typeof text !== "string") return res.status(400).json({ ok: false, error: "text required" });
  try {
    const result = await adb(["shell", "input", "text", text.replace(/ /g, "%s")]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/keyevent", async (req, res) => {
  const { keycode } = req.body || {};
  if (!Number.isFinite(keycode)) return res.status(400).json({ ok: false, error: "keycode number required" });
  try {
    const result = await adb(["shell", "input", "keyevent", String(keycode)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/open-app", async (req, res) => {
  const { packageName } = req.body || {};
  if (!packageName) return res.status(400).json({ ok: false, error: "packageName required" });
  try {
    const result = await adb(["shell", "monkey", "-p", String(packageName), "-c", "android.intent.category.LAUNCHER", "1"]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/adb/shell", async (req, res) => {
  const { command } = req.body || {};
  if (!Array.isArray(command) || command.length === 0) return res.status(400).json({ ok: false, error: "command array required" });
  try {
    const result = await adb(["shell", ...command.map(String)]);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.listen(PORT, "0.0.0.0", () => console.log(`Listening on ${PORT}`));