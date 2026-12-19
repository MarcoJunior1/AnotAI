import { cn } from "@/lib/utils";
import { COURSE_STATUS_LABEL, type CourseStatus } from "@/lib/data/library-types";

const STYLE: Record<CourseStatus, string> = {
  planned: "bg-muted text-muted-foreground",
  in_progress: "bg-surface text-primary",
  paused: "bg-muted text-muted-foreground",
  completed: "bg-primary text-primary-foreground",
};

export function StatusBadge({ status }: { status: CourseStatus }) {
  return <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", STYLE[status])}>{COURSE_STATUS_LABEL[status]}</span>;
}
