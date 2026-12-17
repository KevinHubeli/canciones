// Modo en vivo: quien dirige cambia de canción y los celulares del equipo la siguen.
import {
  BASE, NIL_UUID, client, json, launchPage, loginInPage, loginOwner, main, makePower, makeSong, makeUser,
  ok, onCleanup, relevantErrors, section, shot, title,
} from "./lib.mjs";

const DEV_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DEV_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

await main("live-test", async () => {
  const owner = await loginOwner();
  const songs = [];
  for (const s of ["uno", "dos", "tres", "cuatro"]) songs.push(await makeSong(owner, `live_${s}`));
  const ids = songs.slice(0, 3).map((s) => s.id);
  const power = await makePower(owner, "live", ids);
  const url = `/api/setlists/${power.id}/live`;
  const put = (c, body) => c.call("PUT", url, body);
  const anon = client();
  const state = async () => (await json(await anon.get(url)))?.live;

  section("API");
  ok("sin nadie dirigiendo", (await state()) === null);
  ok("dirigir sin entrar: 401", (await put(anon, { songId: ids[0], deviceId: DEV_A, seq: 1, take: true })).status === 401);
  ok("terminar sin entrar: 401", (await anon.del(`${url}?device=${DEV_A}`)).status === 401);
  ok("datos rotos: 400", (await put(owner, { songId: "x", deviceId: DEV_A, seq: 1 })).status === 400);
  ok("cambiar sin haber empezado: 409", (await put(owner, { songId: ids[0], deviceId: DEV_A, seq: 1 })).status === 409);
  ok("canción ajena al power: 404", (await put(owner, { songId: songs[3].id, deviceId: DEV_A, seq: 1, take: true })).status === 404);
  ok(
    "power inexistente: 404",
    (await owner.call("PUT", `/api/setlists/${NIL_UUID}/live`, { songId: ids[0], deviceId: DEV_A, seq: 1, take: true })).status === 404
  );
  ok("empezar", (await put(owner, { songId: ids[0], deviceId: DEV_A, seq: 10, take: true })).status === 200);
  ok("se ve sin entrar", (await state())?.songId === ids[0]);
  await put(owner, { songId: ids[2], deviceId: DEV_A, seq: 30 });
  await put(owner, { songId: ids[1], deviceId: DEV_A, seq: 20 });
  ok("un aviso viejo no pisa al nuevo", (await state())?.songId === ids[2]);
  const other = await makeUser(owner, "live");
  ok("otro no cambia sin tomar la dirección", (await put(other.client, { songId: ids[0], deviceId: DEV_B, seq: 99 })).status === 409);
  ok("otro toma la dirección", (await put(other.client, { songId: ids[0], deviceId: DEV_B, seq: 99, take: true })).status === 200);
  ok("el anterior ya no dirige", (await put(owner, { songId: ids[1], deviceId: DEV_A, seq: 100 })).status === 409);
  await owner.del(`${url}?device=${DEV_A}`);
  ok("el anterior no puede terminar lo del otro", (await state())?.leader === other.username);
  await other.client.del(`${url}?device=${DEV_B}`);
  ok("terminar", (await state()) === null);

  section("Navegador: dirige uno, siguen los demás");
  const { page: lead, errors } = await launchPage();
  const open = async () => {
    const ctx = await lead.context().browser().newContext({ viewport: { width: 390, height: 844 } });
    onCleanup("pestaña", () => ctx.close());
    return ctx.newPage();
  };
  const on = (page, i) =>
    page.waitForURL((u) => u.pathname === `/canciones/${ids[i]}`, { timeout: 10000 }).then(() => true, () => false);

  await lead.goto(`${BASE}/powers/${power.id}`);
  await lead.getByRole("button", { name: "Dirigir al equipo en vivo" }).click();
  ok("sin entrar, ofrece entrar", await lead.getByRole("link", { name: "Entrar" }).waitFor({ timeout: 8000 }).then(() => true, () => false));
  await loginInPage(lead);
  await lead.goto(`${BASE}/powers/${power.id}`);
  await lead.getByRole("button", { name: "Dirigir al equipo en vivo" }).click();
  ok("quien dirige entra a la primera", await on(lead, 0));

  const fan = await open();
  const free = await open();
  for (const p of [fan, free]) {
    await p.goto(`${BASE}/powers/${power.id}`);
    await p.getByText("Unirme").click({ timeout: 12000 });
    ok("el que se une cae en la canción actual", await on(p, 0));
  }
  await shot(lead, "live-dirige");

  const next = (p) => p.getByRole("button", { name: /siguiente/i }).click();
  await lead.waitForTimeout(800);
  let t = Date.now();
  await next(lead);
  ok("quien dirige pasa a la segunda", await on(lead, 1));
  ok("el equipo la sigue", (await on(fan, 1)) && (await on(free, 1)));
  console.log(`  (tardó ${Date.now() - t} ms en llegarles a todos)`);
  await shot(fan, "live-sigue");

  section("Pausar y volver");
  await free.waitForTimeout(800);
  await next(free);
  ok("cambiar a mano deja de seguir", (await on(free, 2)) && (await free.getByText(/Se está tocando/).isVisible()));
  await free.waitForTimeout(2500);
  ok("no lo trae de vuelta solo", free.url().includes(`/canciones/${ids[2]}`));
  await free.getByRole("button", { name: "Volver", exact: true }).click();
  ok("Volver lo lleva a la actual", await on(free, 1));

  section("Sin señal y canción agregada");
  await lead.context().setOffline(true);
  await lead.waitForTimeout(800);
  await lead.context().setOffline(false);
  const patched = await owner.patch(`/api/setlists/${power.id}`, { songIds: [...ids, songs[3].id] });
  ok("se agrega una canción al power", patched.status === 200, String(patched.status));
  await lead.goto(`${BASE}/powers/${power.id}`);
  await lead.getByText(title("live_cuatro")).click();
  ids.push(songs[3].id);
  ok("el equipo sigue a una canción que no tenía en la lista", (await on(fan, 3)) && (await on(free, 3)));

  section("Terminar");
  await lead.getByRole("button", { name: "Terminar" }).click();
  ok("deja de mostrarse en el equipo", await fan.getByText(/Siguiendo a/).waitFor({ state: "hidden", timeout: 10000 }).then(() => true, () => false));
  const bad = relevantErrors(errors, /status of 401|ERR_INTERNET_DISCONNECTED/);
  ok("sin errores de consola", bad.length === 0, bad.join("\n"));
});
