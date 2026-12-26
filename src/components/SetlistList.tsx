"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useDialogA11y } from "@/lib/useDialogA11y";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, Copy, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import type { SetlistSummary } from "@/lib/setlists";
import Spinner from "@/components/Spinner";
import ConfirmDialog from "@/components/ConfirmDialog";
import UndoToast from "@/components/UndoToast";

const UNDO_MS = 5000;

/** "2026-10-31" -> "sáb 31 oct" (sin pasar por Date UTC, que corre el día). */
function formatServiceDate(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" });
}

/** Cuando no se puede copiar solo (permisos del navegador), se muestra el link para copiarlo a mano. */
function LinkDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // Foco atrapado, Escape para cerrar y foco devuelto al botón de compartir.
  useDialogA11y(dialogRef, onClose);
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Copiá el link"
        tabIndex={-1}
        className="w-full max-w-sm rounded-2xl bg-plum-deep p-5 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg text-mist">Copiá el link</h2>
        <p className="mt-1.5 text-sm text-lilac-light">
          No pudimos copiarlo solos. Tocá el link, seleccionalo y copialo.
        </p>
        <input
          readOnly
          data-autofocus
          aria-label="Link del power"
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="mt-3 w-full rounded-xl border border-plum bg-night/50 px-3 py-2 text-sm text-mist"
        />
        <button
          onClick={onClose}
          className="mt-4 w-full rounded-full bg-plum py-2.5 text-sm font-medium text-mist"
        >
          Cerrar
        </button>
      </div>
    </div>,
    document.body
  );
}

