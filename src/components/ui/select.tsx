import * as React from "react";
import { cn } from "@/lib/utils";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select ref={ref} className={cn("h-10 w-full rounded-md border bg-card px-3 text-sm disabled:opacity-50", className)} {...props} />
  ),
);
Select.displayName = "Select";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn("min-h-20 w-full rounded-md border bg-card px-3 py-2 text-sm placeholder:text-muted-foreground/70 disabled:opacity-50", className)} {...props} />
  ),
);
Textarea.displayName = "Textarea";
