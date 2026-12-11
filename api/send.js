const { formidable } = require("formidable");
const fs = require("fs");

module.exports.config = {
  api: {
    bodyParser: false,
  },
};

const buckets = new Map();
function allowRequest(ip, maxPerMin = 25) {
  const now = Date.now();
  const rec = buckets.get(ip) || { count: 0, exp: now + 60000 };
  if (now > rec.exp) {
    rec.count = 0;
    rec.exp = now + 60000;
  }
  rec.count += 1;
  buckets.set(ip, rec);
  return rec.count <= maxPerMin;
}

function cleanText(v, maxLen = 2000) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

async function tgPost(token, method, payload, isForm = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      body: isForm ? payload : JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  if (!allowRequest(ip, 25)) return res.status(429).json({ ok: false, error: "Too many requests" });

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return res.status(500).json({ ok: false, error: "Service unavailable" });

  const ct = String(req.headers["content-type"] || "").toLowerCase();

  if (ct.includes("application/json")) {
    try {
      const raw = await new Promise((resolve, reject) => {
        let out = "";
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > 64 * 1024) {
            reject(new Error("TOO_LARGE"));
            req.destroy();
            return;
          }
          out += chunk;
        });
        req.on("end", () => resolve(out));
        req.on("error", reject);
      });

      const body = raw ? JSON.parse(raw) : {};

      if (body?.location && typeof body.location === "object") {
        const lat = Number(body.location.lat);
        const lon = Number(body.location.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          return res.status(400).json({ ok: false, error: "Invalid coordinates" });
        }
        const sent = await tgPost(token, "sendLocation", { chat_id: chatId, latitude: lat, longitude: lon }, false);
        return res.status(sent.ok ? 200 : 502).json({ ok: sent.ok, error: sent.ok ? undefined : "Location failed" });
      }

      const msg = cleanText(body?.message, 2000);
      if (!msg) return res.status(400).json({ ok: false, error: "Invalid input" });
      const sent = await tgPost(token, "sendMessage", { chat_id: chatId, text: msg }, false);
      return res.status(sent.ok ? 200 : 502).json({ ok: sent.ok, error: sent.ok ? undefined : "Message failed" });
    } catch (e) {
      if (e?.message === "TOO_LARGE") return res.status(413).json({ ok: false, error: "Payload too large" });
      return res.status(400).json({ ok: false, error: "Invalid JSON" });
    }
  }

  const form = formidable({ multiples: false, maxFileSize: 6 * 1024 * 1024 });
  return new Promise((resolve) => {
    form.parse(req, async (err, fields, files) => {
      if (err) {
        res.status(err.httpCode || 400).json({ ok: false, error: "Invalid multipart upload" });
        return resolve();
      }
      const fileEntry = Array.isArray(files?.file) ? files.file[0] : files?.file;
      if (!fileEntry || !fileEntry.filepath) {
        res.status(400).json({ ok: false, error: "Missing file" });
        return resolve();
      }

      const kind = cleanText(String((Array.isArray(fields?.kind) ? fields.kind[0] : fields?.kind) || "photo"), 20);
      const caption = cleanText(String((Array.isArray(fields?.caption) ? fields.caption[0] : fields?.caption) || ""), 500);

      const target = {
        photo: ["sendPhoto", "photo"],
        video: ["sendVideo", "video"],
        audio: ["sendVoice", "voice"],
      }[kind] || ["sendDocument", "document"];

      try {
        const buf = fs.readFileSync(fileEntry.filepath);
        const fd = new FormData();
        fd.append("chat_id", String(chatId));
        if (caption) fd.append("caption", caption);
        const blob = new Blob([buf], { type: fileEntry.mimetype || "application/octet-stream" });
        fd.append(target[1], blob, fileEntry.originalFilename || `file.${kind === "photo" ? "jpg" : "bin"}`);

        const sent = await tgPost(token, target[0], fd, true);
        res.status(sent.ok ? 200 : 502).json({ ok: sent.ok, error: sent.ok ? undefined : "Media delivery failed" });
      } catch {
        res.status(500).json({ ok: false, error: "Upload processing error" });
      } finally {
        fs.unlink(fileEntry.filepath, () => {});
      }
      return resolve();
    });
  });
};
