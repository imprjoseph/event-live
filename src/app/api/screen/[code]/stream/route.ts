import { NextRequest } from "next/server";
import { handle } from "@/lib/http";
import { subscribe } from "@/lib/realtime";
import type { RealtimeMessage } from "@/lib/realtime-types";
import { requireScreen } from "@/server/screen";

export const dynamic = "force-dynamic";

/** 大螢幕／後台 SSE 串流。斷線時前端會自動重連並重新抓 snapshot。 */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/screen/[code]/stream">) => {
  const { code } = await ctx.params;
  const event = await requireScreen(code, req.nextUrl.searchParams.get("t"));
  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (msg: RealtimeMessage) => {
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(msg)}\n\n`));
        } catch {
          cleanup();
        }
      };
      send({ type: "hello", v: 0, ts: Date.now(), payload: { serverTime: Date.now() } });
      const unsub = subscribe(event.id, send);
      const ping = setInterval(() => {
        try {
          controller.enqueue(enc.encode(`: ping\n\n`));
        } catch {
          cleanup();
        }
      }, 15_000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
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
