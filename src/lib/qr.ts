import "server-only";
import QRCode from "qrcode";

/** 產生 QR Code SVG 字串（只包含網址，不包含任何個資） */
export async function qrSvg(text: string, opts: { dark?: string; light?: string } = {}): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 1,
    color: { dark: opts.dark ?? "#2b2140", light: opts.light ?? "#ffffff" },
  });
}
