#!/usr/bin/env node
// 12/3 우리 아이 캐릭터 3D 품질 시험(사용자: "기본 캐릭터·black처럼 귀엽게, 내 강아지 건 좀 구려"):
// 사진 + 그림체 견본 2장(기본 포메·검은 믹스견 — 서로 다른 견종이라 견종은 안 따라감) → 후보 4장.
//   node scripts/char-sheet-v2.mjs <점검/캐릭터-시험/이름>   → <이름>/out/3d-v2/cand-N.png
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { retryBusy } from "../server/character.js";

const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
export const STYLE_3D_V2 = "a premium 3D animated feature-film puppy character with exactly the same look and finish as the FIRST style reference: adorable baby-like proportions with a big round head about as large as the body, very large round glossy dark eyes (as large as in the first reference) with big bright catch-lights and a sweet innocent expression, a tiny button nose, a small happy closed-mouth smile with soft round cheeks, small chubby body and short stubby legs, fur that is SMOOTH, SOFT and NEAT like the first reference, with gentle rounded volume and soft fuzzy edges (never spiky, messy, scraggly or wild, no hard carved clumps, no realistic strands, not a plush toy), warm soft studio lighting, plain very light blue-white background, a soft contact shadow under the paws, no text, no props, exactly ONE dog, full body sitting facing the camera, centered and filling about 80% of the image height";
const IDENTITY = "The first photos are all the SAME real dog. Keep this exact dog's identity: breed, size impression, body shape, ear shape and set, eye color, muzzle (including any grey hairs), and the coat colors and markings EXACTLY as in the photos. If the photos show a solid single-color coat, draw a solid single-color coat — do NOT invent markings, eyebrows, tan points or patches that are not in the photos. Do not change the breed. Do not add collars, leashes, bows, hair clips, clothes or props even if the photos have them.";
const dir = path.resolve(process.argv[2]);
const inDir = path.join(dir, "out", "_in");
const photos = fs.readdirSync(fs.existsSync(inDir) ? inDir : dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).slice(0, 4).map((f) => path.join(fs.existsSync(inDir) ? inDir : dir, f));
const refs = [path.join(ROOT, "public/avatar/pomeranian/idle.png"), path.join(ROOT, "public/character/presets/black/poster.png")];
const part = (f) => ({ inlineData: { mimeType: f.endsWith(".png") ? "image/png" : "image/jpeg", data: fs.readFileSync(f).toString("base64") } });
const prompt = `${IDENTITY}\n\nThe last ${refs.length} images are STYLE references only (different dogs — NOT this dog): copy only their rendering style, cuteness, proportions, eye style, fur treatment, lighting and background, never their breed, coat colors or markings.\n\nDraw this dog as a character in that style: ${STYLE_3D_V2}. One character only, square image.`;
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const out = path.join(dir, "out", process.env.OUT || "3d-v2"); fs.mkdirSync(out, { recursive: true });
console.log(`사진 ${photos.length}장 · 견본 ${refs.length}장`);
await Promise.all([1, 2, 3, 4].map(async (i) => {
  const res = await retryBusy(() => ai.models.generateContent({ model: "gemini-3-pro-image", contents: [{ role: "user", parts: [...photos.map(part), ...refs.map(part), { text: prompt + (i > 1 ? ` Variation ${i}: a slightly different but equally faithful interpretation.` : "") }] }], config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } } }), [20_000, 60_000]);
  const img = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
  if (img) { fs.writeFileSync(path.join(out, `cand-${i}.png`), Buffer.from(img.inlineData.data, "base64")); console.log("저장", i); } else console.log("실패", i, res.candidates?.[0]?.finishReason);
}));
fs.appendFileSync(path.join(ROOT, "..", "점검", "캐릭터-시험", "비용.log"), `${new Date().toISOString().slice(0, 16)} char-sheet-v2 ${path.basename(dir)} → 약 $0.54\n`);
