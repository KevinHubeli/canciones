import Link from "next/link";
import { Search } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-16 text-center">
      <span className="mb-3 text-xs uppercase tracking-[0.3em] text-lilac-light">Error 404</span>
      <h1 className="font-display text-2xl text-mist">No encontramos esta página</h1>
      <p className="mt-3 max-w-xs text-sm text-lilac-light">
        El link puede estar cortado, o la canción o el power ya no existe.
      </p>
      <div className="mt-6 flex flex-col items-center gap-3">
        <Link
          href="/canciones"
          className="flex min-h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-night"
        >
          <Search size={16} aria-hidden />
          Buscar una canción
        </Link>
        <Link href="/" className="flex min-h-11 items-center text-sm text-lilac-light underline">
          Volver al inicio
        </Link>
      </div>
    </main>
  );
}
