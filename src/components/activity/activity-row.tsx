import Link from "next/link";
import { activityHref, describeActivity } from "@/lib/data/activity-labels";
import type { ActivityItem } from "@/lib/data/types";
import { relativeTime } from "@/lib/utils";

export function ActivityRow({ item }: { item: ActivityItem }) {
  const href = activityHref(item);
  const text = (
    <span>
      <strong className="font-medium">{item.actor?.display_name ?? "Alguém"}</strong>{" "}
      {describeActivity(item.action, item.metadata)}
    </span>
  );
  return (
    <li className="flex items-center justify-between gap-4 text-sm">
      {href
        ? <Link href={href} className="min-w-0 flex-1 px-4 py-3 hover:bg-muted/50">{text}</Link>
        : <div className="min-w-0 flex-1 px-4 py-3">{text}</div>}
      <time dateTime={item.created_at} className="shrink-0 pr-4 text-muted-foreground">{relativeTime(item.created_at)}</time>
    </li>
  );
}
