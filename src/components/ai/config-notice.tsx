import { KeyRound } from "lucide-react";

/** Aparece quando GEMINI_API_KEY não está definida: explica exatamente o que fazer. */
export function ConfigNotice() {
  return (
    <div className="flex gap-3 rounded-lg border border-amber-300/60 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100" role="alert">
      <KeyRound className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p className="font-medium">A IA ainda não está configurada neste ambiente.</p>
        <p>Crie uma chave gratuita no Google AI Studio e defina <code className="rounded bg-black/5 px-1 dark:bg-white/10">GEMINI_API_KEY</code> nas variáveis de ambiente (Vercel → Settings → Environment Variables, e <code className="rounded bg-black/5 px-1 dark:bg-white/10">.env.local</code> no seu computador). Depois reinicie o servidor. Detalhes em <code className="rounded bg-black/5 px-1 dark:bg-white/10">docs/ia.md</code>.</p>
      </div>
    </div>
  );
}
