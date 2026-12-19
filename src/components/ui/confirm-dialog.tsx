"use client";

import { useState } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  children: React.ReactNode;
  confirmLabel?: string;
}

export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = "Excluir" }: Props) {
  const [loading, setLoading] = useState(false);
  async function run() {
    setLoading(true);
    try { await onConfirm(); } finally { setLoading(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="space-y-6">
        <div className="text-sm text-muted-foreground">{children}</div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button variant="destructive" onClick={run} loading={loading}>{confirmLabel}</Button>
        </div>
      </div>
    </Dialog>
  );
}
