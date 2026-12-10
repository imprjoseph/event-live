"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, cx } from "@/components/ui";
import type { ImportState } from "@/app/admin/quiz-actions";
import { IMPORT_MAX_QUESTIONS, KIND_LABEL, parseQuizImport, quizTemplateCsv } from "@/lib/quiz-import";

const LETTERS = "ABCDEF";
const KIND_TONE = { single: "sky", multi: "grape", truefalse: "yellow" } as const;

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([quizTemplateCsv()], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "搶答題目範本.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** Excel 另存的「CSV（逗號分隔）」常是 Big5，UTF-8 解不出來時改用 Big5 */
async function readCsv(file: File) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder("utf-8").decode(buf);
  return text.includes("�") ? new TextDecoder("big5").decode(buf) : text;
}

export default function QuizImport({ action }: { action: (s: ImportState, f: FormData) => Promise<ImportState> }) {
  const [state, run, pending] = useActionState(action, undefined);
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // 匯入成功後清空，避免重複匯入同一批
  const [handled, setHandled] = useState<ImportState>(undefined);
  if (state !== handled) {
    setHandled(state);
    if (state?.ok) {
      setText("");
      setFileNote("");
    }
  }

  const preview = useMemo(() => (text.trim() ? parseQuizImport(text) : null), [text]);
  const ready = preview && !preview.fatal && preview.errors.length === 0 && preview.questions.length > 0;

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 300_000) {
      setFileNote("檔案太大，請分批匯入（每次最多 100 題）");
      return;
    }
    setText(await readCsv(f));
    setFileNote(`已讀取「${f.name}」`);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <form action={run} className="space-y-4">
      <ol className="space-y-1 rounded-2xl bg-cream px-4 py-3 text-sm font-semibold text-ink-soft">
        <li>
          1.{" "}
          <button type="button" onClick={downloadTemplate} className="font-bold text-ink underline">
            下載範本
          </button>
          ，用 Excel 或 Google 試算表填好（每列一題，最多 {IMPORT_MAX_QUESTIONS} 題）。
        </li>
        <li>2. 選取整張表（含第一列標題）複製，貼到下面；或直接上傳 CSV 檔。</li>
        <li>3. 確認預覽沒有錯誤後按「匯入」。題目會加在最後面，狀態都是「準備中」。</li>
      </ol>

      <details className="text-sm font-semibold text-ink-soft">
        <summary className="cursor-pointer font-bold text-ink">欄位怎麼填？</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <b>題目</b>（必填）、<b>選項A</b>～<b>選項F</b>（選擇題 2–6 個；是非題留白）
          </li>
          <li>
            <b>正解</b>：填選項代號 <code>B</code>、多個正解 <code>A,D</code>，或選項文字；是非題填「對」或「錯」。也可以在正確選項前面加「*」。
          </li>
          <li>
            <b>題型</b>可留白：多個正解自動當複選，正解填對／錯且沒有選項就是是非題。
          </li>
          <li>
            <b>秒數</b>（10、15、20、30、45、60、90、120，預設 20）、<b>配分</b>（100、500、1000、2000，預設 1000）、<b>速度加成</b>（是／否，預設是）
          </li>
        </ul>
      </details>

      <textarea
        name="table"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFileNote("");
        }}
        rows={6}
        spellCheck={false}
        className="input font-mono text-sm"
        placeholder={"題目\t選項A\t選項B\t選項C\t正解\n公司今年的吉祥物是？\t熊貓\t狐狸\t企鵝\tB"}
        aria-label="題目表格"
      />
      <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
        <label className="btn bg-white !min-h-10 cursor-pointer !px-4 !text-sm">
          📄 上傳 CSV
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} />
        </label>
        <button type="button" onClick={downloadTemplate} className="btn bg-white !min-h-10 !px-4 !text-sm">
          ⬇️ 下載範本
        </button>
        {text && (
          <button type="button" onClick={() => setText("")} className="text-ink-soft underline">
            清空
          </button>
        )}
        {fileNote && <span className="text-ink-soft">{fileNote}</span>}
      </div>

      {preview?.fatal && <Alert>{preview.fatal}</Alert>}
      {preview && !preview.fatal && preview.errors.length > 0 && (
        <div className="space-y-2 rounded-2xl border-2 border-ink bg-pink-soft px-4 py-3">
          <p className="font-black">有 {preview.errors.length} 列需要修正（全部正確才能匯入）</p>
          <ul className="max-h-40 overflow-auto text-sm font-semibold">
            {preview.errors.map((e) => (
              <li key={e.row}>
                第 {e.row} 列：{e.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {preview && !preview.fatal && preview.questions.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-black">
            預覽：{preview.questions.length} 題{preview.errors.length > 0 && <span className="text-ink-soft">（另有 {preview.errors.length} 列有錯）</span>}
          </p>
          <ol className="max-h-80 space-y-2 overflow-auto pr-1">
            {preview.questions.map((q) => (
              <li key={q.row} className="rounded-2xl border-2 border-ink bg-white px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-ink-soft">第 {q.row} 列</span>
                  <Badge tone={KIND_TONE[q.kind]} className="!text-xs">
                    {KIND_LABEL[q.kind]}
                  </Badge>
                  <span className="text-xs font-bold text-ink-soft">
                    {q.timeLimitSec} 秒・{q.points} 分{q.speedBonus ? "・速度加成" : ""}
                  </span>
                </div>
                <p className="mt-1 font-bold">{q.prompt}</p>
                <ul className="mt-1 flex flex-wrap gap-1.5 text-sm font-semibold">
                  {(q.kind === "truefalse" ? ["⭕ 對", "❌ 錯"] : q.options).map((label, i) => {
                    const right = q.correct.includes(i);
                    return (
                      <li key={i} className={cx("rounded-full border-2 px-2.5 py-0.5", right ? "border-mint bg-mint-soft" : "border-ink/20 bg-cream")}>
                        {q.kind !== "truefalse" && <span className="mr-1 text-ink-soft">{LETTERS[i]}</span>}
                        {label}
                        {right && <span className="ml-1">✓</span>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}

      <Button type="submit" disabled={!ready || pending}>
        {pending ? "匯入中…" : ready ? `⬆️ 匯入 ${preview.questions.length} 題` : "⬆️ 匯入"}
      </Button>

      {state?.error && <Alert>{state.error}</Alert>}
      {state?.details && state.details.length > 0 && (
        <ul className="max-h-40 overflow-auto rounded-2xl bg-cream px-4 py-2 text-sm font-semibold text-ink-soft">
          {state.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      {state?.ok && <Alert tone="mint">✓ {state.ok}</Alert>}
    </form>
  );
}
