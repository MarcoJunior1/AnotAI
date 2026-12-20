import type { SupabaseClient } from "@supabase/supabase-js";

let seq = 0;

/**
 * Canal de `postgres_changes` com nome único por assinatura. O supabase-js devolve o canal já existente
 * quando o nome se repete, e `removeChannel` é assíncrono; reassinar logo após sair (React StrictMode,
 * navegação rápida) reutilizaria um canal já inscrito e o `.on()` falharia.
 */
export function uniqueChannel(supabase: SupabaseClient, name: string) {
  return supabase.channel(`${name}:${Date.now().toString(36)}${(seq++).toString(36)}`);
}
