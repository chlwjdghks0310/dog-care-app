-- 플러스 분석(12/8 사용자: "1월 1일 플러스 출시, 어떤지 계속 분석해 갈 장치"). Supabase SQL Editor에 붙여 실행(여러 번 실행해도 됨).
-- analytics.sql·money.sql·entitlements.sql 다음에. 통계 화면 "플러스" 칸이 부른다. 숫자만(기기는 해시, 계정은 세기만).
--   결제 화면 단계(앱 trackAct, 하루 한 번씩): plus(플러스 화면 열기) → paywall(가격이 보임) · pay_noload(못 불러옴) → pay_year·pay_month(구독 누름) → pay_ok · pay_cancel · pay_fail
--   들어온 곳: plus_from_ask(비서 답 아래 링크) · plus_from_month(한 달 리포트) · lock_month(잠긴 리포트를 봄) · restore_ok·restore_none(구매 복원)
--   아픈 기록: sick30 · vet30 = 그날 앱을 연 기기 중 최근 30일에 증상·병원 기록이 있는 기기
--   구독: entitlements(서버가 RevenueCat에 물어 적음) · AI 원가: ai_usage.plus

alter table public.entitlements add column if not exists first_at timestamptz not null default now(); -- 처음 플러스가 된 때(서버가 고쳐 쓰지 않는 칸)
alter table public.entitlements add column if not exists refunded_at timestamptz; -- 애플 환불(서버가 RevenueCat에서 적음)

create or replace function public.plus_dashboard(p_days int default 30) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  p_from date := (now() at time zone 'Asia/Seoul')::date - (p_days - 1);
begin
  if not is_analytics_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return json_build_object(
    -- 기간 안에 그 단계까지 간 기기 수
    'acts', (select coalesce(json_object_agg(kind, people), '{}') from (
      select replace(kind, 'act_', '') kind, count(distinct visitor) people from analytics_seen
      where day >= p_from and kind in ('act_plus', 'act_paywall', 'act_pay_noload', 'act_pay_year', 'act_pay_month', 'act_pay_ok', 'act_pay_cancel', 'act_pay_fail',
        'act_restore_ok', 'act_restore_none', 'act_plus_from_ask', 'act_plus_from_month', 'act_lock_month', 'act_sick30', 'act_vet30', 'act_month')
      group by kind) r),
    'app', (select count(distinct visitor) from analytics_seen where day >= p_from and kind = 'app'),
    'ios', (select count(distinct visitor) from analytics_seen where day >= p_from and kind = 'app_ios'),
    -- 구독(계정 수)
    'subs', (select json_build_object(
      'active', count(*) filter (where expires_at > now()),
      'year', count(*) filter (where expires_at > now() and product like '%year%'),
      'month', count(*) filter (where expires_at > now() and product like '%month%'),
      'cancelling', count(*) filter (where expires_at > now() and will_renew = false),
      'billing_issue', count(*) filter (where expires_at > now() and billing_issue_at is not null),
      'new_period', count(*) filter (where first_at >= p_from),
      'ended_period', count(*) filter (where expires_at <= now() and expires_at >= p_from),
      'refunded_period', count(*) filter (where refunded_at >= p_from),
      'ever', count(*)) from entitlements),
    -- 플러스 AI 원가(기간)
    'ai', (select json_build_object('usd', coalesce(sum(usd), 0), 'calls', count(*), 'people', count(distinct visitor),
      'detail_calls', count(*) filter (where feature = 'ask_detail'), 'top_usd', coalesce(max(per), 0)) from (
        select visitor, usd, feature, sum(usd) over (partition by visitor) per from ai_usage where day >= p_from and plus) a),
    -- 주마다(최근 12주, 기간과 상관없이): 결제 화면 본 기기 → 산 기기, 새 구독
    'weeks', (select coalesce(json_agg(r order by r.week), '[]') from (
      select date_trunc('week', day)::date week,
        count(distinct visitor) filter (where kind = 'act_paywall') paywall,
        count(distinct visitor) filter (where kind in ('act_pay_year', 'act_pay_month')) tap,
        count(distinct visitor) filter (where kind = 'act_pay_ok') bought,
        count(distinct visitor) filter (where kind = 'app') app,
        count(distinct visitor) filter (where kind = 'act_sick30') sick
      from analytics_seen where day >= (now() at time zone 'Asia/Seoul')::date - 83
      group by 1) r)
  );
end $$;
revoke execute on function public.plus_dashboard(int) from public, anon;
grant execute on function public.plus_dashboard(int) to authenticated;
