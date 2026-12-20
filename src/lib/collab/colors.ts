/** Cores dos cursores de colaboradores: legíveis no tema claro e no escuro, sem competir com o roxo da marca. */
const PALETTE = ["#0E9F6E", "#D97706", "#DB2777", "#0891B2", "#65A30D", "#DC2626", "#4F46E5", "#0D9488"];

/** A mesma pessoa tem sempre a mesma cor (derivada do id), em qualquer aba ou dispositivo. */
export function userColor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
