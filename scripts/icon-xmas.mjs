#!/usr/bin/env node
// 12월 크리스마스 앱 아이콘 시안(12/3, 사용자 요청): 지금 아이콘(public/icon-1024.png)을 견본으로 소품만 얹는다.
//   node scripts/icon-xmas.mjs   # 없는 것만 → 점검/크리스마스-아이콘/raw/*.png. 키 .env.local GEMINI_API_KEY(출력 안 함), 장당 $0.134
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
const OUT = path.join(ROOT, "..", "점검", "크리스마스-아이콘");
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const SAME = "This is an iPhone app icon (square, full bleed, no rounded corners drawn, no border). Keep EXACTLY the same glossy blue 3D paw print (same shape, same position, same size, same color #4A86E8-ish, same soft lighting) and the same soft white-grey gradient background, unless told otherwise. Keep it simple, clean and readable at small sizes. No text, no letters, no logos.";
const COMBO = "Combine three Christmas touches on the same blue paw: (1) a small cute red Santa hat with fluffy white brim and pom-pom, slightly tilted, worn on the top toe bean (upper-left small circle); (2) soft fluffy white snow caps on top of the other two toe beans and the top edge of the big pad; (3) a cozy knitted scarf wrapped once around the lower part of the big pad with two short ends hanging down.";
const JOBS = [
  ["e-combo", `${SAME} ${COMBO} Scarf colors red and green with one tiny gold bell. Background becomes a very light icy blue gradient with a few small soft white snowflake dots. Same glossy soft 3D style. Keep everything small and tidy so the paw stays the main shape.`],
  ["f-combo-blue", `${SAME} ${COMBO} Scarf colors white and soft sky blue (knitted stripes) with one tiny silver bell. Background becomes a light icy blue gradient with a few small soft white snowflake dots. Same glossy soft 3D style. Keep everything small and tidy so the paw stays the main shape.`],
  ["g-combo-light", `${SAME} ${COMBO} Scarf colors red and white stripes, thin. Keep the ORIGINAL soft white-grey background but add only a few tiny pale blue snowflake dots. Snow caps are small. Same glossy soft 3D style. Minimal and clean.`],
];
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const ref = { inlineData: { mimeType: "image/png", data: fs.readFileSync(path.join(ROOT, "public", "icon-1024.png")).toString("base64") } };
let spent = 0;
await Promise.all(JOBS.map(async ([name, prompt]) => {
  const file = path.join(OUT, "raw", `${name}.png`);
  if (fs.existsSync(file)) return console.log("있음", name);
  const res = await ai.models.generateContent({ model: "gemini-3-pro-image", contents: [{ role: "user", parts: [ref, { text: prompt }] }], config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } } });
  const img = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
  if (!img) return console.log("실패", name, res.candidates?.[0]?.finishReason || "");
  fs.writeFileSync(file, Buffer.from(img.inlineData.data, "base64")); spent += 0.134; console.log("저장", name);
}));
fs.appendFileSync(path.join(OUT, "비용.log"), `${new Date().toISOString().slice(0, 16)} icon-xmas → $${spent.toFixed(2)}\n`);
