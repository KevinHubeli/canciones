import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import PowerImport from "@/components/PowerImport";

export default async function ImportPowerPage() {
  const authorized = await requireAdmin();
  if (!authorized) redirect("/admin/login");

  return (
    <main className="flex flex-1 flex-col pt-12">
      <div className="mb-6 px-5">
        <span className="text-xs uppercase tracking-[0.3em] text-lilac-light">Powers</span>
        <h1 className="font-display text-2xl text-mist">Subir un PowerPoint</h1>
      </div>
      <PowerImport />
    </main>
  );
}
