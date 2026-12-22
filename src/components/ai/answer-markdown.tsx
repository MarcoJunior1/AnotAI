"use client";

import Link from "next/link";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import type { SourceRef } from "@/lib/ai/types";

const CITE = /(?<![\p{L}\p{N}_])\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/gu;

/**
 * Renderiza a resposta da IA. Marcadores [n] viram links que abrem exatamente a fonte usada.
 * `sources === null` = ainda em streaming: os marcadores aparecem como texto até a lista oficial chegar.
 * HTML cru nunca é interpretado.
 */
export function AnswerMarkdown({ text, sources, className }: { text: string; sources: SourceRef[] | null; className?: string }) {
  const byN = new Map((sources ?? []).map((s) => [s.n, s]));
  const md = sources === null ? text : text.replace(CITE, (_m, inner: string) =>
    inner.split(/[,;]/).map((x) => Number(x.trim())).filter((n) => byN.has(n)).map((n) => `[${n}](cite:${n})`).join(""));

  return (
    <div className={cn("prose-tutor space-y-3 text-[15px] leading-relaxed [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[13px] [&_h2]:mt-4 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_table]:text-sm [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2 [&_ul]:list-disc", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith("cite:") ? url : defaultUrlTransform(url))}
        components={{
          a({ href, children }) {
            if (href?.startsWith("cite:")) {
              const s = byN.get(Number(href.slice(5)));
              if (!s) return null;
              return (
                <Link
                  href={s.href}
                  title={`${s.title}${s.page ? ` · página ${s.page}` : ""}`}
                  className="mx-0.5 inline-flex size-[18px] -translate-y-px items-center justify-center rounded bg-primary/10 align-middle text-[11px] font-semibold text-primary no-underline hover:bg-primary hover:text-primary-foreground dark:text-secondary"
                >
                  {children}
                </Link>
              );
            }
            return <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2 dark:text-secondary">{children}</a>;
          },
        }}
      >
        {md}
      </ReactMarkdown>
    </div>
  );
}
