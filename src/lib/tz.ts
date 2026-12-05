/** 活動時區（EVENT_TZ_OFFSET，預設 +08:00）的分鐘偏移與時間格式 */
export function tzOffsetMinutes(offset = process.env.EVENT_TZ_OFFSET ?? "+08:00"): number {
  const m = offset.match(/^([+-])(\d{2}):(\d{2})$/);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 480;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 2026-12-05 19:03:07（活動時區） */
export function fmtDateTime(d: Date, offsetMin = tzOffsetMinutes()) {
  const t = new Date(d.getTime() + offsetMin * 60_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
}

/** 19:03（活動時區） */
export function fmtTime(d: Date, offsetMin = tzOffsetMinutes()) {
  const t = new Date(d.getTime() + offsetMin * 60_000);
  return `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** 12/05（活動時區） */
export function fmtDay(d: Date, offsetMin = tzOffsetMinutes()) {
  const t = new Date(d.getTime() + offsetMin * 60_000);
  return `${pad(t.getUTCMonth() + 1)}/${pad(t.getUTCDate())}`;
}
