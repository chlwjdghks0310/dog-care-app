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
// 12/4 밤 4차(사용자: 소품·가구·벽지·바닥 더, 강아지 집·배변패드 같은 강아지 물건, 자리 정해서 겹치지 않게): 자리별 기본 세트 — 크기는 작은 강아지(앉은 키 25cm쯤) 옆에 있을 때 실제 비율
const FLAT = "seen from the front at a low angle (about 20 degrees above the floor) so its top looks like a wide flat shape lying on the floor";
const SET4 = [
  ["d-house", "1:1", `A cute small wooden dog house for a tiny indoor dog, cream painted walls with a soft sage green pitched roof, a round arched doorway showing a fluffy cushion inside, a tiny bone-shaped sign without letters above the door. ${PROP}`],
  ["d-cushion", "16:9", `A round fluffy donut dog bed cushion in warm cream with a soft raised rim, ${FLAT}, wide oval shape. ${PROP}`],
  ["d-pad", "16:9", `A dog pee pad training tray: a clean white quilted absorbent pad with a soft light-blue center lying in a shallow light gray plastic tray with rounded corners, neat and tidy, ${FLAT}. ${PROP}`],
  ["d-bowls", "16:9", `A small low wooden stand holding two round ceramic dog bowls side by side, one with brown kibble and one with water, ${FLAT}. ${PROP}`],
  ["d-toys", "1:1", `A small round woven basket full of dog toys: a knotted rope toy, a tennis ball, a plush bone and a yellow rubber duck peeking out. ${PROP}`],
  ["d-leash", "4:3", `A small wooden wall rack with three round pegs, a red dog leash and a tiny red harness hanging from it, hanging on the wall. ${PROP}`],
  ["d-frame", "1:1", `A small wooden picture frame hanging on the wall from a short cord, the picture inside is a simple cute paw print stamp on cream paper, no letters. ${PROP}`],
  ["d-fence", "16:9", `A low white wooden indoor pet fence panel with rounded picket tops, short and wide, standing on the floor, front view. ${PROP}`],
  ["f-plant", "3:4", `A lush monstera plant in a round matte terracotta pot standing on the floor. ${PROP}`],
  ["f-lamp", "9:16", `A tall slim floor lamp with a warm glowing round linen shade and a thin brass stand. ${PROP}`],
  ["f-shelf", "16:9", `A floating wooden wall shelf holding a few small books, a tiny potted succulent and a small ceramic dog figurine, hanging on the wall. ${PROP}`],
  ["f-pendant", "1:1", `A hanging pendant ceiling lamp with a warm glowing dome shade in soft cream, on a short cord coming from the top edge. ${PROP}`],
  ["f-bunting", "21:9", `A long horizontal string of small triangle fabric pennant flags in soft pastel colors (cream, sage, dusty pink, butter yellow), gently draped in one shallow swag. ${PROP}`],
  ["fl-checker", "16:9", "A seamless top-down texture of a floor of large square ceramic tiles in a soft checkerboard of warm cream (#EFE6D6) and muted sage green (#A9B9A1), thin light grout lines, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
  ["fl-terrazzo", "16:9", "A seamless top-down texture of a warm light terrazzo floor, off-white with small soft chips of terracotta, sage and gray, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
  ["fl-carpet", "16:9", "A seamless top-down texture of a soft plush wall-to-wall carpet in warm light gray beige, fine fuzzy texture, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
  ["w-paw", "3:2", "An empty interior room wall seen perfectly straight on, flat front view, fills the whole image edge to edge, no floor, no furniture, no objects, no text. Cute wallpaper: warm cream (#F3EBDD) background with small scattered soft brown paw prints and tiny bones, evenly spaced, muted low saturation. Premium 3D animated feature-film set, soft even daylight."],
];
// 12/4 밤 5차(자료용 2026-12-04-방꾸미기-배치-확장.md: 오늘의집 강아지 검색어 집·밥그릇·계단·매트·방석·울타리·옷장 / 배변패드는 '화장실 코너'로, 민트색·깨끗하게)
// REFS=d-house,d-bowls,f-plant 처럼 이미 만든 그림을 참고로 같이 넣어 한 세트처럼(시점·빛·재질)
const SET5 = [
  ["d-stairs", "1:1", `A small three-step pet stairs for a tiny dog, soft cream fabric-covered steps with a light wooden frame, side view slightly from the front so the steps go up to the right. ${PROP}`],
  ["d-potty", "16:9", `A tidy dog potty corner: a short low white wooden picket fence curving around a clean soft mint-green pee pad with a tiny faint paw print pattern, a small round potted plant beside it, ${FLAT}. Clean and cute, nothing dirty. ${PROP}`],
  ["d-closet", "3:4", `A small cute wooden dog wardrobe cabinet for tiny dog clothes, cream with sage green doors slightly open showing tiny hangers with little dog sweaters, small round knobs. ${PROP}`],
  ["f-sofa", "16:9", `A cozy compact two-seat sofa in soft oatmeal boucle fabric with rounded arms, two small cushions (sage and dusty pink), short wooden legs. ${PROP}`],
  ["f-bookshelf", "3:4", `A small tall light oak bookshelf with three shelves holding colorful books, a small plant, a framed photo of a cute dog and a few small boxes. ${PROP}`],
  ["f-clock", "1:1", `A round simple wall clock with a light wooden rim, cream face, small dots instead of numbers, cute paw-shaped hands, hanging on the wall. ${PROP}`],
  ["fl-mat", "16:9", "A seamless top-down texture of a soft anti-slip pet play mat floor covering the whole floor: large rounded square foam puzzle mat tiles in soft cream and pale warm gray, gently interlocking edges, subtle soft surface texture, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
];
// 12/4 밤 사용자 "추천대로" — 물 급수기·둥근 거울·아치 창문·강아지 텐트
const SET6 = [
  ["d-water", "1:1", `A small cute pet water fountain for a tiny dog: a round cream ceramic base with a gentle little stream of clear water flowing into a shallow bowl, soft sage accent ring, ${FLAT}. ${PROP}`],
  ["f-mirror", "1:1", `A round wall mirror with a soft light wooden rim and a thin rope hanger, the glass shows only a soft pale reflection gradient with no objects, hanging on the wall. ${PROP}`],
  ["f-arch", "3:4", `A tall arched window with a cream wooden frame and muntins, soft blue sky with a few white clouds outside, a small sage green plant pot on the sill, seen straight from the front as if set into the wall. ${PROP}`],
  ["d-tent", "1:1", `A cute small teepee tent for a dog in cream canvas with a sage green triangle bunting pattern, wooden poles crossing at the top, a fluffy round cushion visible inside the open door. ${PROP}`],
];
// 12/5 사용자: 첫날·새 사용자 방 = 서리 블루 느낌 그대로, 눈만 빼고 '멍케어 메인 테마'(앱 파랑 #3676C6·연하늘 #F0F6FF·크림) — REFS=ws-frost 로 판넬·몰딩·빛을 그대로 두고 위 벽지만 바꾼다
const KEEP = "Recreate the reference wall image exactly: same dusty blue painted wainscoting panels, same cream chair rail molding at the same height, same camera, lighting and 3D material quality. The ONLY change is the upper wallpaper, which must have no snowflakes at all:";
const SET7 = [
  ["ws-mc-plain", "3:2", `${KEEP} smooth soft warm white paint (#F7F4EE) with a barely visible hand-troweled texture, calm and bright.`],
  ["ws-mc-dot", "3:2", `${KEEP} very pale sky blue wallpaper (#EAF2FC) with small evenly spaced soft white polka dots, light and airy.`],
  ["ws-mc-paw", "3:2", `${KEEP} warm white wallpaper (#F8F5EF) with small, sparse, evenly spaced pale blue (#B9CCE6) dog paw print motifs, subtle and cute, not busy.`],
  ["ws-mc-stripe", "3:2", `${KEEP} soft vertical stripe wallpaper: warm white (#F8F5EF) and very pale blue (#DDE8F6) stripes of equal width, gentle and clean.`],
];
// 12/5 사용자: 줄무늬를 기본 벽으로, 색만 바꿔 몇 개 더 기본으로 — REFS=ws-mc-stripe 로 같은 판넬·줄 폭·빛, 색만 바꾼다
const RECOLOR = "Recreate the reference wall image exactly: same wainscoting panel shapes, same chair rail molding at the same height, same equal-width vertical stripes, same camera, lighting and 3D material quality. Change ONLY the colors:";
const SET8 = [
  ["ws-mc-stripe-mint", "3:2", `${RECOLOR} the lower panels are soft muted mint green (#8DB7A9), the stripes are warm white (#F8F5EF) and very pale mint (#DCEFE7). Fresh and calm.`],
  ["ws-mc-stripe-peach", "3:2", `${RECOLOR} the lower panels are soft muted apricot peach (#D9A285), the stripes are warm white (#F8F5EF) and very pale peach (#FBE5D7). Warm and cozy.`],
  ["ws-mc-stripe-lilac", "3:2", `${RECOLOR} the lower panels are soft muted lavender (#A39BC6), the stripes are warm white (#F8F5EF) and very pale lavender (#E9E5F6). Gentle and dreamy.`],
];
// 12/7 밤 1월 시안(자료용 2026-12-07-꾸미기-운영-벤치마크.md: 크리스마스 → '겨울 집' → 설) — 벽은 REFS=ws-mc-stripe(같은 판넬·몰딩 높이), 소품은 REFS=p-window,d-toys,f-plant(같은 3D 결)
const SET9 = [
  ["ws-winter-oak", "3:2", `${RECOLOR} the lower panels are warm natural honey oak wood with visible soft grain, the upper wall is plain warm white plaster (#F6F1E8) with a barely visible hand-troweled texture instead of stripes. Cozy winter cabin, warm and calm.`],
  ["ws-winter-mitten", "3:2", `${RECOLOR} the lower panels are soft oatmeal cream (#E6DCCB), the upper wall is warm white wallpaper (#F8F4EC) with small, sparse, evenly spaced knitted mitten and tiny snowflake motifs in muted brick red (#C26A5A) and pale blue (#AFC3D6), subtle, not busy.`],
];
const SET10 = [
  ["j-window", "3:4", `A tall arched window with a cream wooden frame and muntins, a bright soft white snowy day outside with gently falling snowflakes and snow-covered pine tree tops, a little snow piled on the outside sill, seen straight from the front as if set into the wall. ${PROP}`],
  ["j-rug", "16:9", `A round chunky cable-knit rug in warm oatmeal cream, lying flat on the floor, ${FLAT}, wide oval shape. ${PROP}`],
  ["j-heater", "3:4", `A cute small retro round oil heater in soft cream with a warm orange glowing window, a little enamel kettle sitting on top with a wisp of steam. ${PROP}`],
  ["j-tangerine", "16:9", `A small round woven basket full of bright Korean tangerines with a few green leaves, sitting on the floor. ${PROP}`],
  ["j-blanket", "1:1", `A round woven basket holding neatly rolled cozy knit blankets in cream, sage and dusty pink, sitting on the floor. ${PROP}`],
  ["j-snowman", "3:4", `A cute plush snowman toy with a knitted red scarf, button eyes and a felt carrot nose, sitting on the floor. ${PROP}`],
  ["j-hooks", "4:3", `A small wooden wall rack with three round pegs holding a red knit beanie with a pom-pom, a cream knit scarf and a pair of tiny dog mittens, hanging on the wall. ${PROP}`],
  ["j-sunrise", "1:1", `A small wooden picture frame hanging on the wall from a short cord, the picture inside is a simple soft painting of a big orange new year sunrise over a calm sea, no letters. ${PROP}`],
  ["s-pouch", "1:1", `A traditional Korean wall hanging: three small silk lucky pouches (bokjumeoni) in pink, jade green and yellow with knotted cords, hanging together from a short red braided cord on the wall, no letters. ${PROP}`],
  ["s-soban", "16:9", `A small low round traditional Korean wooden tray table (soban) with a white bowl of rice cake soup (tteokguk) and a tiny dish beside it, sitting on the floor. ${PROP}`],
  ["s-kite", "1:1", `A traditional Korean rectangular shield kite (bangpaeyeon) with a round hole in the center and simple colored corner patches, hanging on the wall with a little tail ribbon, no letters. ${PROP}`],
];
const want = (process.argv[2] || "AB").split("");
// 12/7 벽지 조사(../자료용/자료/2026-12-07-벽지-설이벤트.md 4장) 1~2월 벽 후보 6 — REFS=ws-winter-oak
const RECOLOR2 = "Recreate the reference wall image exactly: same wainscoting panel shapes on the lower third, same chair rail molding at the same height, same baseboard, same camera, lighting and 3D material quality. Change ONLY the colors and surface:";
const SET11 = [
  ["ws-w1-oak", "3:2", `${RECOLOR2} the lower panels are lighter honey oak wood (#DDB07A) with soft grain, the chair rail cap molding is painted warm cream (#F6EFE2), the upper wall is plain cream plaster (#F0EEE9) with a barely visible hand-troweled texture.`],
  ["ws-w2-cream", "3:2", `${RECOLOR2} the lower panels and molding are painted soft cream (#EFE6D6) with gentle shadows in the square moldings (#D9CDB8), the baseboard is natural oak (#C9935A), the upper wall is plain warm white (#F3ECE1).`],
  ["ws-w3-celery", "3:2", `${RECOLOR2} the lower panels are natural honey oak wood (#D09756), the molding is cream, the upper wall is flat matte celery green paint (#E0DDBD), plain.`],
  ["ws-w4-forest", "3:2", `${RECOLOR2} the lower panels and molding are painted deep muted green (#64806C), the cap molding is natural oak, the upper wall is plain cream (#F0EEE9).`],
  ["ws-w5-gingham", "3:2", `${RECOLOR2} the lower panels are painted soft cream, the molding is natural oak, the upper wall is wallpaper with a very small subtle gingham check (#E3D6C2 lines on #F3ECE1, low contrast, about 1cm squares), calm and not busy.`],
  ["ws-w6-rose", "3:2", `${RECOLOR2} the lower panels are painted soft cream, the molding is natural oak, the upper wall is flat matte dusty rose earth paint (#E8D3CC), plain.`],
];
// 12/7 1월 세트 추가 7(사용자 "추천대로": 20개 안팎) — REFS=p-window,d-toys,f-plant
const SET12 = [
  ["j-mobile", "3:4", `A gentle hanging mobile of soft white felt snowflakes and little wooden stars on thin threads from a small wooden ring, seen from the front. ${PROP}`],
  ["j-yarn", "1:1", `A small round woven basket full of chunky yarn balls in cream, sage green and dusty rose with two wooden knitting needles poking out, sitting on the floor. ${PROP}`],
  ["j-cocoa", "16:9", `A small round wooden tray on the floor with two cozy mugs of hot cocoa topped with little marshmallows and a wisp of steam, and a tiny plate of cookies. ${PROP}`],
  ["j-firewood", "1:1", `A round woven basket stacked with neat split birch logs and a few pine cones, sitting on the floor. ${PROP}`],
  ["j-sled", "4:3", `A small classic wooden sled with red runners and a folded plaid blanket on top, standing on the floor seen from a slight front angle. ${PROP}`],
  ["j-calendar", "3:4", `A small cute paper wall calendar hanging from a nail on a short cord, the page shows a simple drawing of a rising sun and a tiny snowflake, no letters, no numbers. ${PROP}`],
  ["j-boots", "1:1", `A pair of small cozy knitted winter boots with fluffy cream cuffs standing side by side on the floor, tiny and cute. ${PROP}`],
];
// 12/11 카펫 바닥 다시(예전 것은 털이 굵어 원근으로 눌리면 회색 자갈처럼 보였음): 결이 아주 고운 짧은 털·결 대비 낮게, 무늬는 크고 부드럽게
const SET13 = [
  ["fl-carpet2", "16:9", "A seamless top-down texture of a smooth low-pile wall-to-wall carpet in warm soft oatmeal beige (#E3D6C3), very fine and very low-contrast velvety texture with almost no visible grain, no loops, no shaggy fibers, no speckles, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
  ["fl-carpet3", "16:9", "A seamless top-down texture of a soft wool carpet in warm cream beige (#E6DACA) with a large faint tone-on-tone diamond lattice pattern woven into it (pattern lines slightly lighter, very subtle), the fiber texture itself very fine and smooth with no speckles, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
  ["fl-carpet4", "16:9", "A seamless top-down texture of a soft sisal-look flat-weave wool carpet in warm light sand beige (#DCCDB6), a fine regular even weave of thin parallel rows, low contrast, no speckles, no shaggy fibers, viewed from directly above, fills the whole image edge to edge, evenly lit, no objects, no shadows, no text."],
];
const LIST = process.argv[3] === "set13" ? SET13 : process.argv[3] === "set12" ? SET12 : process.argv[3] === "set11" ? SET11 : process.argv[3] === "set10" ? SET10 : process.argv[3] === "set9" ? SET9 : process.argv[3] === "set8" ? SET8 : process.argv[3] === "set7" ? SET7 : process.argv[3] === "set6" ? SET6 : process.argv[3] === "set5" ? SET5 : process.argv[3] === "set4" ? SET4 : process.argv[3] === "set3" ? SET3 : process.argv[3] === "set2" ? SET2 : ITEMS;
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
let spent = 0;
const REF_PARTS = (process.env.REFS || "").split(",").filter(Boolean).map((n) => ({ inlineData: { mimeType: "image/png", data: fs.readFileSync(path.join(OUT, "raw", `B-${n}.png`)).toString("base64") } }));
fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });
await Promise.all(want.flatMap((s) => LIST.map(async ([name, ratio, desc]) => {
  const file = path.join(OUT, "raw", `${s}-${name}.png`);
  if (fs.existsSync(file)) return console.log("있음", s, name);
  const prompt = `${desc} Style: ${STYLE[s]}.`;
  try {
    const res = await ai.models.generateContent({ model: MODEL, contents: [{ role: "user", parts: [...REF_PARTS, { text: (REF_PARTS.length ? "Match the exact same 3D style, camera angle, lighting and material quality as the reference images (they are other props from the same set). " : "") + prompt }] }], config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: ratio, imageSize: "1K" } } });
    const img = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
    if (!img) return console.log("실패", s, name, res.candidates?.[0]?.finishReason || "");
    fs.writeFileSync(file, Buffer.from(img.inlineData.data, "base64")); spent += PRICE; console.log("저장", s, name);
  } catch (e) { console.log("오류", s, name, String(e.message).slice(0, 120)); }
})));
fs.appendFileSync(path.join(OUT, "비용.log"), `${new Date().toISOString().slice(0, 16)} room-art ${want.join("")} ${process.argv[3] || ""} → $${spent.toFixed(2)}\n`);
console.log("이번 비용 약", `$${spent.toFixed(2)}`);
