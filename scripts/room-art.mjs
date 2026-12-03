#!/usr/bin/env node
// 방 꾸미기 그림(12/3, 근거 ../자료용/자료/2026-12-03-방꾸미기-벤치마크.md): 크리스마스 세트 8칸 × 그림체 A(크레파스 그림책)·B(강아지와 같은 3D).
//   node scripts/room-art.mjs [A|B]   # 없는 것만 → 점검/방꾸미기-시안/raw/<style>-<item>.png (흰 배경)
// 키는 .env.local GEMINI_API_KEY(출력하지 않음). 장당 $0.134 → 점검/방꾸미기-시안/비용.log
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
const OUT = path.join(ROOT, "..", "점검", "방꾸미기-시안");
const MODEL = "gemini-3-pro-image";
const PRICE = 0.134;
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (!process.env.GEMINI_API_KEY) throw new Error(".env.local에 GEMINI_API_KEY가 없어요");

const STYLE = {
  A: "drawn in soft hand-drawn colored-pencil and crayon children's picture book style with a thin dark brown outline, gentle muted warm colors, cozy and cute",
  B: "as a cute soft 3D render like a Pixar-style miniature toy, smooth rounded shapes, soft pastel colors, gentle studio lighting, cozy and cute",
};
const ISO = "front view, centered with generous margin, isolated on a pure flat white background, no shadow on the background, no text, no letters, nothing else in the image.";
const ITEMS = [
  ["wall", "1:1", "A seamless repeating wallpaper pattern tile for a cozy winter room: soft cream background with small scattered snowflakes, tiny stars and little red-and-green holly sprigs, evenly spaced, flat pattern that tiles perfectly, fills the whole image edge to edge, no border, no text."],
  ["floor", "16:9", "A cozy warm honey-colored wooden plank floor seen straight from the front at a slight top-down angle, planks running left to right, fills the whole image edge to edge, simple and calm, no objects, no text."],
  ["garland", "21:9", `A long horizontal string of warm Christmas fairy lights with small round bulbs in red, yellow, green and blue, gently draped in two shallow swags, ${ISO}`],
  ["window", "1:1", `A small wall window with a wooden frame and four panes, showing a dark blue night sky with gently falling snow outside, a little snow piled on the bottom sill, ${ISO}`],
  ["wreath", "1:1", `A round Christmas door wreath of green pine with red berries and a red ribbon bow at the bottom, ${ISO}`],
  ["tree", "3:4", `A small chubby Christmas tree in a woven basket pot, decorated with a few round ornaments and a yellow star on top, ${ISO}`],
  ["gifts", "1:1", `A small stack of three wrapped Christmas gift boxes with ribbons (red, mint, cream), ${ISO}`],
  ["rug", "16:9", `A round fluffy knitted rug seen from the front at a low angle so it looks like a wide flat oval on the floor, cream with a red-and-green border stripe, ${ISO}`],
];

