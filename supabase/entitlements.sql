-- 플러스 권한 표(12/7, 아이폰 인앱 구독). 앱·웹 모두 "expires_at > now() 인 줄이 하나라도 있으면 플러스".
-- apple 줄은 서버가 RevenueCat에 물어 적는다(server/billing.js syncApple). 나중에 토스(웹) 결제는 source = 'toss' 줄로.
-- 계정을 지우면 같이 지워진다(on delete cascade). 쓰기는 서버(service role)만, 읽기는 본인 줄만.
create table if not exists public.entitlements (
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('apple', 'toss')),
  product text,
  expires_at timestamptz not null,
  will_renew boolean,
  billing_issue_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, source)
);
alter table public.entitlements enable row level security;
drop policy if exists "본인 권한만 보기" on public.entitlements;
create policy "본인 권한만 보기" on public.entitlements for select using (auth.uid() = user_id);
