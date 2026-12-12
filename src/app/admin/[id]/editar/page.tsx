import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { isUuid } from "@/lib/validation";
import { getSong } from "@/lib/songs";
import SongForm from "@/components/SongForm";

export default async function EditarCancionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await requireAdmin())) redirect("/admin/login");

  const { id } = await params;
  if (!isUuid(id)) notFound();
  // Si la base falla, el error se muestra (error.tsx) en vez de decir que la canción no existe.
  const song = await getSong(id);
  if (!song) notFound();

  return (
    <main className="flex flex-1 flex-col pt-12">
      <div className="mb-6 px-5">
        <span className="text-xs uppercase tracking-[0.3em] text-lilac-light">Editar</span>
        <h1 className="font-display text-2xl text-mist">{song.title}</h1>
      </div>
      <SongForm initial={song} />
    </main>
  );
}
