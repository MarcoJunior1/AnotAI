import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Informe um e-mail válido");
export const passwordSchema = z
  .string()
  .min(8, "A senha precisa ter ao menos 8 caracteres")
  .max(72, "A senha pode ter no máximo 72 caracteres");

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Informe sua senha") });

export const signupSchema = z.object({
  displayName: z.string().trim().min(1, "Informe seu nome").max(80, "Nome muito longo"),
  email: emailSchema,
  password: passwordSchema,
});

export const resetRequestSchema = z.object({ email: emailSchema });

export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "As senhas não coincidem", path: ["confirm"] });

export const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome ao espaço").max(80, "Nome muito longo"),
});

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(["admin", "member"]),
});

export const profileSchema = z.object({
  displayName: z.string().trim().min(1, "Informe seu nome").max(80, "Nome muito longo"),
  dailyGoalMinutes: z.coerce.number().int().min(5, "Mínimo de 5 minutos").max(600, "Máximo de 600 minutos"),
});

export function firstError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Dados inválidos";
}
