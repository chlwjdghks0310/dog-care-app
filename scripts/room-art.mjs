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

const want = (process.argv[2] || "AB").split("");
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
let spent = 0;
fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });
await Promise.all(want.flatMap((s) => ITEMS.map(async ([name, ratio, desc]) => {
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
fs.appendFileSync(path.join(OUT, "비용.log"), `${new Date().toISOString().slice(0, 16)} room-art ${want.join("")} → $${spent.toFixed(2)}\n`);
console.log("이번 비용 약", `$${spent.toFixed(2)}`);
