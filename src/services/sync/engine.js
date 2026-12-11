// 기록 서버 저장(동기화) 엔진. 화면 코드는 그대로 localStorage에 읽고 쓰고, 여기서 서버와 맞춘다.
// 순서: ① 서버에서 바뀐 항목 받기(pull) → ② 이 폰에서 바뀐 항목 올리기(push).
// 충돌: 같은 항목을 이 폰에서도 고쳤으면 이 폰 것을 남기고(다음 push로 서버도 바뀜), 아니면 서버 것을 받는다.
// remote(서버)는 바꿔 끼울 수 있게 함수 묶음으로 받는다 — 실제는 Supabase(supabaseRemote.js), 테스트는 가짜.
//   remote.myPets() → [{ id, role }]          내가 구성원인 강아지와 역할(owner/family)
//   remote.createPets(ids)                     처음 올리는 강아지 등록(나는 보호자)
//   remote.pull(petIds, sinceIso) → rows       { pet_id, key, item, shape, value, deleted, updated_at }
//   remote.push(rows)                          같은 모양으로 올리기(서버가 updated_at을 찍음)
import { readJSON, writeJSON } from "../storage";
import { flatten, unflatten } from "./items";
import { normalize, expand, ingest } from "../photoStore";

// 강아지별로 저장되는 키({ [dogId]: 값 }) 중 서버에 올리는 것. 테마·채팅 모드·AI 대화 기억·알림 기록 같은 개인 설정은 폰에만.
export const SYNCED_KEYS = [
  "dogcare-weight-log-v1",
  "dogcare-weight-cadence-v1",
  "dogcare-vet-note-v1",
  "dogcare-schedules-v1",
  "dogcare-rule-overrides-v1",
  "dogcare-records-v1",
  "dogcare-sick-care-v1", // 12/11 아픈 날 먼저 챙기기(가족도 같은 기간·같은 답)
  "dogcare-meds-v1",
  "dogcare-med-log-v1",
  "dogcare-feeding-settings-v1",
  "dogcare-expenses-v1",
  "dogcare-custom-schedules-v1",
  "dogcare-calendar-events-v1",
  "dogcare-allowance-v1",
  "dogcare-fixed-expenses-v1",
  "dogcare-puppy100-v1", // 퍼피 100일 진행(가족이 같은 발도장을 보게)
  // 12/7 사용자: 폰을 바꾸거나 웹→스토어 앱으로 옮겨도 연속 체크·배지·상장·방이 남게(가족은 같은 도장·같은 방을 봄)
  "dogcare-daily-check-v1",
  "dogcare-awards-v1",
  "dogcare-month-award-v1",
  "dogcare-stamp-rewards-v1",
  "dogcare-room-v1",
];
const DOGS_KEY = "dogcare-dogs-v1";
const CATEGORIES_KEY = "dogcare-expense-categories-v1";
const PROFILE = "dog"; // 강아지 프로필(이름·견종 등) 자체
const CATEGORIES = "expense-categories"; // 지출 카테고리는 앱 전체 공용이라 강아지마다 사본을 올리고 받을 땐 합친다
const STATE_KEY = "dogcare-sync-v1";
const ROOM_KEY = "dogcare-room-v1";
// 12/11 사용자 "1~3 모두": 강아지마다 따로 저장되는 우리 아이 캐릭터(dogcare-character-<id>) — 가족도 같은 캐릭터를 본다
export const CHARACTER = "dogcare-character";
// 폰 전체에 하나뿐인 값 중 계정을 따라가야 하는 것(폰 바꾸기·웹→앱): 외출 기록(혼자 있던 시간), 크리스마스 테마를 가진 폰 표시.
// 보호자 강아지에만 사본을 올리고 받는다 — 가족(따로 사는 본가 등)의 외출이 섞이면 안 돼서
export const OWNER_GLOBALS = ["dogcare-outings-v1", "dogcare-routine-v1", "dogcare-xmas-theme-v1"]; // routine = 평소 나가는·오는 시각
const UNION = new Set(["own", "seen"]); // 방: 모은 물건·본 것은 어느 폰에서 생겼든 합친다(버리는 기능이 없음 — 가족이 같은 날 각자 상자를 열어도 안 사라지게)
const drop = (k) => { try { localStorage.removeItem(k); } catch { /* 없음 */ } };
let stateGen = 0; // resetSyncState마다 +1 — 그 전에 시작한 syncOnce는 상태를 쓰지 않는다(11/20 점검: 로그아웃 경쟁)
// ponytail: 서버 시각 기준 커서 + 겹쳐 받기 10초 — 거의 동시에 저장된 행을 놓치지 않으려고. 받는 건 몇 번 받아도 같은 결과라 안전.
const OVERLAP_MS = 10_000;

