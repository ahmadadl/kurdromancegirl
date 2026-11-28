import { checkRateLimit, getClientIp, isCleanText } from "../lib/guard.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const ip = getClientIp(req);
  const rate = checkRateLimit(ip, 15);
  if (!rate.allowed) {
    return res.status(429).json({ ok: false, error: "Too many requests" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return res.status(500).json({ ok: false, error: "Service unavailable" });
  }

  try {
    const rawMsg = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!isCleanText(rawMsg, 2000)) {
      return res.status(400).json({ ok: false, error: "Invalid input" });
    }

    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: rawMsg }),
    });

    if (!tgRes.ok) {
      return res.status(502).json({ ok: false, error: "Delivery failed" });
    }

    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ ok: false, error: "Internal error" });
  }
}
