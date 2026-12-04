import type { Metadata } from "next";
import Link from "next/link";
import EventForm from "@/components/admin/event-form";
import { createEventAction } from "../../../actions";

export const metadata: Metadata = { title: "建立活動" };

export default function NewEventPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/admin" className="font-bold text-ink-soft hover:text-ink">
        ← 回活動列表
      </Link>
      <h1 className="text-3xl font-black">
        建立<span className="highlight">新活動</span>
      </h1>
      <div className="sticker p-6">
        <EventForm action={createEventAction} isNew />
      </div>
    </div>
  );
}
