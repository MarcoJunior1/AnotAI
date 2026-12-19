import type { Metadata } from "next";
import { ResetRequestForm } from "@/components/auth/reset-request-form";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function Page() {
  return <ResetRequestForm />;
}
