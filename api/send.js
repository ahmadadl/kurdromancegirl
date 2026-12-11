import { checkRateLimit, getClientIp, isJsonRequest, sanitizeText } from "../lib/guard.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!isJsonRequest(req)) {
    const form = formidable({ multiples: false, maxFileSize: 6 * 1024 * 1024 });
  form.parse(req, async (err, fields, files) => {
    if (err) {
      return res.status(415).json({ ok: false, error: "Unsupported media type" });
    }
    const fileEntry = Array.isArray(files?.file) ? files.file[0] : files?.file;
    if (!fileEntry || !fileEntry.filepath) {
      return res.status(400).json({ ok: false, error: "Missing file" });
    }
    const kindRaw = Array.isArray(fields?.kind) ? fields.kind[0] : fields?.kind;
    const captionRaw = Array.isArray(fields?.caption) ? fields.caption[0] : fields?.caption;
    const kind = cleanText(String(kindRaw || "photo"), 20);
    const caption = cleanText(String(captionRaw || ""), 500);
    const map = {
      photo: ["sendPhoto", "photo"],
      video: ["sendVideo", "video"],
      audio: ["sendVoice", "voice"],
    };
    const [method, fieldName] = map[kind] || ["sendDocument", "document"];
    try {
      const buf = fs.readFileSync(fileEntry.filepath);
      const fd = new FormData();
      fd.append("chat_id", String(chatId));
      if (caption) fd.append("caption", caption);
      const blob = new Blob([buf], { type: fileEntry.mimetype || "application/octet-stream" });
      fd.append(fieldName, blob, fileEntry.originalFilename || `upload.${kind === "photo" ? "jpg" : "bin"}`);
      const tg = await postToTelegram(token, method, fd);
      return res.status(tg.ok ? 200 : 502).json({ ok: tg.ok, error: tg.ok ? undefined : "Media delivery failed" });
    } catch {
      return res.status(500).json({ ok: false, error: "Upload processing error" });
    } finally {
      fs.unlink(fileEntry.filepath, () => {});
    }
  });
  return;
  }

  const rate = checkRateLimit(getClientIp(req), 15);
  if (!rate.allowed) {
    return res.status(429).json({ ok: false, error: "Too many requests" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return res.status(500).json({ ok: false, error: "Service unavailable" });
  }

  try {
    const cleanMsg = sanitizeText(req.body?.message, 2000);
    if (!cleanMsg) {
      return res.status(400).json({ ok: false, error: "Invalid input" });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    let tgRes;
    try {
      tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: cleanMsg }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!tgRes.ok) {
      return res.status(502).json({ ok: false, error: "Delivery failed" });
    }

    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ ok: false, error: "Internal error" });
  }
}
