"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCw, WifiOff } from "lucide-react";

// Se muestra si algo falla al armar una página (por ejemplo, la base de datos no
// responde). Dentro del layout: la barra de abajo sigue disponible.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-16 text-center">
      <WifiOff size={32} aria-hidden className="mb-4 text-lilac-light" />
      <h1 className="font-display text-2xl text-mist">
        {offline ? "Sin conexión" : "No pudimos cargar esta página"}
      </h1>
      <p className="mt-3 max-w-xs text-sm text-lilac-light">
        {offline
          ? "Las canciones y los powers que ya abriste con internet se siguen viendo sin conexión."
          : "Puede ser un problema pasajero. Probá de nuevo en unos segundos."}
      </p>
      <div className="mt-6 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="flex min-h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-night"
        >
          <RotateCw size={16} aria-hidden />
          Reintentar
        </button>
        <Link href="/" className="flex min-h-11 items-center text-sm text-lilac-light underline">
          Volver al inicio
        </Link>
      </div>
    </main>
  );
}
