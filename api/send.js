import { checkRateLimit, getClientIp, isJsonRequest, sanitizeText } from "../lib/guard.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!isJsonRequest(req)) {
    return res.status(415).json({ ok: false, error: "Unsupported media type" });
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
