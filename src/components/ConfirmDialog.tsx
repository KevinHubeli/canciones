"use client";

import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDialogA11y } from "@/lib/useDialogA11y";

type Props = {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConfirmDialog({ open, ...rest }: Props) {
  if (!open) return null;

  // Va directo al <body>: si no, queda atrapado debajo de la barra de navegación.
  return createPortal(<DialogContent {...rest} />, document.body);
}

// Se monta solo con el diálogo abierto, así el foco y el bloqueo de scroll
// empiezan y terminan junto con él.
function DialogContent({
  title,
  message,
  confirmLabel = "Eliminar",
  cancelLabel = "Cancelar",
  danger = true,
  onConfirm,
  onCancel,
}: Omit<Props, "open">) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const messageId = useId();
  useDialogA11y(dialogRef, onCancel);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        role={danger ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        tabIndex={-1}
        className="w-full max-w-sm rounded-2xl bg-plum-deep p-5 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="font-display text-lg text-mist">
          {title}
        </h2>
        {message && (
          <p id={messageId} className="mt-1.5 text-sm text-lilac-light">
            {message}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          {/* El foco arranca en "Cancelar": un Enter apurado no borra nada. */}
          <button
            type="button"
            data-autofocus
            onClick={onCancel}
            className="flex-1 rounded-full bg-plum py-2.5 text-sm font-medium text-mist"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 rounded-full py-2.5 text-sm font-semibold ${
              danger ? "bg-accent text-night" : "bg-plum text-mist"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Aviso de edición pisada: otra persona guardó cambios mientras esta pantalla
 * estaba abierta. Deja elegir entre guardar igual (pisa lo de la otra persona) o
 * cargar la versión nueva (descarta lo que se editó acá, con confirmación).
 */
export function ConflictNotice({
  what,
  busy,
  onOverwrite,
  onReload,
}: {
  what: "canción" | "power";
  busy: boolean;
  onOverwrite: () => void;
  onReload: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div role="alert" className="rounded-xl bg-accent/20 px-3 py-3 text-sm text-mist">
      <p>
        Otra persona cambió {what === "canción" ? "esta canción" : "este power"} mientras la
        editabas. Si guardás igual, se pisan sus cambios; si cargás su versión, se pierde lo que
        tocaste vos.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onOverwrite}
          disabled={busy}
          className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-night disabled:opacity-60"
        >
          Guardar igual (pisar lo de la otra persona)
        </button>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={busy}
          className="rounded-full bg-plum px-4 py-2 text-xs font-medium text-mist disabled:opacity-60"
        >
          Cargar su versión (descartar lo mío)
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        title="¿Descartar tus cambios?"
        message={`Se carga la versión más nueva de ${
          what === "canción" ? "la canción" : "el power"
        } y se pierde lo que editaste acá.`}
        confirmLabel="Descartar y cargar"
        cancelLabel="Seguir con lo mío"
        onConfirm={() => {
          setConfirming(false);
          onReload();
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
