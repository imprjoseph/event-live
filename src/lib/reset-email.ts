import { escapeHtml as esc } from "./reminder-email";

/** 忘記密碼信（純函式，方便測試）。所有動態內容都會 HTML 跳脫 */
export function buildResetEmail(r: { name: string; url: string; minutes: number }): { subject: string; html: string; text: string } {
  const subject = "【HiLive】重設後台密碼";
  const expiry = `連結 ${r.minutes} 分鐘內有效，只能使用一次。`;
  const ignore = "如果不是你本人申請，請忽略這封信，密碼不會改變。請勿把連結轉傳給任何人。";

  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${subject}</title></head>
<body style="margin:0;background:#fff8ef;font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8ef;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:3px solid #2b2140;border-radius:24px;overflow:hidden">
<tr><td style="background:#ff5a7a;padding:24px;color:#ffffff;font-size:24px;font-weight:900">重設後台密碼</td></tr>
<tr><td style="padding:24px;color:#2b2140;font-size:15px;line-height:1.7">
<p style="margin:0 0 12px;font-size:17px;font-weight:800">${esc(r.name)} 您好：</p>
<p style="margin:0 0 20px">我們收到重設 HiLive 後台密碼的申請，請點下方按鈕設定新密碼。</p>
<p style="margin:0 0 20px;text-align:center"><a href="${esc(r.url)}" style="display:inline-block;background:#2b2140;color:#ffffff;text-decoration:none;font-weight:800;padding:12px 26px;border-radius:999px">設定新密碼</a></p>
<p style="margin:0 0 12px;font-weight:700">${expiry}</p>
<p style="margin:0;font-size:12px;color:#8a829c;word-break:break-all">按鈕無法點擊時，請複製這個網址到瀏覽器開啟：<br>${esc(r.url)}</p>
</td></tr>
<tr><td style="padding:16px 24px;background:#f6f1ea;font-size:12px;line-height:1.6;color:#8a829c">${ignore}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [`${r.name} 您好：`, "", "我們收到重設 HiLive 後台密碼的申請，請開啟以下連結設定新密碼：", r.url, "", expiry, ignore].join("\n");
  return { subject, html, text };
}