// 짧은 해시(cyrb53) — 서버와 맞춘 상태를 값 전체 대신 지문만 기억해서 폰 저장 공간을 아낀다
function fingerprint(str) {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
// 사진은 글자(data:)든 저장소 번호(idb:)든 화면용 주소(blob:)든 같은 사진이면 같은 지문(11/8 사진 저장소)
const fp = (value) => fingerprint(JSON.stringify(normalize(value)));

function loadState() {
  const s = readJSON(STATE_KEY, null);
  // pets: 지난번 서버에서 내가 구성원이던 강아지(새로 들어온 강아지를 알아내려고), family: 그중 가족으로 들어온 강아지(빠지면 폰 사본을 지울 대상)
  const empty = { cursor: null, base: {}, pets: null, family: [] };
  return s && typeof s === "object" ? { ...empty, ...s, base: s.base || {}, family: s.family || [] } : empty;
}

// ── 이 폰의 값 읽기/쓰기(키 종류별) ──
function readLocal(petId, key) {
  if (key === CHARACTER) return readJSON(`${CHARACTER}-${petId}`, undefined);
  if (OWNER_GLOBALS.includes(key)) return readJSON(key, undefined);
  if (key === PROFILE) return readJSON(DOGS_KEY, []).find((d) => d.id === petId);
  if (key === CATEGORIES) return readJSON(CATEGORIES_KEY, undefined);
  return readJSON(key, {})[petId];
}

function writeLocal(petId, key, value) {
  if (key === CHARACTER) return value === undefined ? drop(`${CHARACTER}-${petId}`) : writeJSON(`${CHARACTER}-${petId}`, value);
  if (OWNER_GLOBALS.includes(key)) return value === undefined ? drop(key) : writeJSON(key, value);
  if (key === PROFILE) {
    const dogs = readJSON(DOGS_KEY, []);
    const rest = dogs.filter((d) => d.id !== petId);
    const at = dogs.findIndex((d) => d.id === petId);
    if (value === undefined) return writeJSON(DOGS_KEY, rest);
    return writeJSON(DOGS_KEY, at < 0 ? [...dogs, value] : dogs.map((d) => (d.id === petId ? value : d)));
  }
  if (key === CATEGORIES) {
    // 합치기: 받은 카테고리를 id 기준으로 덮어쓰고, 이 폰에만 있는 건 남긴다
    const mine = readJSON(CATEGORIES_KEY, undefined);
    if (!Array.isArray(value)) return true;
    if (!Array.isArray(mine)) return writeJSON(CATEGORIES_KEY, value);
    const byId = new Map(mine.map((c) => [c.id, c]));
    for (const c of value) byId.set(c.id, c);
    return writeJSON(CATEGORIES_KEY, [...byId.values()]);
  }
  const all = readJSON(key, {});
  if (value === undefined) delete all[petId];
  else all[petId] = value;
  return writeJSON(key, all);
}

const keysFor = () => [PROFILE, CATEGORIES, ...SYNCED_KEYS, CHARACTER, ...OWNER_GLOBALS];
const ownerOnly = (petId, key, family) => OWNER_GLOBALS.includes(key) && family.includes(petId);
const localPetIds = () => readJSON(DOGS_KEY, []).map((d) => d.id);

// ① 받기: 이 폰에서 안 고친 항목만 서버 값으로 바꾼다. 실제로 폰 기록이 바뀐 묶음 수를 돌려준다
function applyRows(rows, state, family = []) {
  let changedGroups = 0;
  const groups = new Map();
  for (const r of rows) {
    const g = `${r.pet_id}\n${r.key}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  for (const list of groups.values()) {
    const { pet_id: petId, key } = list[0];
    if (!keysFor().includes(key) || ownerOnly(petId, key, family)) continue;
    const before = readLocal(petId, key);
    const { shape: localShape, items } = flatten(before);
    const order = Object.keys(items);
    const base = ((state.base[petId] ||= {})[key] ||= {});
    if (key === ROOM_KEY && !Object.keys(base).length && Object.keys(items).length) {
      // 12/11 방을 처음 맞출 때(예: 웹에서 모은 방 + 스토어 앱에서 새로 생긴 기본 방): 항목마다 '이 폰 우선'이면 앱의 빈 방이 이겨 웹에서 모은 게 사라진다
      // → 모은 물건(own)·본 것(seen)은 합치고, 벽·자리 같은 나머지는 물건을 더 많이 모은 쪽 것으로. 다른 점은 다음 올리기로 서버에도 간다
      const remote = Object.fromEntries(list.filter((r) => !r.deleted).map((r) => [r.item, r.value]));
      const mineMore = (items.own?.length || 0) > (remote.own?.length || 0);
      const merged = mineMore ? { ...remote, ...items } : { ...items, ...remote };
      for (const k of ["own", "seen"]) if (Array.isArray(items[k]) || Array.isArray(remote[k])) merged[k] = [...new Set([...(remote[k] || []), ...(items[k] || [])])];
      for (const [k, v] of Object.entries(remote)) base[k] = fp(v);
      writeLocal(petId, key, merged);
      changedGroups++;
      continue;
    }
    let shape = localShape;
    let changed = false;
    for (const r of list) {
      const localFp = r.item in items ? fp(items[r.item]) : undefined;
      if (localFp !== base[r.item]) {
        // 이 폰에서 고친 항목 → 이 폰 것 우선. 단 방의 모은 물건은 합쳐서 다음 올리기로 서버에도(가족이 같은 날 각자 상자를 연 경우)
        if (key === ROOM_KEY && UNION.has(r.item) && !r.deleted && Array.isArray(r.value) && Array.isArray(items[r.item])) {
          const u = [...new Set([...items[r.item], ...r.value])];
          if (u.length !== items[r.item].length) { items[r.item] = u; changed = true; }
          base[r.item] = fp(r.value);
        }
        continue;
      }
      if (r.deleted) {
        if (r.item in items) changed = true;
        delete items[r.item];
        delete base[r.item];
      } else {
        const f = fp(r.value);
        if (f !== localFp) changed = true; // 이미 같은 값이면 다시 쓰지 않는다(쓰면 또 맞추기가 돌아 끝없이 반복)
        items[r.item] = r.value;
        base[r.item] = f;
      }
      if (r.shape && r.shape !== "none") shape = r.shape;
    }
    if (!changed) continue;
    changedGroups++;
    // 항목이 하나도 안 남으면: 목록은 빈 목록, 객체는 빈 객체, 그 밖(프로필 등)은 값 자체를 지운다
    const empty = shape === "list" ? [] : shape === "object" ? {} : undefined;
    writeLocal(petId, key, Object.keys(items).length ? unflatten(shape === "none" ? "single" : shape, items, order) : empty);
  }
  return changedGroups;
}

// 더 이상 구성원이 아닌 강아지(가족에서 내보내짐·나감): 서버에는 손대지 않고 이 폰의 사본만 지운다
function dropLocalPet(petId, state) {
  for (const key of [PROFILE, ...SYNCED_KEYS, CHARACTER]) if (readLocal(petId, key) !== undefined) writeLocal(petId, key, undefined);
  delete state.base[petId];
}

// ② 올리기: 지난번 맞춘 상태(지문)와 지금을 비교해 바뀐 항목만. 지운 항목은 deleted=true(무덤 표시)로 올린다.
function collectChanges(petIds, state, family = []) {
  const rows = [];
  const commits = [];
  for (const petId of petIds) {
    for (const key of keysFor()) {
      if (ownerOnly(petId, key, family)) continue;
      const { shape, items } = flatten(readLocal(petId, key));
      const base = state.base[petId]?.[key] || {};
      for (const [item, value] of Object.entries(items)) {
        const f = fp(value);
        if (f === base[item]) continue;
        rows.push({ pet_id: petId, key, item, shape, value, deleted: false });
        commits.push({ petId, key, item, f });
      }
      for (const item of Object.keys(base)) {
        if (item in items) continue;
        rows.push({ pet_id: petId, key, item, shape, value: null, deleted: true });
        commits.push({ petId, key, item, f: undefined });
      }
    }
  }
  return { rows, commits };
}

// 한 번 맞추기. 실패하면 던지고(다음에 다시), 성공한 만큼만 기억한다.
export async function syncOnce(remote) {
  const gen = stateGen;
  const saveState = (v) => { if (gen === stateGen) writeJSON(STATE_KEY, v); };
  const state = loadState();
  let pets = await remote.myPets();
  let remoteIds = pets.map((p) => p.id);
  // 가족으로 들어왔다가 빠진 강아지만 폰에서 지운다(보호자 강아지는 서버 목록이 비어 보여도 절대 안 지움)
  const removed = state.family.filter((id) => !remoteIds.includes(id));
  for (const id of removed) dropLocalPet(id, state);
  const mine = localPetIds();
  const missing = mine.filter((id) => !remoteIds.includes(id));
  if (missing.length) {
    await remote.createPets(missing);
    pets = await remote.myPets(); // 같은 id가 다른 계정에 이미 있으면 등록되지 않는다 → 그 강아지는 올리지 않는다
    remoteIds = pets.map((p) => p.id);
  }
  const blocked = mine.filter((id) => !remoteIds.includes(id));
  const petIds = remoteIds;
  const family = pets.filter((p) => p.role === "family").map((p) => p.id);

  // 처음 보는 강아지(가족 초대로 막 들어옴)는 커서와 상관없이 기록 전체를 받는다. 목록을 모르면(예전 버전에서 넘어옴) 한 번 전부 받는다
  // 12/11: 예전 버전은 목록에 없던 키(방·하루 체크 등)의 행을 받고도 건너뛰면서 커서만 앞으로 옮겼다 → 새 버전에서 영영 못 받던 일.
  // 올리는 키 목록이 바뀌면 한 번 전부 다시 받는다(받는 건 몇 번 받아도 같은 결과라 안전)
  const sig = keysFor().join();
  const fresh = state.pets && state.keys === sig ? petIds.filter((id) => !state.pets.includes(id)) : petIds;
  const known = petIds.filter((id) => !fresh.includes(id));
  const since = state.cursor ? new Date(new Date(state.cursor).getTime() - OVERLAP_MS).toISOString() : null;
  const rows = [...(fresh.length ? await remote.pull(fresh, null) : []), ...(known.length ? await remote.pull(known, since) : [])];
  for (const r of rows) if (r.value != null && !r.deleted) r.value = await ingest(r.value); // 받은 사진은 사진 저장소로
  const changed = applyRows(rows, state, family) + removed.length;
  // 커서는 서버가 찍은 시각만 쓴다(폰 시계가 틀려도 놓치지 않게)
  const cursor = rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), state.cursor || "") || null;
  saveState({ cursor, base: state.base, pets: petIds, family, keys: sig });

  const { rows: out, commits } = collectChanges(petIds, state, family);
  if (out.length) {
    for (const r of out) if (r.value != null) r.value = await expand(r.value); // 서버엔 지금처럼 사진 글자로
    await remote.push(out);
    for (const c of commits) {
      const base = ((state.base[c.petId] ||= {})[c.key] ||= {});
      if (c.f === undefined) delete base[c.item];
      else base[c.item] = c.f;
    }
    saveState({ cursor, base: state.base, pets: petIds, family, keys: sig });
  }
  return { pulled: rows.length, changed, pushed: out.length, blocked };
}

// 로그아웃하면 서버와 맞춘 기억을 지운다(폰 기록은 그대로 남김).
// dropFamily: 계정 삭제 — 가족으로 받아 온 강아지(남의 기록)는 이 폰에서도 지운다
export function resetSyncState({ dropFamily = false } = {}) {
  stateGen += 1;
  if (dropFamily) {
    const state = loadState();
    for (const id of state.family) dropLocalPet(id, state);
  }
  writeJSON(STATE_KEY, { cursor: null, base: {}, pets: null, family: [] });
}
