// 크리스마스 옷 시안(12/3 사용자: "기본 캐릭터 모자·목도리 여러 개, 웃기고 귀엽게"): 기본 포메(앉은 그림, 초록 배경)에 옷만 입힘
// node scripts/outfit-art.mjs [id...] → 점검/캐릭터-시험/크리스마스-옷/<id>-green.png (Gemini 3 Pro Image 장당 $0.134, 키 .env.local)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { GoogleGenAI } from "@google/genai";
const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
const OUT = path.join(ROOT, "..", "점검", "캐릭터-시험", "크리스마스-옷");
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
// 옷에 초록이 있으면 파란 배경(BLUE) — 초록 배경이면 키잉 때 옷까지 지워짐(12/3 시험)
export const BLUE = new Set(["elf", "tree", "hanbok"]);
export const OUTFITS = {
  rudolph: "a brown plush reindeer-antler headband with two tiny jingle bells, and a round shiny bright-red clown nose on the tip of its nose",
  elf: "a floppy green-and-red striped elf hat with a little gold bell on the tip, pointy felt elf ears over its own ears, and a red collar with green zig-zag points",
  snowman: "a chunky white knitted beanie made to look like a snowman's face (tiny orange carrot nose and coal-dot eyes knitted on the front) and a cozy sky-blue knitted scarf",
  tree: "a hat shaped like a small decorated Christmas tree sitting on its head (green cone with tiny colorful baubles, tinsel and a gold star on top) and a sparkly gold tinsel scarf",
  ginger: "a gingerbread-cookie hood with white icing squiggles and two gumdrop buttons, and a red-and-white candy-cane striped scarf",
  sweater: "a funny ugly Christmas knitted sweater with a big reindeer face and snowflakes on the chest, and a matching red knit beanie with a huge white pom-pom",
  gift: "a giant shiny red ribbon bow on top of its head like a present, and a little gift tag hanging from a gold ribbon around its neck",
  beard: "a small red Santa hat tilted to one side and a huge fluffy white Santa beard and moustache that covers its chin and chest (the mouth stays closed underneath)",
  newyear: "a small shiny gold-and-cream striped party hat with a tiny fluffy white pom-pom on top, tilted to one side and held by a thin elastic band",
  hanbok: "a cute tiny traditional Korean hanbok jacket with rainbow saekdong striped sleeves and a pink ribbon tie on the chest, and a small black traditional Korean bokgeon hat",
  "hanbok-girl": "a cute tiny traditional Korean girl's hanbok for the new year: a short white jeogori jacket with saekdong striped sleeves in red, yellow, blue, pink and white only (absolutely no green anywhere) and a pink goreum ribbon tie on the chest, a full flowing deep red chima skirt, and a small black jobawi winter headband with a little red tassel",
  "hanbok-boy": "a cute tiny traditional Korean boy's hanbok for the new year: a jeogori jacket with saekdong striped sleeves in red, yellow, blue, pink and white only (absolutely no green anywhere), a navy blue jokki vest over it with a small gold button, and a small black bokgeon hat with ribbon ties",
  bear: "a fluffy white polar-bear hood with two round bear ears and a cozy red knitted scarf with white snowflakes",
};
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
fs.mkdirSync(OUT, { recursive: true });
const base = path.join(OUT, "_base-green.png");
if (!fs.existsSync(base)) execFileSync(`${process.env.HOME}/.venvs/whisper/bin/python`, ["-I", "-c", `
import sys; from PIL import Image
im=Image.open(sys.argv[1]).convert("RGBA").resize((960,960), Image.LANCZOS); bg=Image.new("RGBA",im.size,(0,255,0,255)); bg.alpha_composite(im); bg.convert("RGB").save(sys.argv[2])`, path.join(ROOT, "public/avatar/pomeranian/idle.png"), base]);
// node scripts/outfit-art.mjs [sit|lie] [id...] — sit = 앉은 그림(기본 포메에 옷), lie = 그 그림으로 엎드린 자세(고민 중 영상용) → <id>-lie.png
const LIE = "lying flat on its belly facing the camera, head LOW with the chin resting directly on top of both front paws, eyes looking up at the viewer, body low and relaxed like a resting puppy";
// lie2 = 잘 된 산타 엎드린 그림에서 옷만 바꿔 입힘(앉은 그림에서 자세를 바꾸면 강아지가 둘 그려지는 일이 있었음)
const LIE_SANTA = path.join(OUT, "..", "크리스마스-영상시험", "pom-santa-lie-green.png");
const args = process.argv.slice(2); const mode = ["sit", "lie", "lie2"].includes(args[0]) ? args.shift() : "sit";
const ids = args.length ? args : Object.keys(OUTFITS);
const bg = (id) => (BLUE.has(id) ? "flat pure bright blue (#0000FF)" : "flat pure bright green (#00FF00)");
const one = async (id) => {
  const src = mode === "lie" ? path.join(OUT, `${id}-green.png`) : mode === "lie2" ? LIE_SANTA : base;
  const text = mode === "lie2"
    ? `Redraw this exact image with ONE change: remove the Santa hat and the striped scarf, and instead the puppy wears ${OUTFITS[id]}. Exactly ONE puppy. Keep the dog's face, eyes, fur, colors, lying pose with the chin on its paws, size, position and 3D animated art style exactly the same. Background: ${bg(id)}, completely uniform. Square image, no text, nothing else.`
    : mode === "lie"
    ? `This is a 3D animated puppy character wearing a Christmas outfit. Draw the SAME character (identical face, eyes, fur, colors and the exact same outfit: ${OUTFITS[id]}) in a new pose: ${LIE}. The outfit stays on and fits the new pose naturally. Same 3D animated art style and lighting. Background: ${bg(id)}, completely uniform, nothing else in the picture. Square image, character centered, no text.`
    : `Redraw this exact image with ONE change: the puppy now wears ${OUTFITS[id]}. It is a cute, funny seasonal outfit that fits naturally and snugly on the dog. Keep the dog's face, eyes, fur, colors, pose, size, position and 3D animated art style exactly the same, mouth exactly as it is. Replace the background with a ${bg(id)} background, completely uniform. Square image, no text, nothing else.`;
  for (let t = 0; t < 3; t++) {
    try {
      const r = await ai.models.generateContent({ model: "gemini-3-pro-image", contents: [{ role: "user", parts: [{ inlineData: { mimeType: "image/png", data: fs.readFileSync(src).toString("base64") } }, { text }] }] });
      const img = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
      if (!img) throw new Error("그림 없음");
      fs.writeFileSync(path.join(OUT, `${id}-${mode === "sit" ? "green" : "lie"}.png`), Buffer.from(img, "base64")); console.log("저장", mode, id); return;
    } catch (e) { console.log(id, "다시", String(e.message).slice(0, 80)); if (/402|prepay/.test(e.message)) throw e; await new Promise((ok) => setTimeout(ok, 8000)); }
  }
};
await Promise.all(ids.map(one));
console.log(`비용 약 $${(ids.length * 0.134).toFixed(2)}`);
