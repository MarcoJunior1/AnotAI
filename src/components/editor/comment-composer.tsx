"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import type { MemberLite } from "@/lib/data/collab-types";

const MAX = 4000;
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

interface Props {
  members: MemberLite[];          // quem pode ser mencionado (sem a própria pessoa)
  placeholder: string;
  submitLabel: string;
  initialBody?: string;
  autoFocus?: boolean;
  onSubmit: (body: string, mentions: string[]) => Promise<boolean | void>;
  onCancel?: () => void;
}

/** Caixa de texto com menções: digite @ para escolher alguém do espaço. Ctrl/Cmd + Enter envia. */
export function CommentComposer({ members, placeholder, submitLabel, initialBody = "", autoFocus, onSubmit, onCancel }: Props) {
  const [body, setBody] = useState(initialBody);
  const [picked, setPicked] = useState<MemberLite[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  const suggestions = query === null ? [] : members.filter((m) => norm(m.name).includes(norm(query))).slice(0, 5);

  function onChange(value: string, caret: number) {
    setBody(value);
    const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(value.slice(0, caret));
    setQuery(m ? m[1] : null);
  }

  function pick(member: MemberLite) {
    const el = ref.current;
    if (!el) return;
    const caret = el.selectionStart;
    const before = body.slice(0, caret).replace(/@[^\s@]{0,24}$/, `@${member.name} `);
    const next = before + body.slice(caret);
    setBody(next);
    setPicked((p) => (p.some((x) => x.id === member.id) ? p : [...p, member]));
    setQuery(null);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(before.length, before.length); });
  }

  async function submit() {
    const text = body.trim();
    if (!text || busy || text.length > MAX) return;
    setBusy(true);
    // só vale a menção se o "@Nome" continua no texto
    const mentions = picked.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id);
    try {
      const ok = await onSubmit(text, mentions);
      if (ok !== false) { setBody(""); setPicked([]); }
    } finally { setBusy(false); }
  }

  return (
    <div className="relative space-y-2">
      <textarea
        ref={ref} value={body} rows={3} autoFocus={autoFocus} maxLength={MAX + 200}
        placeholder={placeholder} aria-label={placeholder}
        onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void submit(); }
          if (e.key === "Escape") { if (query !== null) setQuery(null); else onCancel?.(); }
        }}
        className="w-full resize-y rounded-md border bg-card px-3 py-2 text-sm placeholder:text-muted-foreground/70"
      />
      {suggestions.length > 0 && (
        <ul role="listbox" aria-label="Mencionar" className="absolute inset-x-0 bottom-full z-10 mb-1 rounded-md border bg-card p-1 shadow-lg">
          {suggestions.map((m) => (
            <li key={m.id}>
              <button
                type="button" role="option" aria-selected={false}
                onMouseDown={(e) => { e.preventDefault(); pick(m); }}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <Avatar name={m.name} src={m.avatarUrl} className="size-6 text-[10px]" /> {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs ${body.length > MAX ? "text-destructive" : "text-muted-foreground"}`}>
          {members.length > 0 ? "@ para mencionar · " : ""}Ctrl+Enter envia
        </span>
        <div className="flex gap-2">
          {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Cancelar</Button>}
          <Button type="button" size="sm" onClick={submit} loading={busy} disabled={!body.trim() || body.length > MAX}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
