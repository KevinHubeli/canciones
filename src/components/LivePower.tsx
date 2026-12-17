"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Radio } from "lucide-react";
import { songHref, type SongLinkContext } from "@/lib/powerView";
import { useLive } from "@/lib/useLive";

/** En la página del power: avisa si se está tocando en vivo y permite dirigir al equipo. */
export default function LivePower({ powerId, ctx }: { powerId: string; ctx: SongLinkContext }) {
  const router = useRouter();
  const { live, role, problem, lead, stop, resume } = useLive(powerId);
  const [starting, setStarting] = useState(false);

  const liveIndex = live ? ctx.ids.indexOf(live.songId) : -1;
  const liveHref = liveIndex >= 0 ? songHref(ctx, liveIndex) : live ? `/canciones/${live.songId}` : null;

  async function start() {
    if (starting) return;
    setStarting(true);
    // Si otra persona estaba dirigiendo, se sigue desde la canción que se está tocando.
    const index = Math.max(0, liveIndex);
    if (await lead(ctx.ids[index])) router.push(songHref(ctx, index) ?? `/powers/${powerId}`);
    setStarting(false);
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      {live && liveHref && (
        <Link
          href={liveHref}
          onClick={resume}
          className="flex min-h-11 items-center gap-3 rounded-2xl border border-accent bg-night/60 px-4 py-2.5"
        >
          <Radio size={18} className="shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1" aria-live="polite">
            <span className="block text-xs text-lilac-light">
              {role === "leading" ? "Estás dirigiendo" : `En vivo con ${live.leader}`}
            </span>
            <span className="block truncate font-medium text-mist">{live.title}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-accent">
            {role === "leading" ? "Seguir" : "Unirme"}
          </span>
        </Link>
      )}
      {role === "leading" ? (
        <button type="button" onClick={stop} className="min-h-11 rounded-full bg-plum px-4 text-sm text-mist">
          Terminar el vivo
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={starting}
          className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-plum px-4 text-sm text-mist disabled:opacity-60"
        >
          <Radio size={16} aria-hidden />
          {starting ? "Empezando…" : live ? "Pasar a dirigir yo" : "Dirigir al equipo en vivo"}
        </button>
      )}
      {problem === "needs-login" ? (
        <p role="alert" className="text-center text-xs text-lilac-light">
          Para dirigir hay que entrar con tu usuario.{" "}
          <Link href={`/admin/login?next=/powers/${powerId}`} className="font-semibold text-accent underline">
            Entrar
          </Link>
        </p>
      ) : problem ? (
        <p role="alert" className="text-center text-xs text-lilac-light">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
