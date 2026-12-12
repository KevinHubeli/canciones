"use client";

import { useEffect } from "react";
import Link from "next/link";

// Si algo falla al armar una pantalla del panel (por ejemplo, la base no responde),
// se avisa en vez de mostrar "no encontrada" o una pantalla en blanco.
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col items-center px-5 pt-20 text-center">
      <h1 className="font-display text-2xl text-mist">No pudimos cargar esta pantalla</h1>
      <p role="alert" className="mt-2 max-w-xs text-sm text-lilac-light">
        Puede ser un problema pasajero de conexión. Probá de nuevo; lo que ya está guardado no se
        pierde.
      </p>
      <div className="mt-5 flex gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-night"
        >
          Reintentar
        </button>
        <Link href="/admin" className="rounded-full bg-plum px-5 py-2.5 text-sm text-mist">
          Ir al panel
        </Link>
      </div>
    </main>
  );
}
