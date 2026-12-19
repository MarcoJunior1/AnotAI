/** Traduz mensagens do Supabase Auth para mensagens compreensíveis. */
export function authErrorMessage(message: string) {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  if (m.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.";
  if (m.includes("already registered") || m.includes("already been registered")) return "Já existe uma conta com este e-mail. Tente entrar.";
  if (m.includes("rate limit") || m.includes("too many")) return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  if (m.includes("password") && m.includes("weak")) return "Escolha uma senha mais forte.";
  if (m.includes("same password")) return "A nova senha precisa ser diferente da atual.";
  return "Não foi possível concluir. Tente novamente.";
}
