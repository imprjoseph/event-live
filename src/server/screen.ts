import "server-only";
import { safeEqual } from "@/lib/crypto";
import { err } from "@/lib/http";
import { checkinCount, getEventByCode, getState, onlineCount, recentCheckins, type EventRow } from "./events";

export async function requireScreen(code: string, token: string | null): Promise<EventRow> {
  const event = await getEventByCode(code);
  if (!event || !token || !safeEqual(token, event.screenToken)) throw err.forbidden("大螢幕連結無效");
  return event;
}

export async function screenSnapshot(event: EventRow) {
  const [state, count, online, wall] = await Promise.all([
    getState(event.id),
    checkinCount(event.id),
    onlineCount(event.id),
    recentCheckins(event.id, 80),
  ]);
  return {
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      tagline: event.tagline,
      mode: event.mode,
      venue: event.venue,
      themeColor: event.themeColor,
      logoUrl: event.logoUrl,
    },
    scene: state.scene,
    version: state.version,
    count,
    online,
    wall,
  };
}

export type ScreenSnapshot = Awaited<ReturnType<typeof screenSnapshot>>;
