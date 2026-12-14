-- 첫날 흐름(12/4 사용자: "데이터로 말해 줘" → 방이 생기기 전·후 비교 + 첫날 어디서 떠나나)
-- Supabase SQL Editor에 붙여 넣어 실행(여러 번 실행해도 됨). analytics.sql·money.sql 다음에.
-- 처음 앱을 연 날(d0)이 같은 기기끼리 묶어, 단계마다 몇 대가 갔는지 센다. 숫자만(기기는 해시).
--   gate·gate_store(12/5) = 휴대폰 브라우저 설치 안내를 봄·App Store 배지 누름 · inapp = 홈 화면 앱·스토어 앱으로 연 기기(아이폰은 설치하면 저장 공간이 달라 새 기기로 셈)
--   setup = 이름 적기 화면 도착(act_setup, 12/5부터) · onb_breed·onb_birth = 견종·생일 화면 도착(12/14부터) · dog = 강아지 등록(act_dog 12/5부터, 그 전엔 첫날·다음 날 앱을 열 때 강아지가 있었나)
--   ai0 = 첫날 AI(비서 질문·말로 기록 등) · check0 = 첫날 하루 체크 · room7 = 7일 안에 방 상자·꾸미기 · d1 = 다음 날 다시 · d7 = 1~7일 안에 다시 · check7 = 첫 7일 하루 체크
--   rec0 = 첫날 기록 저장(act_record) · rec2w = 8~14일째(dd 7~13) 기록 저장 — 둘째 주에도 기록하나(12/9 마케팅용)
create or replace function public.analytics_funnel(p_days int default 60) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_analytics_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(json_agg(t order by t.d0 desc), '[]') from (
      with f as (
        select visitor, min(day) as d0 from analytics_seen where kind = 'app' group by visitor
        having min(day) > (now() at time zone 'Asia/Seoul')::date - p_days
      ),
      k as (select f.visitor, f.d0, s.kind, s.day - f.d0 as dd from f join analytics_seen s on s.visitor = f.visitor)
      select d0,
        count(distinct visitor) as users,
        count(distinct visitor) filter (where kind in ('app_ios', 'app_android') and dd = 0) as store,
        count(distinct visitor) filter (where kind = 'act_gate' and dd = 0) as gate,
        count(distinct visitor) filter (where kind = 'act_gate_store' and dd = 0) as gate_store,
        count(distinct visitor) filter (where kind in ('app_installed', 'app_pwa', 'app_ios', 'app_android') and dd between 0 and 1) as inapp,
        count(distinct visitor) filter (where kind = 'act_setup' and dd = 0) as setup,
        count(distinct visitor) filter (where kind = 'act_onb_breed' and dd = 0) as onb_breed,
        count(distinct visitor) filter (where kind = 'act_onb_birth' and dd = 0) as onb_birth,
        count(distinct visitor) filter (where (kind = 'act_dog' and dd = 0) or (kind = 'app_dog' and dd between 0 and 1)) as dog,
        count(distinct visitor) filter (where kind = 'ai' and dd = 0) as ai0,
        count(distinct visitor) filter (where kind = 'act_check' and dd = 0) as check0,
        count(distinct visitor) filter (where kind in ('act_room', 'act_room_edit') and dd between 0 and 6) as room7,
        count(distinct visitor) filter (where kind = 'app' and dd = 1) as d1,
        count(distinct visitor) filter (where kind = 'app' and dd between 1 and 7) as d7,
        count(distinct visitor) filter (where kind = 'act_check' and dd between 0 and 6) as check7,
        count(distinct visitor) filter (where kind = 'act_record' and dd = 0) as rec0,
        count(distinct visitor) filter (where kind = 'act_record' and dd between 7 and 13) as rec2w
      from k group by d0
    ) t
  );
end $$;
revoke execute on function public.analytics_funnel(int) from public, anon;
grant execute on function public.analytics_funnel(int) to authenticated;
