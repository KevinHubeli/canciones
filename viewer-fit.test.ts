// Pruebas del ajuste "canción entera en pantalla" del visor (celular acostado).
import { columnsNeeded, fitSong, groupBlocks, rowHeightsEm, FIT_MIN_FONT_PX, FIT_MAX_FONT_PX } from "./src/lib/viewerFit";

let passed = 0;
let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failures++;
    console.log(`FAIL: ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const stanza = (n: number) =>
  ["[G]Cantaré de tu a[D]mor por siempre", "[Em]Y para siempre can[C]taré", "[G]Te alabaré, Se[D]ñor", "[Em]Con todo mi cora[C]zón"].map(
    (l) => `${l} ${n}`
  );
const song = (stanzas: number) => Array.from({ length: stanzas }, (_, i) => ["Verso", ...stanza(i), ""]).flat();
// Celular acostado: 844x390 menos encabezado y márgenes.
const phone = { width: 808, height: 340, chRatio: 0.6, reserveLastPx: 44 };

{
  const { heights, splits } = rowHeightsEm(["Coro", "[G]Hola [D]mundo", "", "Intro: [G] [D]"], 40);
  check("la etiqueta va en bloque con su verso", heights.length === 3 && Math.abs(heights[0] - 0.6 - 1.2) > 0.01 && Math.abs(heights[1] - 0.6) < 0.01, heights.join());
  check("bloques: etiqueta + verso", groupBlocks(["Coro", "[G]Hola", "", "Puente", ""]).map((b) => b.length).join() === "2,1,1,1");
  check("sin cortes cuando entra", splits === 0);
  check("verso largo se corta", rowHeightsEm(["[G]" + "palabra ".repeat(12)], 30).splits > 0);
}
{
  check("una columna alcanza", columnsNeeded([10, 10, 10], 30, 2, 0) === 1);
  check("pasa a la segunda columna", columnsNeeded([10, 10, 10, 10], 30, 2, 0) === 2);
  check("deja libre el pie de la última columna", columnsNeeded([10, 10, 10], 30, 1, 5) === 2);
  check("sin filas no hay columnas", columnsNeeded([], 30, 2, 0) === 0);
}
{
  const corta = fitSong(song(1), phone)!;
  check("canción corta: letra grande en una columna", corta.fontSizePx >= 24 && corta.fontSizePx <= FIT_MAX_FONT_PX && corta.columns === 1, JSON.stringify(corta));
  const media = fitSong(song(5), phone)!;
  check("canción mediana: entra en varias columnas", media !== null && media.columns >= 2 && media.fontSizePx >= 12, JSON.stringify(media));
  const larga = fitSong(song(9), phone)!;
  check("canción larga: entra con letra más chica", larga !== null && larga.fontSizePx < media.fontSizePx && larga.fontSizePx >= FIT_MIN_FONT_PX, JSON.stringify(larga));
  for (const f of [corta, media, larga]) {
    const { heights } = rowHeightsEm(song(f === corta ? 1 : f === media ? 5 : 9), f.maxChars);
    const need = columnsNeeded(heights.map((h) => h * f.fontSizePx), phone.height * 0.985, f.columns, phone.reserveLastPx);
    check("lo elegido realmente entra", need <= f.columns, `${need} > ${f.columns}`);
    check("las columnas no superan el ancho", f.columnWidthPx * f.columns <= phone.width);
  }
  // Entra en una columna salvo por el lugar del botón: tiene que ir a dos sin cortar versos.
  const justa = ["Abba [Am]Padre, Abba [C]Padre", "Yo te qui[G]ero yo te [D/F#]amo (x4)", "", "Asi como [Am]un niño", "Clama por los bra[C]zos de su padre", "Asi clamo por [G]ti, asi clamo [D]por ti (x2)", "Asi como [Am]un niño", "Balbusea por los bra[C]zos de su padre", "Asi lo hago por [G]ti, asi lo hago por [D]ti(x2)"];
  const j = fitSong(justa, { width: 664, height: 246, chRatio: 0.6, reserveLastPx: 44 })!;
  check("no corta un verso por ganar un punto de letra", j !== null && rowHeightsEm(justa, j.maxChars).splits === 0, JSON.stringify(j));
  check("canción enorme: no entra y avisa", fitSong(song(60), phone) === null);
}

console.log(`\nRESULTADO: ${passed} OK, ${failures} FAIL`);
process.exit(failures > 0 ? 1 : 0);
