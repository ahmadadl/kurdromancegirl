const { formidable } = require("formidable");
const fs = require("fs");

module.exports.config = {
  api: {
    bodyParser: false,
  },
};

async function postToTelegram(token, method, body) {
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: isFormData ? undefined : { "Content-Type": "application/json" },
    body: isFormData ? body : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && json.ok !== false, status: res.status, json };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const contentType = req.headers["content-type"] || "";

  if (contentType.includes("application/json")) {
    try {
      const raw = await new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
        req.on("error", reject);
      });

      const body = raw ? JSON.parse(raw) : {};
      const token = process.env.TELEGRAM_BOT_TOKEN || body.bot_token;
      const chatId = process.env.TELEGRAM_CHAT_ID || body.chat_id;
      const message = body.message || body.text || "";
      const loc = body.location;

      if (!token || !chatId) {
        return res.status(400).json({ ok: false, error: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID" });
      }

      const latNum = loc ? Number(loc.lat) : NaN;
      const lonNum = loc ? Number(loc.lon) : NaN;
      if (Number.isFinite(latNum) && Number.isFinite(lonNum)) {
        const tgLoc = await postToTelegram(token, "sendLocation", {
          chat_id: chatId,
          latitude: latNum,
          longitude: lonNum,
        });
        return res.status(tgLoc.ok ? 200 : 502).json({ ok: tgLoc.ok, telegram: tgLoc.json });
      }

      if (!message) {
        return res.status(400).json({ ok: false, error: "Empty message" });
      }

      const tg = await postToTelegram(token, "sendMessage", {
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
      });

      return res.status(tg.ok ? 200 : 502).json({ ok: tg.ok, telegram: tg.json });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  const form = formidable({ multiples: false, maxFileSize: 50 * 1024 * 1024 });

  form.parse(req, async (err, fields, files) => {
    if (err) {
      return res.status(400).json({ ok: false, error: "Form parse error: " + err.message });
    }

    const token =
      process.env.TELEGRAM_BOT_TOKEN ||
      (Array.isArray(fields.bot_token) ? fields.bot_token[0] : fields.bot_token);
    const chatId =
      process.env.TELEGRAM_CHAT_ID ||
      (Array.isArray(fields.chat_id) ? fields.chat_id[0] : fields.chat_id);
    const reportText = Array.isArray(fields.report) ? fields.report[0] : fields.report || "";
    const kind = Array.isArray(fields.kind) ? fields.kind[0] : fields.kind || "file";
    const caption = Array.isArray(fields.caption) ? fields.caption[0] : fields.caption || "";

    if (!token || !chatId) {
      return res.status(400).json({ ok: false, error: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID" });
    }

    try {
      const results = [];

      if (reportText) {
        const msgRes = await postToTelegram(token, "sendMessage", {
          chat_id: chatId,
          text: reportText,
          disable_web_page_preview: true,
        });
        results.push({ type: "report", ...msgRes });
      }

      const rawFile = files.file;
      const f = Array.isArray(rawFile) ? rawFile[0] : rawFile;

      if (f && f.filepath && fs.existsSync(f.filepath)) {
        const buffer = fs.readFileSync(f.filepath);
        const blob = new Blob([buffer], { type: f.mimetype || "application/octet-stream" });
        const fd = new FormData();
        const fname = f.originalFilename || `${kind || "file"}.bin`;

        async function sendOnce(tgMethod, tgField) {
          const form = new FormData();
          form.append("chat_id", chatId);
          form.append(tgField, blob, fname);
          if (caption) form.append("caption", caption);
          return await postToTelegram(token, tgMethod, form);
        }

        let mediaRes;
        if (kind === "photo") {
          mediaRes = await sendOnce("sendPhoto", "photo");
          if (!mediaRes.ok) mediaRes = await sendOnce("sendDocument", "document");
        } else if (kind === "video") {
          mediaRes = await sendOnce("sendVideo", "video");
          if (!mediaRes.ok) mediaRes = await sendOnce("sendDocument", "document");
        } else if (kind === "audio") {
          mediaRes = await sendOnce("sendVoice", "voice");
          if (!mediaRes.ok) mediaRes = await sendOnce("sendAudio", "audio");
          if (!mediaRes.ok) mediaRes = await sendOnce("sendDocument", "document");
        } else {
          mediaRes = await sendOnce("sendDocument", "document");
        }

        results.push({ type: kind, ...mediaRes });
      }

      const allOk = results.length > 0 && results.every((r) => r.ok);
      return res.status(allOk ? 200 : 502).json({ ok: allOk, results });
    } catch (e) {
      return res.status(500).json({ ok: false, error: e.message });
    }
  });
};
