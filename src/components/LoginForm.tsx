"use client";

import { useRef, useState } from "react";

/**
 * Adónde ir después de entrar. Solo se acepta un path del mismo sitio dentro de
 * /admin: nada de //sitio.com, /\sitio.com, URLs absolutas ni javascript:.
 */
export function safeNext(next: unknown): string {
  const fallback = "/admin";
  if (typeof next !== "string" || next.length > 500) return fallback;
  // Barras invertidas y caracteres de control: algunos navegadores los tratan como "/" y se escapan del sitio.
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return fallback;
  // "Dirigir en vivo" manda a entrar y después vuelve al power (solo /powers/<id>, nada más).
  if (/^\/powers\/[0-9a-f-]{36}$/i.test(next)) return next;
  if (next !== "/admin" && !/^\/admin[/?#]/.test(next)) return fallback;
  try {
    const url = new URL(next, "http://same-origin.invalid");
    if (url.origin !== "http://same-origin.invalid") return fallback;
    if (url.pathname !== "/admin" && !url.pathname.startsWith("/admin/")) return fallback;
    // Volver al login después de entrar no tiene sentido.
    if (url.pathname.startsWith("/admin/login")) return fallback;
  } catch {
    return fallback;
  }
  return next;
}

export default function LoginForm({ next }: { next?: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    setError(null);
    let navigating = false;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) {
        // El servidor dice cuánto falta; si no, un aviso genérico.
        setError(data.error ?? "Demasiados intentos fallidos. Esperá unos minutos antes de probar de nuevo.");
        return;
      }
      if (!res.ok) {
        // Mismo texto para usuario inexistente y contraseña mala: no se revela cuáles usuarios hay.
        setError(
          res.status === 401
            ? "Usuario o contraseña incorrectos."
            : (data.error ?? "No pudimos iniciar sesión.")
        );
        return;
      }
      // Entró: el botón queda deshabilitado mientras se navega (no se manda dos veces).
      navigating = true;
      // Carga completa y no router.push: el menú ya precargó /admin sin sesión y esa
      // respuesta guardada (la redirección al login) devolvía a esta misma pantalla.
      window.location.assign(safeNext(next));
    } catch {
      setError("No pudimos conectarnos. Probá de nuevo.");
    } finally {
      if (!navigating) {
        submitting.current = false;
        setLoading(false);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full max-w-xs flex-col gap-3">
      <input
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        placeholder="Usuario"
        aria-label="Usuario"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="username"
        name="username"
        required
        className="rounded-2xl border border-plum bg-night/50 px-4 py-3 text-mist placeholder:text-lilac-light/70 focus:outline-none focus:ring-2 focus:ring-accent"
      />
      <input
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        type="password"
        placeholder="Contraseña"
        aria-label="Contraseña"
        autoComplete="current-password"
        name="password"
        required
        className="rounded-2xl border border-plum bg-night/50 px-4 py-3 text-mist placeholder:text-lilac-light/70 focus:outline-none focus:ring-2 focus:ring-accent"
      />
      {error && <p role="alert" className="rounded-xl bg-accent/20 px-3 py-2 text-sm text-mist">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="mt-1 rounded-full bg-accent py-3 text-sm font-semibold text-night disabled:opacity-60"
      >
        {loading ? "Ingresando..." : "Ingresar"}
      </button>
    </form>
  );
}
