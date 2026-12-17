import { isStaleLive, liveRole, parseLive, type LiveState } from "./src/lib/liveSync";
import { isChordName } from "./src/lib/chords";
import { safeNext } from "./src/components/LoginForm";
import { songHref } from "./src/lib/powerView";

let passed = 0;
let failures = 0;
function check(name: string, cond: boolean) {
  if (cond) passed++;
  else {
    failures++;
    console.log(`  FAIL: ${name}`);
  }
}

const ID = "11111111-1111-4111-8111-111111111111";
const live: LiveState = { songId: ID, title: "t", leader: "ana", leaderId: "d1", updatedAt: 100 };
const role = (o: Partial<Parameters<typeof liveRole>[0]>) =>
  liveRole({ live, deviceId: "d2", leading: false, paused: false, ...o });

check("sin vivo no hay rol", role({ live: null }) === "none");
check("por defecto se sigue a quien dirige", role({}) === "following");
check("pausado no sigue", role({ paused: true }) === "paused");
check("dirige este dispositivo", role({ leading: true, deviceId: "d1" }) === "leading");
check("otro tomó la dirección: se lo sigue", role({ leading: true }) === "following");
check("recién empezado, antes de la primera respuesta", role({ leading: true, live: null }) === "leading");

check("respuesta vieja se ignora", isStaleLive(live, 101));
check("la misma o más nueva vale", !isStaleLive(live, 100) && !isStaleLive(live, 99));
check("que termine siempre vale", !isStaleLive(null, 999));

check("respuesta rota no es un vivo", [null, {}, { live: 5 }, { live: { songId: 1 } }].every((d) => parseLive(d) === null));
check("respuesta buena", parseLive({ live })?.songId === ID);

check("link con el power", songHref({ ids: [ID], powerId: ID }, 0)!.includes(`p=${ID}`));
check("link sin power sigue igual", !songHref({ ids: [ID] }, 0)!.includes("p="));
check("login vuelve al power", safeNext(`/powers/${ID}`) === `/powers/${ID}`);
check("login no vuelve a otra parte", ["/powers/../x", `/powers/${ID}/../../x`, `//powers/${ID}`].every((n) => safeNext(n) === "/admin"));

check("acordes reales", ["G", "F#m7", "D/F#", "Lam", "Bbmaj7", "Csus4"].every(isChordName));
check("textos que no son acordes", ["Coro", "Puente", "x2", "Final", "D/Coro", ""].every((t) => !isChordName(t)));

console.log(`RESULTADO: ${passed} OK, ${failures} FAIL`);
process.exit(failures > 0 ? 1 : 0);