export default function SetlistList() {
  const [setlists, setSetlists] = useState<SetlistSummary[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SetlistSummary | null>(null);
  const [pendingUndo, setPendingUndo] = useState<SetlistSummary | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ setlist: SetlistSummary; index: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const router = useRouter();
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  // Si falló el borrado, el power vuelve a la lista y se avisa acá.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [manualLink, setManualLink] = useState<string | null>(null);
  const latestLoad = useRef(0);
  const mounted = useRef(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Copia el power (canciones, tonos y divisores) y abre la copia para editarla.
  async function handleCopy(id: string) {
    if (copyingId !== null) return;
    setCopyingId(id);
    setCopyError(null);
    try {
      const res = await fetch(`/api/setlists/${id}/duplicate`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.setlist?.id) {
        setSessionExpired(res.status === 401);
        setCopyError(
          res.status === 401
            ? "Se venció la sesión: no se pudo copiar el power."
            : res.status === 404
              ? "Ese power ya no existe."
              : (data.error ?? "No se pudo copiar el power.")
        );
        setCopyingId(null);
        return;
      }
      router.push(`/admin/powers/${data.setlist.id}/editar`);
    } catch {
      setCopyError("No pudimos conectarnos: no se pudo copiar el power.");
      setCopyingId(null);
    }
  }

  // Vuelve a poner un power en la lista donde estaba (sin pedir todo de nuevo).
  function reinsert(setlist: SetlistSummary, index: number) {
    setSetlists((prev) => {
      if (!prev || prev.some((s) => s.id === setlist.id)) return prev;
      const next = [...prev];
      next.splice(Math.min(Math.max(0, index), next.length), 0, setlist);
      return next;
    });
  }

  // Ver AdminSongList: el borrado pendiente se manda ya si se borra otro, se sale de la
  // pantalla o se cierra la pestaña. Si el servidor no lo borra, el power vuelve a la lista.
  async function flushPending() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    const entry = pendingRef.current;
    pendingRef.current = null;
    if (!entry) return;
    try {
      const res = await fetch(`/api/setlists/${entry.setlist.id}`, { method: "DELETE", keepalive: true });
      // 404: ya no estaba (lo borró otra persona): el resultado es el mismo.
      if (res.ok || res.status === 404) return;
      if (mounted.current) {
        reinsert(entry.setlist, entry.index);
        setSessionExpired(res.status === 401);
        setDeleteError(
          res.status === 401
            ? `Se venció la sesión: "${entry.setlist.title}" no se eliminó.`
            : `No se pudo eliminar "${entry.setlist.title}". Sigue en la lista.`
        );
      }
    } catch {
      if (mounted.current) {
        reinsert(entry.setlist, entry.index);
        setDeleteError(`No pudimos conectarnos: "${entry.setlist.title}" no se eliminó. Sigue en la lista.`);
      }
    }
  }

  async function handleShare(s: SetlistSummary) {
    const url = `${window.location.origin}/powers/${s.id}`;
    // En el celular se abre el menú de compartir (WhatsApp, etc.); en la compu se copia el link.
    const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
    if (isTouch && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: s.title, url });
        return;
      } catch (err) {
        // Cerrar el menú sin elegir nada no es un error: no se vuelve a ofrecer.
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(s.id);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedId((prev) => (prev === s.id ? null : prev)), 1800);
    } catch {
      setManualLink(url);
    }
  }

  // Una sola carga para el inicio y para "deshacer"; si llegan dos, vale la última.
  function load() {
    const loadId = ++latestLoad.current;
    return fetch("/api/setlists")
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(String(res.status)))
      )
      .then((data) => {
        if (loadId !== latestLoad.current) return;
        setLoadError(false);
        setSessionExpired(false);
        setSetlists(data.setlists ?? []);
      })
      .catch((err) => {
        if (loadId !== latestLoad.current) return;
        setLoadError(true);
        setSessionExpired(err instanceof Error && err.message === "401");
        setSetlists((prev) => prev ?? []);
      });
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    mounted.current = true;
    // Cerrar la pestaña dentro de los 5 segundos: el borrado pendiente se manda igual.
    const onPageHide = () => {
      void flushPending();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      mounted.current = false;
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      void flushPending();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleDelete() {
    if (!pendingDelete) return;
    const setlist = pendingDelete;
    void flushPending();
    setDeleteError(null);
    const index = setlists?.findIndex((s) => s.id === setlist.id) ?? -1;
    setSetlists((prev) => prev?.filter((s) => s.id !== setlist.id) ?? null);
    setPendingDelete(null);
    setPendingUndo(setlist);
    pendingRef.current = { setlist, index };

    undoTimer.current = setTimeout(() => {
      void flushPending();
      setPendingUndo((prev) => (prev?.id === setlist.id ? null : prev));
    }, UNDO_MS);
  }

  function handleUndo() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    const entry = pendingRef.current;
    pendingRef.current = null;
    setPendingUndo(null);
    // Vuelve a su lugar sin pedir la lista otra vez.
    if (entry) reinsert(entry.setlist, entry.index);
  }

  return (
    <div className="flex flex-1 flex-col px-5">
      <div className="mb-4 flex items-center justify-end gap-2">
        <Link
          href="/admin/powers/importar"
          className="flex h-10 items-center rounded-full border border-plum bg-night/50 px-4 text-sm font-medium text-mist"
        >
          Subir PowerPoint
        </Link>
        <Link
          href="/admin/powers/nuevo"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-night"
          aria-label="Nuevo power"
        >
          <Plus size={20} />
        </Link>
      </div>

      {(copyError || deleteError) && (
        <p role="alert" className="mb-3 rounded-xl bg-accent/20 px-3 py-2 text-sm text-mist">
          {copyError ?? deleteError}
          {sessionExpired && (
            <>
              {" "}
              <a href="/admin/login?next=%2Fadmin%2Fpowers" className="font-semibold underline">
                Entrar de nuevo
              </a>
            </>
          )}
        </p>
      )}

      {setlists === null && <Spinner label="Cargando powers..." />}

      {loadError && (
        <p role="alert" className="py-6 text-center text-sm text-lilac-light">
          {sessionExpired
            ? "Se venció la sesión. "
            : "No pudimos cargar los powers. Revisá tu conexión. "}
          {sessionExpired ? (
            <a href="/admin/login?next=%2Fadmin%2Fpowers" className="font-semibold underline">
              Entrar de nuevo
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLoadError(false);
                setSetlists(null);
                void load();
              }}
              className="font-semibold underline"
            >
              Reintentar
            </button>
          )}
        </p>
      )}

      {setlists?.length === 0 && !loadError && (
        <p className="py-10 text-center text-sm text-lilac-light">Todavía no armaste ningún power.</p>
      )}

      {setlists && setlists.length > 0 && (
        <ul className="flex flex-col gap-2 pb-10">
          {setlists.map((s) => (
            <li
              key={s.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-plum/60 bg-night/40 px-4 py-3"
            >
              <Link href={`/powers/${s.id}`} className="min-w-0 flex-1">
                <p className="truncate font-medium text-mist">{s.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-lilac-light">
                  {formatServiceDate(s.serviceDate) && (
                    <span className="flex items-center gap-1 text-chord-gold">
                      <CalendarDays size={13} />
                      {formatServiceDate(s.serviceDate)}
                    </span>
                  )}
                  <span>
                    {s.songCount} {s.songCount === 1 ? "canción" : "canciones"}
                  </span>
                </p>
                {s.notes?.trim() && (
                  <p className="truncate text-xs text-lilac-light/80">{s.notes.trim()}</p>
                )}
              </Link>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => handleShare(s)}
                  aria-label="Compartir link del power"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-plum text-mist"
                >
                  {copiedId === s.id ? <Check size={16} /> : <Share2 size={16} />}
                </button>
                <button
                  onClick={() => handleCopy(s.id)}
                  disabled={copyingId !== null}
                  aria-label="Copiar este power para armar uno nuevo"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-plum text-mist disabled:opacity-50"
                >
                  <Copy size={16} />
                </button>
                <Link
                  href={`/admin/powers/${s.id}/editar`}
                  aria-label="Editar"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-plum text-mist"
                >
                  <Pencil size={16} />
                </Link>
                <button
                  onClick={() => setPendingDelete(s)}
                  aria-label="Eliminar"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-plum text-mist"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {manualLink && <LinkDialog url={manualLink} onClose={() => setManualLink(null)} />}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`¿Eliminar el power "${pendingDelete?.title}"?`}
        message="Vas a poder deshacerlo unos segundos después."
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {pendingUndo && (
        <UndoToast message={`Power "${pendingUndo.title}" eliminado`} onUndo={handleUndo} />
      )}
    </div>
  );
}
