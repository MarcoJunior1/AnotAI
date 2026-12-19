"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { profileSchema, firstError } from "@/lib/validations/auth";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "@/components/auth/form-error";

interface Props { userId: string; displayName: string; avatarUrl: string | null; dailyGoal: number; email: string }

const MAX_AVATAR = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export function ProfileForm({ userId, displayName, avatarUrl, dailyGoal, email }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState(avatarUrl);
  const [name, setName] = useState(displayName);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = profileSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const { error } = await createClient()
      .from("profiles")
      .update({ display_name: parsed.data.displayName, daily_goal_minutes: parsed.data.dailyGoalMinutes })
      .eq("id", userId);
    setLoading(false);
    if (error) return setError("Não foi possível salvar o perfil.");
    toast.success("Perfil salvo");
    router.refresh();
  }

  async function onAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!TYPES.includes(file.type)) return toast.error("Use uma imagem PNG, JPG ou WebP.");
    if (file.size > MAX_AVATAR) return toast.error("A imagem pode ter no máximo 2 MB.");
    setUploading(true);
    const supabase = createClient();
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
    if (upErr) {
      setUploading(false);
      return toast.error("Não foi possível enviar a foto.");
    }
    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    const { error: dbErr } = await supabase.from("profiles").update({ avatar_url: data.publicUrl }).eq("id", userId);
    setUploading(false);
    if (dbErr) return toast.error("A foto foi enviada, mas não foi possível salvá-la no perfil.");
    setAvatar(data.publicUrl);
    toast.success("Foto atualizada");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="flex items-center gap-4">
        <Avatar name={name} src={avatar} className="size-16 text-lg" />
        <div>
          <input ref={fileRef} type="file" accept={TYPES.join(",")} className="sr-only" onChange={onAvatar} aria-label="Escolher foto de perfil" />
          <Button type="button" variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
            <Camera /> Alterar foto
          </Button>
          <p className="mt-1.5 text-xs text-muted-foreground">PNG, JPG ou WebP, até 2 MB.</p>
        </div>
      </div>
      <FormError message={error} />
      <Field label="Nome de exibição" htmlFor="displayName">
        <Input id="displayName" name="displayName" value={name} onChange={(e) => setName(e.target.value)} required />
      </Field>
      <Field label="E-mail" htmlFor="email" hint="Para alterar o e-mail, entre em contato com o administrador do projeto.">
        <Input id="email" value={email} disabled readOnly />
      </Field>
      <Field label="Meta diária de estudo (minutos)" htmlFor="dailyGoalMinutes" hint="Usada na ofensiva diária, nas próximas etapas.">
        <Input id="dailyGoalMinutes" name="dailyGoalMinutes" type="number" min={5} max={600} step={5} defaultValue={dailyGoal} className="max-w-[10rem]" />
      </Field>
      <Button type="submit" loading={loading}>Salvar perfil</Button>
    </form>
  );
}
