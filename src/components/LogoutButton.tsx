"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

export default function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleLogout() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      // Si el servidor no cerró la sesión, no se muestra la portada como si lo hubiera hecho.
      if (!res.ok && res.status !== 401) throw new Error(String(res.status));
    } catch {
      setFailed(true);
      setBusy(false);
      return;
    }
    // El service worker guarda respuestas del admin: se borran sus cachés al salir.
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: "clear-caches" });
    } catch {
      // sin service worker, no hay nada que limpiar
    }
    router.push("/");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={handleLogout}
        disabled={busy}
        className="flex items-center gap-2 rounded-full bg-plum px-4 py-2 text-sm text-mist disabled:opacity-60"
      >
        <LogOut size={16} />
        Salir
      </button>
      {failed && (
        <p role="alert" className="text-xs text-chord-gold">
          No se pudo cerrar la sesión. Probá de nuevo.
        </p>
      )}
    </div>
  );
}
