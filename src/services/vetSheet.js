// 병원에 보여 줄 한 장(12/9, 자세히 듣기 끝 단추): 이 질문 하나만 모은 카드 그림(1080폭, 높이는 내용만큼).
// 견종·나이·체중·최근 진료는 앱이 기록에서 직접 채우고(AI 숫자 아님), 기록 줄·물어볼 것은 자세히 듣기 답(서버가 기록에 없는 날짜 줄을 지운 것)에서.
import { splitSections, blocksOf, plainOf } from "./detailParse";
import { getRecords, md } from "./records";
import { getLatestWeightRecord } from "./weightLog";
import { calculateAge, formatAge } from "../utils/age";

export function vetSheetData(dog, question, answer) {
  const S = Object.fromEntries(splitSections(answer).map((s) => [s.name, blocksOf(s.lines)]));
  const rows = (S["기록으로 보면"] || []).filter((b) => b.date != null).map((b) => [plainOf(b.date), plainOf(b.text).replace(/\s*\|\s*/g, " · ")]);
  const flow = (S["기록으로 보면"] || []).filter((b) => b.p).map((b) => plainOf(b.p)).join(" ");
  const asks = (S["물어볼 것"] || []).map((b) => plainOf(b.li ?? b.p ?? "")).filter(Boolean).slice(0, 4);
  const w = getLatestWeightRecord(dog.id);
  const vet = getRecords(dog.id).filter((r) => r.type === "vet").sort((a, b) => b.at.localeCompare(a.at))[0];
  const about = [dog.breed, dog.birthDate ? formatAge(calculateAge(dog.birthDate)) : "", w ? `${Math.round(w.weightKg * 10) / 10}kg (${md(w.measuredAt.slice(0, 10))})` : dog.weight ? `${dog.weight}kg` : ""].filter(Boolean).join(" · ");
  const lastVet = vet ? [md(vet.at.slice(0, 10)), vet.data?.hospital, vet.data?.reason].filter(Boolean).join(" ") : "";
  return { name: dog.name, question: String(question || "").slice(0, 120), about, rows, flow, asks, lastVet };
}

const F = { ui: '"Jua", "Apple SD Gothic Neo", sans-serif', body: '"Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif' };
// 낱말 단위로 줄 바꿈(한 낱말이 너무 길면 글자 단위)
function wrap(g, text, maxW) {
  const out = []; let line = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const tryLine = line ? `${line} ${word}` : word;
    if (g.measureText(tryLine).width <= maxW) { line = tryLine; continue; }
    if (line) out.push(line);
    if (g.measureText(word).width <= maxW) { line = word; continue; }
    line = "";
    for (const ch of word) { if (g.measureText(line + ch).width > maxW) { out.push(line); line = ch; } else line += ch; }
  }
  if (line) out.push(line);
  return out;
}

function layout(g, d, draw) {
  const W = 540, X = 30, R = W - 30; let y = 34;
  const text = (s, x, yy, font, color) => { if (draw) { g.font = font; g.fillStyle = color; g.fillText(s, x, yy); } };
  const para = (s, x, maxW, font, color, lh) => { g.font = font; for (const l of wrap(g, s, maxW)) { y += lh; text(l, x, y, font, color); } };
  const rule = () => { y += 14; if (draw) { g.strokeStyle = "#eadfcd"; g.lineWidth = 1; g.beginPath(); g.moveTo(X, y); g.lineTo(R, y); g.stroke(); } };
  const label = (s) => { y += 26; text(s, X, y, `15px ${F.ui}`, "#8a7a68"); y += 4; };
  // 머리
  const today = new Date(); const stamp = `${today.getMonth() + 1}/${today.getDate()} · 멍케어 기록`;
  g.font = `13px ${F.body}`; const sw = g.measureText(stamp).width;
  y += 12; text(stamp, R - sw, y, `13px ${F.body}`, "#8a7a68");
  y += 16; para(`${d.name} · 병원에 보여 줄 기록`, X, R - X, `26px ${F.ui}`, "#2a2118", 32);
  if (d.about) para(d.about, X, R - X, `15px ${F.body}`, "#6f6053", 22);
  rule();
  label("보호자가 궁금한 것");
  para(d.question, X, R - X, `bold 17px ${F.body}`, "#2a2118", 25);
  if (d.rows.length) {
    rule(); label("기록");
    const DW = 92;
    for (const [date, t] of d.rows) {
      g.font = `15.5px ${F.body}`; const lines = wrap(g, t, R - X - DW);
      y += 24; text(date, X, y, `bold 14.5px ${F.body}`, "#6f6053");
      lines.forEach((l, i) => { if (i) y += 22; text(l, X + DW, y, `15.5px ${F.body}`, "#2a2118"); });
      y += 6;
    }
    if (d.flow) { y += 4; para(d.flow, X, R - X, `15px ${F.body}`, "#4a3d31", 22); }
  }
  if (d.lastVet) { rule(); label("최근 진료"); para(d.lastVet, X, R - X, `15.5px ${F.body}`, "#2a2118", 23); }
  if (d.asks.length) {
    rule(); label("수의사에게 물어볼 것");
    d.asks.forEach((q, i) => { g.font = `16px ${F.body}`; const lines = wrap(g, q, R - X - 26); y += 26; text(`${i + 1}.`, X, y, `bold 16px ${F.body}`, "#2f6fbd"); lines.forEach((l, j) => { if (j) y += 23; text(l, X + 26, y, `16px ${F.body}`, "#2a2118"); }); });
  }
  y += 22; if (draw) { g.strokeStyle = "#d9cbb4"; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(X, y); g.lineTo(R, y); g.stroke(); g.setLineDash([]); }
  y += 6; para("진단이 아닌, 병원에서 설명을 돕는 기록 요약이에요 · 멍케어 - 우리 아이 AI 비서", X, R - X, `12.5px ${F.body}`, "#8a7a68", 19);
  return y + 28;
}

export async function drawVetSheet(dog, question, answer) {
  const d = vetSheetData(dog, question, answer);
  try { await document.fonts.load(`26px Jua`, d.name); } catch { /* 글꼴이 없어도 그린다 */ }
  const probe = document.createElement("canvas").getContext("2d");
  const H = Math.ceil(layout(probe, d, false));
  const K = 2, W = 540;
  const c = document.createElement("canvas"); c.width = W * K; c.height = H * K;
  const g = c.getContext("2d"); g.scale(K, K);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#2f6fbd"; g.fillRect(0, 0, W, 8);
  layout(g, d, true);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}

// 공유 창(사진에 저장 포함), 안 되면 내려받기. 취소(AbortError)는 그대로 던진다
export async function shareVetSheet(dog, blob) {
  const t = new Date();
  const file = new File([blob], `${dog.name}-병원용-${t.getMonth() + 1}월${t.getDate()}일.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title: `${dog.name} 병원용 기록` });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
