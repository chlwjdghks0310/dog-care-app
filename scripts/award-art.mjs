#!/usr/bin/env node
// 상장함 그림(12/2, 점검/2026-12-02-상장함-도장-작업계획.md 2-1): 11/27 크레파스 리본(seal-orange)을 견본으로 단계별 재질 + 기념일 소품.
//   node scripts/award-art.mjs            # 없는 것만 그림 → 점검/상장함-그림/raw/*.png (흰 배경)
// 그 뒤 점검/도구 투명화·축소는 award-art-pack.py. 키는 .env.local GEMINI_API_KEY(출력하지 않음). 장당 $0.134 → 점검/상장함-그림/비용.log
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
const OUT = path.join(ROOT, "..", "점검", "상장함-그림");
const REF = path.join(ROOT, "..", "점검", "시안-그림-2026-11-27", "seal-orange.png");
const MODEL = "gemini-3-pro-image";
const PRICE = 0.134;

for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (!process.env.GEMINI_API_KEY) throw new Error(".env.local에 GEMINI_API_KEY가 없어요");

const SAME = "Keep EXACTLY the same rosette ribbon award shape, proportions, outline style (thin dark brown hand-drawn line), size and centered composition as the reference. The round cream center stays EMPTY (no text, no icon). Pure white background, nothing else in the image, no text anywhere.";
const JOBS = [
  ["tier2-paper", `${SAME} Change only the material: the scalloped rosette and both ribbon tails are made of layered cut COLORED PAPER (sky blue), with visible slightly uneven paper-cut edges and a soft paper shadow between two layers, like a handmade paper craft sticker. Still hand-drawn crayon outline feel.`],
  ["tier3-glitter", `${SAME} Change only the material: the scalloped rosette and both ribbon tails are lilac purple with sparkling GLITTER texture (tiny white and silver dots), like a glitter sticker, still drawn in a soft hand-drawn crayon illustration style. No glowing light rays.`],
  ["tier4-gold", `${SAME} Change only the material: the scalloped rosette and both ribbon tails are warm butter yellow crayon with a shiny GOLD FOIL edge along the scallops and ribbon edges (thin metallic gold border with a couple of small highlight marks), like a gold-foil sticker in a children's picture book. Keep it soft and cute, not realistic metal.`],
  ["tier0-sketch", `${SAME} Draw it as an unfinished PENCIL SKETCH only: light grey graphite pencil lines, no color fill at all, a few faint construction strokes, like a drawing that is still in progress.`],
  ["prop-crown", "A small cute golden paper crown with three rounded points and tiny colored dots, drawn in soft hand-drawn colored-pencil/crayon children's picture book style with a thin dark brown outline, slightly tilted, front view, isolated on pure white background, no text, nothing else."],
  ["prop-hat", "A small cute striped party cone hat (orange, sky blue and yellow stripes) with a little pom-pom on top, drawn in soft hand-drawn colored-pencil/crayon children's picture book style with a thin dark brown outline, slightly tilted, isolated on pure white background, no text, nothing else."],
];

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const ref = { inlineData: { mimeType: "image/png", data: fs.readFileSync(REF).toString("base64") } };
let spent = 0;
fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });
for (const [name, prompt] of JOBS) {
  const file = path.join(OUT, "raw", `${name}.png`);
  if (fs.existsSync(file)) { console.log("있음", name); continue; }
  const parts = name.startsWith("tier") ? [ref, { text: prompt }] : [{ text: prompt }];
  const res = await ai.models.generateContent({ model: MODEL, contents: [{ role: "user", parts }], config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } } });
  const img = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
  if (!img) { console.log("실패", name, res.candidates?.[0]?.finishReason || ""); continue; }
  fs.writeFileSync(file, Buffer.from(img.inlineData.data, "base64")); spent += PRICE; console.log("저장", name);
}
fs.appendFileSync(path.join(OUT, "비용.log"), `${new Date().toISOString().slice(0, 16)} award-art → $${spent.toFixed(2)}\n`);
console.log("이번 비용 약", `$${spent.toFixed(2)}`);
