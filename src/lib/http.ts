import "server-only";
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const err = {
  bad: (msg: string, code = "bad_request") => new ApiError(400, code, msg),
  auth: (msg = "請先登入") => new ApiError(401, "unauthorized", msg),
  forbidden: (msg = "沒有權限執行此操作") => new ApiError(403, "forbidden", msg),
  notFound: (msg = "找不到資料") => new ApiError(404, "not_found", msg),
  conflict: (msg: string, code = "conflict") => new ApiError(409, code, msg),
  tooMany: (msg = "操作太頻繁，請稍候再試") => new ApiError(429, "rate_limited", msg),
};

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

/** 將 route handler 包裝成統一錯誤格式：{ ok:false, error:{ code, message } } */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof ApiError) {
        return NextResponse.json({ ok: false, error: { code: e.code, message: e.message } }, { status: e.status });
      }
      if (e instanceof ZodError) {
        const first = e.issues[0];
        return NextResponse.json(
          { ok: false, error: { code: "validation", message: first?.message ?? "輸入格式錯誤", issues: e.issues } },
          { status: 400 },
        );
      }
      console.error("[api]", e);
      return NextResponse.json({ ok: false, error: { code: "internal", message: "系統忙碌中，請稍後再試" } }, { status: 500 });
    }
  };
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local").slice(0, 64);
}

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 64 * 1024) throw err.bad("資料過大");
  try {
    return await req.json();
  } catch {
    throw err.bad("資料格式錯誤");
  }
}
