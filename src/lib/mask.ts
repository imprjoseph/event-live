/** 後台與領獎台用來辨識同名者的簡短識別（不完整顯示手機與 Email） */
export function idHint(fields: Record<string, string>): string {
  if (fields.employeeId) return fields.employeeId;
  if (fields.phone) return `手機末4碼 ${fields.phone.replace(/\D/g, "").slice(-4)}`;
  if (fields.email) {
    const [u, d] = fields.email.split("@");
    return `${u.slice(0, 2)}***@${d ?? ""}`;
  }
  return "";
}