// 12/3 2차(근거 ../자료용/자료/2026-12-03-방꾸미기-2차.md): 진짜 집 벽지(벽 한 면 통째, 채도 낮게 — 캐릭터가 가장 진하게) · 바닥(위에서 본 이어지는 결, 원근은 CSS) · 빅체크 러그
const WALL = "An empty interior room wall seen perfectly straight on, flat front view, the wall fills the whole image edge to edge, no floor, no ceiling, no furniture, no objects, no people, no text. Soft even daylight, slightly muted low-saturation colors so a cute character standing in front will stand out. The wall:";
const FLOOR = "A seamless top-down texture of a wooden floor, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text. The floor:";
const SET2 = [
  ["wall-plaster", "3:2", `${WALL} smooth warm white plaster paint (#F0EEE9) with a very subtle cloudy hand-troweled texture, plain and calm like a modern Korean apartment living room.`],
  ["wall-tartan", "3:2", `${WALL} classic winter tartan plaid wallpaper in deep muted red (#8E2F33), forest green (#2F4A3A) and cream (#E9DFCC) with thin mustard gold lines (#C9A54A), medium-size checks, cozy mountain cabin feel, toned down.`],
  ["wall-gingham", "3:2", `${WALL} soft toned-down small gingham check wallpaper in cream (#EFE7DA), dusty rose (#C98A7E) and sage (#9DAF9A), gentle children's bedroom feel.`],
  ["wall-stripe", "3:2", `${WALL} vertical striped wallpaper (simple even stripes), warm off-white (#FAF6F0) background and muted Christmas red (#C8423F) stripes one third the width of the background stripes, neat and cute.`],
  ["wall-wainscot", "3:2", `${WALL} classic wainscoting: the bottom third is deep green (#3F5E4C) painted wooden panels with simple square molding, a cream (#F2EEE6) chair rail molding on top of the panels, and the upper two thirds is plain warm cream (#F3EBDD) paint.`],
  ["wall-nordic", "3:2", `${WALL} frosty Nordic winter wallpaper, pale icy blue (#E3EBF0) background with small white and soft blue (#9BB3C4) snowflake and Fair Isle motifs and a few tiny red (#B23A3A) accents, quiet and clean.`],
  ["floor-lightoak", "16:9", `${FLOOR} light white oak planks (#EDE3D3, grain #D9C8AE), long planks running left to right, Scandinavian bright and clean.`],
  ["floor-honeyoak", "16:9", `${FLOOR} warm honey medium oak planks (#C99D6E, grain #A97E52), long planks running left to right.`],
  ["floor-herringbone", "16:9", `${FLOOR} herringbone parquet in medium oak, alternating plank tones (#C8A27A and #B08A60).`],
  ["rug-check", "16:9", `A big red and white buffalo check rug (#C8423F and #F5EFE6) lying flat on the floor, rectangular with soft rounded corners and a little fringe, seen from the front at a low angle so it looks like a wide flat trapezoid. ${ISO}`],
];
// 12/3 3차(사용자: 그린 웨인스코팅이 제일 좋다 → 이런 느낌 여러 개, 물건·배경 더 잘): 3D 하나로. 웨인스코팅 = 아래 1/3 판넬 + 몰딩 + 위 벽
const WS = (panel, top) => `An empty interior room wall seen perfectly straight on, flat front view, fills the whole image edge to edge, no floor, no ceiling, no furniture, no objects, no text. Classic wainscoting: the bottom third is ${panel} with simple square raised molding frames, a cream chair rail molding along the top of the panels, and the upper two thirds is ${top}. Premium 3D animated film set, soft warm daylight, gently muted colors so a cute character in front stands out.`;
const PROP = "Premium 3D animated feature-film prop, soft rounded stylized shapes, rich but soft materials, warm soft light from the upper left, front view at eye level, centered with generous margin, isolated on a pure flat white background, no shadow on the background, no text, nothing else in the image.";
const SET3 = [
  ["ws-sage", "3:2", WS("soft sage green (#8FA58F) painted wooden panels", "plain warm cream paint (#F3EBDD) with a very subtle tiny dot pattern")],
  ["ws-navy", "3:2", WS("deep navy blue (#2E3E5C) painted wooden panels", "plain warm ivory paint (#F4EDE1)")],
  ["ws-burgundy", "3:2", WS("deep cranberry red (#7A2E35) painted wooden panels", "warm cream wallpaper (#F2E9DA) with tiny scattered gold dots")],
  ["ws-oak", "3:2", WS("natural light oak wood vertical beadboard panels", "soft muted green paint (#A8B8A0)")],
  ["ws-rose", "3:2", WS("warm cream (#EFE6D6) painted wooden panels", "dusty rose beige wallpaper (#E8D5CC) with a tiny ditsy flower pattern")],
  ["ws-frost", "3:2", WS("dusty blue (#8FA3B8) painted wooden panels", "soft white wallpaper with small pale blue snowflakes")],
  ["p-window", "1:1", `A cozy wall window with a white-painted wooden frame and four panes, showing a deep blue night sky with gently falling snow, a little snow on the outside sill, short red-and-cream check curtains tied to both sides. ${PROP}`],
  ["p-wreath", "1:1", `A lush round Christmas wreath of soft pine needles with red berries, small pinecones and a velvet red ribbon bow at the bottom, hanging from a short ribbon loop at the top. ${PROP}`],
  ["p-tree", "3:4", `A small cozy Christmas tree with lush soft pine branches, warm glowing fairy lights, round red, gold and cream ornaments and a golden star on top, standing in a woven rattan basket. ${PROP}`],
  ["p-gifts", "1:1", `A neat stack of three wrapped Christmas gift boxes of different sizes (red with cream ribbon, sage green with red ribbon, cream with gold ribbon), sitting on the floor. ${PROP}`],
  ["p-garland", "21:9", `A long horizontal string of warm glowing Christmas fairy lights with small round bulbs in warm white, red, green and gold, gently draped in two shallow swags, the ends slightly hooked. ${PROP}`],
  ["p-rug", "16:9", `A round chunky knitted rug in cream with a red and sage green border stripe, lying flat on the floor, seen from the front at a low angle so it looks like a wide flat oval. ${PROP}`],
];
const want = (process.argv[2] || "AB").split("");
const LIST = process.argv[3] === "set3" ? SET3 : process.argv[3] === "set2" ? SET2 : ITEMS;
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
let spent = 0;
fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });
await Promise.all(want.flatMap((s) => LIST.map(async ([name, ratio, desc]) => {
  const file = path.join(OUT, "raw", `${s}-${name}.png`);
  if (fs.existsSync(file)) return console.log("있음", s, name);
  const prompt = `${desc} Style: ${STYLE[s]}.`;
  try {
    const res = await ai.models.generateContent({ model: MODEL, contents: [{ role: "user", parts: [{ text: prompt }] }], config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: ratio, imageSize: "1K" } } });
    const img = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
    if (!img) return console.log("실패", s, name, res.candidates?.[0]?.finishReason || "");
    fs.writeFileSync(file, Buffer.from(img.inlineData.data, "base64")); spent += PRICE; console.log("저장", s, name);
  } catch (e) { console.log("오류", s, name, String(e.message).slice(0, 120)); }
})));
fs.appendFileSync(path.join(OUT, "비용.log"), `${new Date().toISOString().slice(0, 16)} room-art ${want.join("")} ${process.argv[3] || ""} → $${spent.toFixed(2)}\n`);
console.log("이번 비용 약", `$${spent.toFixed(2)}`);
