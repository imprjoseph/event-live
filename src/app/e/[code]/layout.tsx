import { ToneRoot } from "@/components/tone-root";
import { getEventByCode } from "@/server/events";

/** 參加者頁面共用外框：依活動模式套用活潑或專業風格 */
export default async function AttendeeLayout({ children, params }: LayoutProps<"/e/[code]">) {
  const event = await getEventByCode((await params).code);
  if (!event) return children;
  return (
    <ToneRoot mode={event.mode} themeColor={event.themeColor}>
      {children}
    </ToneRoot>
  );
}
