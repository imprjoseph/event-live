import { NextRequest } from "next/server";
import { handle } from "@/lib/http";
import { latestOutboxId, outboxEnabled, readOutbox, subscribe } from "@/lib/realtime";
import type { RealtimeMessage } from "@/lib/realtime-types";
import { requireScreen } from "@/server/screen";

export const dynamic = "force-dynamic";
/** Vercel 上單一連線的最長時間；到期前主動結束，瀏覽器會帶 Last-Event-ID 自動重連、不漏訊息 */
export const maxDuration = 300;
const OUTBOX_POLL_MS = 700;
const OUTBOX_LIFETIME_MS = 270_000;

/**
 * 大螢幕／後台 SSE 串流。斷線時前端會自動重連並重新抓 snapshot。
 * - 單機：直接訂閱記憶體事件匯流排
 * - 多台伺服器（Vercel）：每 0.7 秒讀取資料庫外送匣，用 SSE id 續傳
 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/stream">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  const enc = new TextEncoder();
  const useOutbox = outboxEnabled();
  const lastId = Number(req.headers.get("last-event-id"));
  let cursor = useOutbox ? (Number.isSafeInteger(lastId) && lastId > 0 ? lastId : await latestOutboxId(event.id)) : 0;
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          cleanup();
        }
      };
      const send = (msg: RealtimeMessage, id?: number) => write(`${id ? `id: ${id}\n` : ""}data: ${JSON.stringify(msg)}\n\n`);
      const close = () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      };

      send({ type: "hello", v: 0, ts: Date.now(), payload: { serverTime: Date.now() } });
      const ping = setInterval(() => write(`: ping\n\n`), 15_000);
      let unsub = () => {};
      let timer: ReturnType<typeof setTimeout> | undefined;
      let lifetime: ReturnType<typeof setTimeout> | undefined;

      if (useOutbox) {
        const poll = async () => {
          if (closed) return;
          try {
            const rows = await readOutbox(event.id, cursor);
            for (const r of rows) {
              cursor = r.id;
              send(r.msg, r.id);
            }
          } catch (e) {
            console.error("[stream] outbox read failed", e);
          }
          if (!closed) timer = setTimeout(poll, OUTBOX_POLL_MS);
        };
        timer = setTimeout(poll, OUTBOX_POLL_MS);
        lifetime = setTimeout(close, OUTBOX_LIFETIME_MS);
      } else {
        unsub = subscribe(event.id, (m) => send(m));
      }

      cleanup = () => {
        closed = true;
        clearInterval(ping);
        clearTimeout(timer);
        clearTimeout(lifetime);
        unsub();
      };
      req.signal.addEventListener("abort", close);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});
