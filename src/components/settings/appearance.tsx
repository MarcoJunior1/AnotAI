"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", label: "Claro", icon: Sun },
  { value: "dark", label: "Escuro", icon: Moon },
  { value: "system", label: "Sistema", icon: Monitor },
] as const;

export function Appearance({ userId }: { userId: string }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  async function choose(value: (typeof OPTIONS)[number]["value"]) {
    setTheme(value);
    await createClient().from("profiles").update({ theme: value }).eq("id", userId);
  }

  return (
    <div role="radiogroup" aria-label="Tema" className="grid max-w-md grid-cols-3 gap-3">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => choose(value)}
            className={cn(
              "flex flex-col items-center gap-2 rounded-lg border bg-card px-3 py-4 text-sm font-medium transition-colors hover:bg-muted",
              selected && "border-primary bg-surface text-primary dark:text-secondary",
            )}
          >
            <Icon className="size-5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
