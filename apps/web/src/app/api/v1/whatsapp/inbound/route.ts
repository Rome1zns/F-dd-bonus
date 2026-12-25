import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  handleInboundWhatsAppMessage,
  WhatsAppNotificationDispatcher,
} from "@offerkit/core/whatsapp";

const bodySchema = z.object({ from: z.string().min(1), text: z.string() });

function keysMatch(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** Вебхук входящих сообщений WhatsApp-бота (Baileys). Авторизация: x-admin-key = BAILEYS_API_KEY. */
export async function POST(request: Request): Promise<Response> {
  const expected = process.env["BAILEYS_API_KEY"];
  if (!expected) return json({ error: "BAILEYS_API_KEY не настроен" }, 503);

  const provided = request.headers.get("x-admin-key");
  if (!provided || !keysMatch(provided, expected)) {
    return json({ error: "Не авторизован" }, 401);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "Некорректный JSON" }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return json({ error: "Некорректное тело запроса" }, 400);

  const { from, text } = parsed.data;
  const result = await handleInboundWhatsAppMessage(db(), { from, text });
  if (!result.handled) return json({ handled: false });

  if (result.reply) {
    try {
      new WhatsAppNotificationDispatcher().sendAsync(from, result.reply);
    } catch {
      // Сбой WhatsApp не должен превращаться в 500 для бота.
    }
  }
  return json({ handled: true });
}
