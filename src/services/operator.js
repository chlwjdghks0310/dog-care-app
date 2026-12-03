// 운영자 기기 표시(12/3): 로그인 계정이 운영자(analytics_admins)면 폰에 적어 둔다 → 새 이벤트를 남보다 먼저 보게(room.js가 읽음)
import { supabase } from "./supabase";
import { getSyncStatus, onSyncStatus } from "./sync";
const KEY = "dogcare-operator-v1";
const check = (st) => {
  if (!st.user || !supabase) return;
  supabase.rpc("is_analytics_admin").then(({ data }) => {
    const on = data === true;
    if ((localStorage.getItem(KEY) === "1") === on) return;
    localStorage.setItem(KEY, on ? "1" : "0");
    window.dispatchEvent(new CustomEvent("dogcare-room-changed"));
  }).catch(() => {});
};
check(getSyncStatus());
onSyncStatus(check);
