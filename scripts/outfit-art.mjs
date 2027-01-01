// 크리스마스 옷 시안(12/3 사용자: "기본 캐릭터 모자·목도리 여러 개, 웃기고 귀엽게"): 기본 포메(앉은 그림, 초록 배경)에 옷만 입힘
// node scripts/outfit-art.mjs [id...] → 점검/캐릭터-시험/크리스마스-옷/<id>-green.png (Gemini 3 Pro Image 장당 $0.134, 키 .env.local)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { GoogleGenAI } from "@google/genai";
const ROOT = path.resolve(decodeURIComponent(new URL("..", import.meta.url).pathname));
const OUT = process.env.OUTDIR || path.join(ROOT, "..", "점검", "캐릭터-시험", "크리스마스-옷"); // 12/9 새해·설날 시안은 OUTDIR=점검/캐릭터-시험/새해-옷
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
// 옷에 초록이 있으면 파란 배경(BLUE) — 초록 배경이면 키잉 때 옷까지 지워짐(12/3 시험)
export const BLUE = new Set(["elf", "tree", "hanbok", "seol-girl-kkachi", "seol-girl-gulle", "seol-boy-hogeon", "seol-boy-gat"]);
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
  // 12/9 사용자 "1월 1일 한복 스타일 여러 가지": 여자 5 · 남자 5 (모두 초록 없이 → 초록 배경)
  "hb-girl-daenggi": "a cute tiny Korean girl's hanbok: a soft pink jeogori jacket with a red goreum ribbon, a full deep red chima skirt, and a long red daenggi hair ribbon with a small gold flower pattern tied at the back of the head (absolutely no green anywhere)",
  "hb-girl-ayam": "a cute tiny Korean girl's winter hanbok: a bright yellow jeogori jacket with red cuffs and a full red chima skirt with a gold-leaf hem, and a black ayam winter hood with a red silk tassel ribbon hanging down the back (absolutely no green anywhere)",
  "hb-girl-sky": "a cute tiny Korean girl's pastel hanbok: a sky blue jeogori jacket with a white collar and a pink goreum ribbon, a soft pink chima skirt, and a small baessi daenggi hairpin ornament on the forehead (absolutely no green anywhere)",
  "hb-girl-fur": "a cute tiny Korean girl's winter hanbok: a saekdong striped jeogori in red, yellow, blue, pink and white, a fluffy white fur-trimmed red baeja vest over it, and a navy chima skirt (absolutely no green anywhere)",
  "hb-girl-hwagwan": "a cute tiny Korean princess-style hanbok: a purple dangui jacket with gold-leaf phoenix patterns, a deep red chima skirt, and a small sparkly hwagwan flower crown with tiny dangling ornaments (absolutely no green anywhere)",
  "hb-boy-durumagi": "a cute tiny Korean boy's hanbok: a navy blue durumagi long coat with a white collar and a light blue jeogori underneath, and a small black bokgeon hat with ribbon ties (absolutely no green anywhere)",
  "hb-boy-magoja": "a cute tiny Korean boy's winter hanbok: a warm brown silk magoja jacket with round amber buttons over a sky blue jeogori, and a black fur-lined nambawi winter cap with a red tassel on top (absolutely no green anywhere)",
  "hb-boy-jeonbok": "a cute tiny Korean boy's hanbok: a deep red sleeveless jeonbok vest with a black waist sash over a white jeogori, and a small black bokgeon hat (absolutely no green anywhere)",
  "hb-boy-saekdong": "a cute tiny Korean boy's new year hanbok: a saekdong striped jeogori in red, yellow, blue, pink and white, gray-blue baji pants, a golden yellow jokki vest with a gold button, and a black bokgeon hat (absolutely no green anywhere)",
  "hb-boy-scholar": "a cute tiny Korean little-scholar hanbok: a light gray-blue durumagi coat with a dark navy belt cord, and a small black jeongjagwan scholar hat (stepped mesh horsehair cap) (absolutely no green anywhere)",
  "hb-king": "a cute tiny Joseon king's royal outfit: a deep red gonryongpo dragon robe with a round gold embroidered dragon badge on the chest, a black jade belt, and a small black ikseongwan king's hat with two little upright rounded wings at the back (absolutely no green anywhere)",
  "hb-queen": "a cute tiny Joseon queen's royal ceremonial outfit: a deep navy blue jeogui robe covered with small gold pheasant and circle patterns, a red and gold embroidered belt, and an elegant gold royal hair ornament with tiny trembling jade-white and red jewels (tteoljam) on top of the head (absolutely no green anywhere)",
  // 새해(1/1, 2027 정미년 = 양띠)·설날 시안(12/9 사용자: "새해 캐릭터 옷 몇 개, 설날 것, 여성·남성 나눠도 돼")
  "ny-sheep": "a fluffy cream-white sheep hood for the Year of the Sheep: soft curly wool texture, two small curled beige horns on the sides and little floppy sheep ears, tied under the chin with a tiny red ribbon",
  "ny-party": "a shiny gold sequin party hat with a fluffy white pom-pom tilted on its head, a big sparkly gold bow tie, and a few colorful confetti pieces stuck in its fur",
  "ny-sunrise": "a cozy knitted beanie in warm sunrise colors (orange, coral and yellow stripes) with a big pom-pom, and a matching chunky knitted scarf",
  "seol-girl-gulle": "a traditional Korean girl's gulle for Seollal: a small soft padded silk bonnet that sits snugly on the head with a fully CLOSED rounded top (not open, not hollow, no hole), red, yellow, pink and blue silk panels with delicate gold patterns and one small tassel, the dog's two fluffy pointed ears come out through the bonnet and stay fully visible, plus a long-sleeved pink silk jeogori jacket covering both front legs down to the wrists with a red goreum ribbon. Every part of the outfit is rendered as real soft fabric in the same soft 3D animated-film style, lighting and detail as the dog: no black outlines, no ink lines, not a flat 2D cartoon",
  "seol-girl-kkachi": "a traditional Korean children's kkachi durumagi coat for Seollal (magpie New Year coat) with bright rainbow saekdong striped sleeves in red, yellow, green, pink and blue, a purple-pink body and a gold ribbon tie, plus a little red jobawi headband. The coat is rendered in the same soft 3D animated-film style and fabric detail as the dog, not a flat 2D cartoon",
  "seol-girl-pouch": "a pastel pink and lavender hanbok jeogori with a soft yellow chima skirt, a small flower hairpin (dwikkoji) behind one ear, and a round red silk bokjumeoni lucky pouch with gold embroidery hanging from its neck",
  "seol-boy-hogeon": "a traditional Korean boy's hogeon tiger hood for Seollal (soft black silk hood with an embroidered orange tiger face on the forehead, little round plush tiger ears and colorful embroidered trim), and a blue kkachi durumagi coat with rainbow saekdong striped sleeves in red, yellow, green, pink and blue. Every part of the outfit is rendered as real soft fabric in the same soft 3D animated-film style, lighting and detail as the dog: no black outlines, no ink lines, not a flat 2D cartoon",
  "seol-boy-gat": "a tiny traditional Korean black gat hat (wide brim, horsehair, tied with a black string under the chin) like a little seonbi scholar, and a flowing white durumagi overcoat with a light blue ribbon tie",
  "seol-boy-jeonbok": "a traditional Korean boy's navy-blue jeonbok long vest with gold trim over a light sky-blue jeogori, a black bokgeon hat, and a round red bokjumeoni lucky pouch hanging from its neck",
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
