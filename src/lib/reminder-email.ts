/** 會前提醒信內容（純函式，方便測試）。所有動態內容都會 HTML 跳脫 */
export type ReminderInput = {
  eventName: string;
  tagline?: string | null;
  startsAt?: Date | null;
  venue?: string | null;
  themeColor: string;
  name: string;
  note?: string;
  ticketUrl: string;
  qrUrl: string;
  onsite: boolean;
};

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const esc = escapeHtml;
const dateFmt = new Intl.DateTimeFormat("zh-TW", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Taipei",
});
const safeColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : "#ff5a7a");

export function reminderSubject(eventName: string) {
  return `【活動提醒】${eventName}`;
}

export function buildReminderEmail(r: ReminderInput): { subject: string; html: string; text: string } {
  const when = r.startsAt ? dateFmt.format(r.startsAt) : "";
  const color = safeColor(r.themeColor);
  const note = (r.note ?? "").trim();
  const how = r.onsite
    ? "到場時請出示下方 QR Code 給報到處工作人員掃描；也可以掃會場的報到 QR，輸入大螢幕上的報到碼。"
    : "到場時請出示下方 QR Code 給報到處工作人員掃描即可完成報到。";

  const row = (label: string, value: string) =>
    value
      ? `<tr><td style="padding:6px 12px 6px 0;color:#6b6280;font-weight:700;white-space:nowrap;vertical-align:top">${label}</td><td style="padding:6px 0;color:#2b2140;font-weight:700">${esc(value)}</td></tr>`
      : "";

  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(reminderSubject(r.eventName))}</title></head>
<body style="margin:0;background:#fff8ef;font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8ef;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:3px solid #2b2140;border-radius:24px;overflow:hidden">
<tr><td style="background:${color};padding:24px 24px 20px;color:#ffffff">
<div style="font-size:14px;font-weight:700;opacity:.9">活動提醒</div>
<div style="font-size:24px;font-weight:900;line-height:1.3;margin-top:4px">${esc(r.eventName)}</div>
${r.tagline ? `<div style="font-size:15px;font-weight:700;margin-top:6px">${esc(r.tagline)}</div>` : ""}
</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px;font-size:17px;font-weight:800;color:#2b2140">${esc(r.name)} 您好：</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#2b2140">感謝您報名，活動即將開始，期待與您見面！</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;margin-bottom:16px">${row("時間", when)}${row("地點", r.venue ?? "")}</table>
${note ? `<div style="background:#fff3c4;border:2px solid #2b2140;border-radius:16px;padding:12px 16px;margin-bottom:16px;font-size:15px;line-height:1.7;color:#2b2140;white-space:pre-line">${esc(note)}</div>` : ""}
<div style="text-align:center;border:2px dashed #c9c2d6;border-radius:20px;padding:20px 12px">
<div style="font-size:16px;font-weight:900;color:#2b2140">您的報到 QR Code</div>
<img src="${esc(r.qrUrl)}" width="220" height="220" alt="報到 QR Code" style="display:block;margin:12px auto;border:0">
<div style="font-size:14px;line-height:1.6;color:#6b6280">${esc(how)}</div>
<a href="${esc(r.ticketUrl)}" style="display:inline-block;margin-top:14px;background:#2b2140;color:#ffffff;text-decoration:none;font-weight:800;padding:12px 22px;border-radius:999px">開啟我的報到票券</a>
<div style="font-size:12px;color:#8a829c;margin-top:10px">看不到圖片時，請點上方按鈕開啟票券</div>
</div>
</td></tr>
<tr><td style="padding:16px 24px;background:#f6f1ea;font-size:12px;line-height:1.6;color:#8a829c">此 QR Code 為您的專屬報到憑證，請勿轉傳。您收到這封信是因為報名了「${esc(r.eventName)}」；報名資料僅用於本活動。</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `${r.name} 您好：`,
    "",
    `感謝您報名「${r.eventName}」，活動即將開始，期待與您見面！`,
    when ? `時間：${when}` : "",
    r.venue ? `地點：${r.venue}` : "",
    note ? `\n${note}\n` : "",
    how,
    `我的報到票券：${r.ticketUrl}`,
    "",
    "此 QR Code 為您的專屬報到憑證，請勿轉傳。",
  ]
    .filter((l) => l !== "")
    .join("\n");

  return { subject: reminderSubject(r.eventName), html, text };
}

/** 依台灣日期判斷今天是否為「活動前 N 天」 */
export function isReminderDay(startsAt: Date, daysBefore: number, now = new Date()) {
  const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(d);
  const target = new Date(startsAt.getTime() - daysBefore * 86_400_000);
  return ymd(target) === ymd(now) && now < startsAt;
}
