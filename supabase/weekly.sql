-- 주간 숫자(12/14 마케팅용: 4주 판단 기준 = 주간 기록 저장 기기 수, 중복 없이). Supabase SQL Editor에 붙여 넣어 실행(여러 번 실행해도 됨).
-- 주 = 월요일 시작(한국 날짜). 기기는 해시라 숫자만. 운영자 기기는 앱이 아예 안 보냄(mc-off).
--   active = 앱을 연 기기 · rec = 새 기록 저장(act_record — 12/14부터 하루 체크·말로 기록·몸무게까지, 그 전엔 기록 창 [저장]만)
--   chk = 하루 체크 · rec_or_chk = 기록 또는 하루 체크(무엇이든 남긴 기기) · new_dev = 그 주에 처음 연 기기 · dog = 강아지 등록 끝
create or replace function public.analytics_weekly(p_weeks int default 8) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_analytics_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(json_agg(t order by t.week desc), '[]') from (
      with s as (
        select date_trunc('week', day)::date as week, kind, visitor from analytics_seen
        where day >= date_trunc('week', (now() at time zone 'Asia/Seoul')::date)::date - 7 * (p_weeks - 1)
      ),
      f as (select visitor, date_trunc('week', min(day))::date as week from analytics_seen where kind = 'app' group by visitor)
      select s.week,
        count(distinct visitor) filter (where kind = 'app') as active,
        count(distinct visitor) filter (where kind = 'act_record') as rec,
        count(distinct visitor) filter (where kind = 'act_check') as chk,
        count(distinct visitor) filter (where kind in ('act_record', 'act_check')) as rec_or_chk,
        count(distinct visitor) filter (where kind = 'act_dog') as dog,
        (select count(*) from f where f.week = s.week) as new_dev
      from s group by s.week
    ) t
  );
end $$;
revoke execute on function public.analytics_weekly(int) from public, anon;
grant execute on function public.analytics_weekly(int) to authenticated;
