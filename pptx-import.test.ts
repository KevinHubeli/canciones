// Pruebas del importador de PowerPoints ya armados (src/lib/pptxImport.ts).
import {
  buildPowerDraft,
  chordFromToken,
  convertSlide,
  guessKey,
  guessTitle,
  mergeWithPrevious,
  parseSlideXml,
  removeSong,
  slideOrder,
  slideWidthEmu,
  snapChordsToSyllables,
  type MeasureText,
} from "./src/lib/pptxImport";
import { measurePptxText } from "./src/lib/pptxFontWidths";

let passed = 0;
let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failures++;
    console.log(`FAIL: ${name}${detail ? ` (${detail})` : ""}`);
  }
}

// Letra de ancho variable de mentira: las mayúsculas y la "m" son anchas, la "i" y el espacio angostos.
const measure: MeasureText = (text) => {
  let w = 0;
  for (const ch of text) w += ch === " " ? 0.25 : "il.,".includes(ch) ? 0.3 : /[A-ZmMwW]/.test(ch) ? 0.75 : 0.5;
  return w;
};

const run = (text: string, red = false) =>
  `<a:r><a:rPr lang="es" sz="2000"${red ? ' b="1"' : ""}>${red ? '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>' : ""}<a:latin typeface="Calibri"/></a:rPr><a:t>${text}</a:t></a:r>`;
const para = (...runs: string[]) => `<a:p>${runs.join("")}</a:p>`;
const box = (x: number, y: number, ...paras: string[]) =>
  `<p:sp><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="1" cy="1"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/>${paras.join("")}</p:txBody></p:sp>`;
const slide = (...boxes: string[]) => `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree>${boxes.join("")}</p:spTree></p:cSld></p:sld>`;
const W = 12192000;
const conv = (xml: string) => convertSlide(parseSlideXml(xml), W, measure);

// ---- Acordes ----
check("SOL -> G", chordFromToken("SOL") === "G");
check("LAm -> Am", chordFromToken("LAm") === "Am");
check("Do#m7 -> C#m7", chordFromToken("Do#m7") === "C#m7");
check("RE/FA# -> D/F#", chordFromToken("RE/FA#") === "D/F#");
check("F#m queda igual", chordFromToken("F#m") === "F#m");
check("una palabra no es acorde", chordFromToken("Santo") === null && chordFromToken("sol") === null);

// ---- XML ----
{
  const s = parseSlideXml(slide(box(10, 20, para(run("Hola &amp; chau"), "<a:br/>", run("otra")), "<a:p/>")));
  check("una caja", s.boxes.length === 1 && s.boxes[0].x === 10 && s.boxes[0].y === 20);
  check("salto de línea parte el renglón", s.boxes[0].lines.length === 3, String(s.boxes[0].lines.length));
  check("entidades y formato", s.boxes[0].lines[0][0].text === "Hola & chau" && s.boxes[0].lines[0][0].size === 20 && s.boxes[0].lines[0][0].font === "Calibri");
  check("color rojo", parseSlideXml(slide(box(0, 0, para(run("G", true))))).boxes[0].lines[0][0].color === "FF0000");
  check("hoja oculta", parseSlideXml('<p:sld show="0"><p:cSld/></p:sld>').hidden);
  const pres = '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>';
  const rels = '<Relationships><Relationship Id="rId2" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="x/slide" Target="slides/slide2.xml"/></Relationships>';
  check("orden de hojas", slideOrder(pres, rels).join() === "ppt/slides/slide2.xml,ppt/slides/slide1.xml");
  check("ancho de hoja", slideWidthEmu(pres) === 9144000);
}

// ---- Acordes arriba de la letra ----
{
  // "SOL" arranca en x=0; el segundo acorde arranca después de 13 espacios (3.25) + SOL (2.0) = 5.25.
  const s = conv(slide(box(0, 0, para(run("SOL             RE", true)), para(run("Cantaré de tu amor")))));
  check("es una canción", s.kind === "song");
  if (s.kind === "song") {
    check("acordes dentro de la letra, en inglés", /^\[G\]Cantaré .*\[D\]/.test(s.lines[0]), s.lines[0]);
    check("no deja el renglón de acordes suelto", s.lines.filter((l) => l.trim()).length === 1, JSON.stringify(s.lines));
  }
  const intro = conv(slide(box(0, 0, para(run("Intro: SOL - RE - MIm")), para(run("Coro")), para(run("LAm   FA", true)))));
  check("intro con acordes", intro.kind === "song" && intro.lines[0] === "Intro: [G] [D] [Em]", intro.kind === "song" ? intro.lines[0] : "");
  check("acordes sin letra debajo", intro.kind === "song" && intro.lines[2] === "[Am] [F]", intro.kind === "song" ? intro.lines[2] : "");
  check("hoja de sección", JSON.stringify(conv(slide(box(0, 0, para(run("ADORACION")))))) === '{"kind":"section","name":"ADORACIÓN"}');
  check("hoja sin texto", conv(slide()).kind === "empty");
  const cols = conv(slide(box(W * 0.6, 0, para(run("derecha uno"))), box(0, 0, para(run("izquierda uno")))));
  check("dos columnas: primero la izquierda", cols.kind === "song" && cols.lines[0] === "izquierda uno");
}

