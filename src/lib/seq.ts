/** 報到序號顯示格式：No.007、No.123、No.1024 */
export function fmtSeq(seq: number | null | undefined): string {
  return seq ? `No.${String(seq).padStart(3, "0")}` : "";
}

/** 搜尋字串是否像序號（No.23、#23、23） */
export function parseSeqQuery(q: string): number | null {
  const m = q.trim().match(/^(?:no\.?\s*|#)?0*(\d{1,6})$/i);
  return m ? Number(m[1]) : null;
}
