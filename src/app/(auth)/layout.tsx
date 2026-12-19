import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between bg-surface p-12 lg:flex">
        <Logo />
        <div className="max-w-md space-y-5">
          <h2 className="text-4xl font-semibold leading-[1.1]">
            Construir, organizar, conectar e compreender conhecimento juntos.
          </h2>
          <p className="text-muted-foreground">
            Cursos, anotações, tarefas e um tutor de IA que só conhece o que está na sua biblioteca.
          </p>
        </div>
        <p className="text-sm text-muted-foreground">Espaço privado de estudos</p>
      </aside>
      <main className="flex flex-col px-6 py-8 pb-safe sm:px-12">
        <div className="lg:hidden"><Logo /></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
      </main>
    </div>
  );
}
