// 자세히 듣기 답 나누기(12/9, 앱·서버 공용). 서버 규칙 ASK_RULES_PLUS의 칸 이름과 짝.
// 글이 한 칸씩 오는 중(스트리밍)에도 그대로 불러서 그린다 — 끝나지 않은 칸·강조 표시도 깨지지 않게.
export const DETAIL_SECTIONS = ["결론", "기록으로 보면", "지난번과 비교", "생각해 볼 이유", "집에서 확인할 것", "지켜볼 것", "병원에 가야 할 신호", "병원에서 할 말", "물어볼 것"];
const HEAD = new RegExp(`^\\s*(${DETAIL_SECTIONS.join("|")})\\s*:\\s*(.*)$`);

// text → [{ name, lines: [...] }]  (칸 이름 앞의 글은 버림)
export function splitSections(text) {
  const out = [];
  for (const raw of String(text || "").split("\n")) {
    const m = raw.match(HEAD);
    if (m) { out.push({ name: m[1], lines: m[2].trim() ? [m[2].trim()] : [] }); continue; }
    if (out.length && raw.trim()) out[out.length - 1].lines.push(raw.trim());
  }
  return out;
}

// 칸 안 줄 → 덩어리: { h } 소제목 · { li } 목록 · { date, text } 기록 줄 · { row: [] } 표 · { p } 문단
export function blocksOf(lines) {
  const out = [];
  for (const l of lines) {
    if (/^#{1,4}\s*/.test(l)) out.push({ h: l.replace(/^#+\s*/, "") });
    else if (/^\|.*\|$/.test(l)) { const cells = l.slice(1, -1).split("|").map((c) => c.trim()); if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) out.push({ row: cells }); }
    else if (/^[-·•]\s*/.test(l)) {
      const t = l.replace(/^[-·•]\s*/, "");
      const d = t.match(/^([^|]{1,16}?)\s*\|\s*(.+)$/);
      out.push(d ? { date: d[1].trim(), text: d[2].trim() } : { li: t });
    } else out.push({ p: l });
  }
  return out;
}

// 강조: **굵게** ==꼭 기억할 말== !!위험 신호!! → [{ t, k: ""|"b"|"hl"|"warn" }]. 닫히지 않은 표시는 글자 그대로 두지 않고 지운다.
export function inlineOf(s) {
  const out = []; const re = /\*\*(.+?)\*\*|==(.+?)==|!!(.+?)!!/g; let i = 0; let m;
  const str = String(s || "");
  while ((m = re.exec(str))) {
    if (m.index > i) out.push({ t: str.slice(i, m.index), k: "" });
    out.push(m[1] != null ? { t: m[1], k: "b" } : m[2] != null ? { t: m[2], k: "hl" } : { t: m[3], k: "warn" });
    i = re.lastIndex;
  }
  if (i < str.length) out.push({ t: str.slice(i).replace(/\*\*|==|!!/g, ""), k: "" });
  return out;
}
export const plainOf = (s) => inlineOf(s).map((x) => x.t).join("");

// "지켜볼 것" 칸 → 누르면 기록할 짧은 말(최대 6개)
export function watchOf(lines) {
  return [...new Set(lines.join(" | ").split("|").map((x) => plainOf(x).replace(/^[-·•\s]+/, "").trim()).filter((x) => x && x.length <= 12))].slice(0, 6);
}

// 예전 화면(빌드 24까지)이 그리는 다섯 칸 모양 — 강조 표시는 지운다
export function legacySections(text) {
  const S = Object.fromEntries(splitSections(text).map((s) => [s.name, s.lines]));
  const flat = (name) => blocksOf(S[name] || []).filter((b) => !b.row).map((b) => plainOf(b.h ? `[${b.h}]` : b.li ?? b.p ?? `${b.date} ${b.text}`));
  const reasons = []; let cur = null;
  for (const b of blocksOf(S["생각해 볼 이유"] || [])) { if (b.h) { cur = { n: plainOf(b.h), d: "" }; reasons.push(cur); } else if (cur && !cur.d) cur.d = plainOf(b.p ?? b.li ?? ""); else if (!cur) reasons.push({ n: plainOf(b.li ?? b.p ?? ""), d: "" }); }
  return {
    conclusion: flat("결론").join(" "),
    checks: flat("집에서 확인할 것").filter((x) => !/^\[/.test(x)).slice(0, 8),
    reasons: reasons.map((r) => (r.d ? `${r.n} — ${r.d}` : r.n)),
    signs: flat("병원에 가야 할 신호").filter((x) => !/^\[/.test(x)).join(" "),
    say: flat("병원에서 할 말").join(" "),
  };
}