// ---- Prolijado ----
check("acorde al inicio de la sílaba", snapChordsToSyllables("Buenas not[Em]icias") === "Buenas no[Em]ticias");
check("grupo consonántico", snapChordsToSyllables("Muestr[A]a tu rostro") === "Mues[A]tra tu rostro");
check("consonante que cierra sílaba", snapChordsToSyllables("dela[G]nte") === "delan[G]te");
check("la intro no se toca", snapChordsToSyllables("Intro: [G] [D]") === "Intro: [G] [D]");
check("título del primer verso", guessTitle("Intro: [G] [D]\n\nCoro\n//[G]Abrió el [D]mar//") === "Abrió el mar");
check("título en mayúsculas pasa a normal", guessTitle("[G]ALELUYA SANTO") === "Aleluya santo");
check("tono: primer acorde", guessKey("Intro: [F#m7] [B]") === "F#m" && guessKey("[Bb]hola") === "Bb" && guessKey("[Cmaj7]x") === "C");

// ---- De hojas a power ----
{
  const song = (text: string) => conv(slide(box(0, 0, para(run("SOL", true)), para(run(text)))));
  const own = (title: string, tone: string, text: string) =>
    conv(slide(box(0, 0, para(run(title))), box(W * 0.8, 0, para(run(tone))), box(0, 900, para(run("SOL", true)), para(run(text)))));
  const draft = buildPowerDraft([
    conv(slide(box(0, 0, para(run("ALABANZA"))))),
    song("Primera canción de prueba"),
    conv(slide()),
    conv(slide(box(0, 0, para(run("MINISTRACIÓN"))))),
    own("LA GLORIA", "Tono Am · 1/2", "Está escrito"),
    own("LA GLORIA", "Tono Am · 2/2", "Segunda parte"),
    song("Otra más"),
  ]);
  check("tres canciones", draft.songs.length === 3, String(draft.songs.length));
  check("divisores en su lugar", draft.dividers.map((d) => `${d.name}@${d.position}`).join() === "ALABANZA@0,MINISTRACIÓN@1");
  check("etiqueta por sección", draft.songs[0].tags.join() === "Alabanza" && draft.songs[1].tags.join() === "Ministración");
  check("hoja vacía salteada", draft.skipped === 1);
  check("exportada por la app: título, tono y hojas unidas", draft.songs[1].title === "La gloria" && draft.songs[1].originalKey === "Am" && draft.songs[1].slides.join() === "5,6");
  check("las dos hojas quedan en una letra", /Está escrito\n\n\[G\]Segunda parte/.test(draft.songs[1].body), draft.songs[1].body);
  check("título tentativo", draft.songs[0].title === "Primera canción de prueba" && draft.songs[0].originalKey === "G");
  const merged = mergeWithPrevious(draft, 2);
  check("unir con la anterior", merged.songs.length === 2 && merged.songs[1].slides.join() === "5,6,7" && /Otra más$/.test(merged.songs[1].body));
  check("unir la primera no hace nada", mergeWithPrevious(draft, 0) === draft);
  const removed = removeSong(draft, 0);
  check("quitar corre los divisores", removed.songs.length === 2 && removed.dividers.map((d) => d.position).join() === "0,0");
}

// ---- Tabla de anchos ----
check("la i es más angosta que la m", measurePptxText("i", "Calibri", false) < measurePptxText("m", "Calibri", false));
check("negrita más ancha", measurePptxText("Santo", "Calibri", true) > measurePptxText("Santo", "Calibri", false));
check("fuente desconocida se mide como Calibri", measurePptxText("Santo", "Aptos", false) === measurePptxText("Santo", undefined, false));
check("ancho fijo: todas las letras iguales", measurePptxText("iii", "Roboto Mono", false) === measurePptxText("mmm", "Courier New", true));
check("texto vacío mide cero", measurePptxText("", "Arial", false) === 0);

console.log(`\nRESULTADO: ${passed} OK, ${failures} FAIL`);
process.exit(failures > 0 ? 1 : 0);
