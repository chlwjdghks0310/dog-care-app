-- 주간 숫자(12/14 마케팅용: 4주 판단 기준 = 주간 기록 저장 기기 수, 중복 없이). Supabase SQL Editor에 붙여 넣어 실행(여러 번 실행해도 됨).
-- 주 = 월요일 시작(한국 날짜). 기기는 해시라 숫자만. 운영자 기기는 앱이 아예 안 보냄(mc-off).
--   active = 앱을 연 기기 · rec = 새 기록 저장(act_record — 12/14부터 하루 체크·말로 기록·몸무게까지, 그 전엔 기록 창 [저장]만)
--   ask = 비서에게 질문(12/14 추가) · chk_only = 하루 체크만 하고 기록·질문은 없음 · box = 오늘의 상자 연 기기(act_room)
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
        union all -- 비서 질문(빠른 답·자세히 듣기) = ai_usage(같은 기기 해시, 운영자 기기는 앱이 안 보냄)
        select date_trunc('week', day)::date, 'ask', visitor from ai_usage
        where feature in ('ask', 'ask_detail') and visitor is not null
          and day >= date_trunc('week', (now() at time zone 'Asia/Seoul')::date)::date - 7 * (p_weeks - 1)
      ),
      v as (
        select week, visitor,
          bool_or(kind = 'app') as app, bool_or(kind = 'act_record') as rec, bool_or(kind = 'act_check') as chk,
          bool_or(kind = 'ask') as ask, bool_or(kind = 'act_room') as box, bool_or(kind = 'act_dog') as dog
        from s group by week, visitor
      ),
      f as (select visitor, date_trunc('week', min(day))::date as week from analytics_seen where kind = 'app' group by visitor)
      select v.week,
        count(*) filter (where app) as active,
        count(*) filter (where rec) as rec,
        count(*) filter (where chk) as chk,
        count(*) filter (where rec or chk) as rec_or_chk,
        count(*) filter (where ask) as ask,
        count(*) filter (where chk and not rec and not ask) as chk_only,
        count(*) filter (where box) as box,
        count(*) filter (where dog) as dog,
        (select count(*) from f where f.week = v.week) as new_dev
      from v group by v.week
    ) t
  );
end $$;
revoke execute on function public.analytics_weekly(int) from public, anon;
grant execute on function public.analytics_weekly(int) to authenticated;
