-- Cofrin 3FN. No application triggers, no standalone indexes, no entity JSON blobs.

do $$ begin if not exists(select 1 from pg_roles where rolname='cofrin_api') then create role cofrin_api nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls; end if; end $$;

grant cofrin_api to postgres;

grant usage on schema cofrin to cofrin_api;

create table cofrin.persistence_metadata(id integer primary key check(id=1),version integer not null);

insert into cofrin.persistence_metadata values(1,2);

create table cofrin.categories(id text primary key, name text not null);

create table cofrin.accounts (
  id text primary key,
  user_id uuid not null,
  name text not null,
  type text not null,
  initial_balance_cents bigint not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (type in ('CHECKING','CASH','SAVINGS'))
);

create table cofrin.credit_cards (
  id text primary key,
  user_id uuid not null,
  name text not null,
  brand text not null,
  last_four_digits text not null,
  limit_cents bigint not null,
  closing_day integer not null,
  due_day integer not null,
  color text not null,
  is_active boolean not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (limit_cents >= 0),
  check (closing_day between 1 and 31),
  check (due_day between 1 and 31),
  check (last_four_digits ~ '^[0-9]{4}$')
);

create table cofrin.piggy_banks (
  id text primary key,
  user_id uuid not null,
  name text not null,
  description text not null,
  target_amount_cents bigint not null,
  initial_amount_cents bigint not null default 0,
  monthly_contribution_cents bigint,
  deadline date,
  icon text,
  status text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (target_amount_cents > 0),
  check (initial_amount_cents >= 0),
  check (monthly_contribution_cents >= 0),
  check (status in ('ACTIVE','COMPLETED','PAUSED','ARCHIVED'))
);

create table cofrin.groups (
  id text primary key,
  owner_id uuid not null,
  name text not null,
  description text not null,
  type text not null,
  target_amount_cents bigint,
  initial_fund_amount_cents bigint not null default 0,
  event_date date,
  status text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (target_amount_cents >= 0),
  check (initial_fund_amount_cents >= 0),
  check (status in ('PLANNING','ACTIVE','COMPLETED','CANCELLED')),
  check (type in ('TRIP','EVENT','HOUSE','GIFT','COUPLE','GOAL','OTHER'))
);

create table cofrin.transactions (
  id text primary key,
  user_id uuid not null,
  type text not null,
  nature text not null,
  financial_scope text,
  description text not null,
  amount_cents bigint not null,
  date date not null,
  category_id text not null,
  account_id text,
  payment_method text not null,
  status text not null,
  recurrence_type text not null,
  notes text,
  group_id text,
  credit_card_id text,
  installment_number integer,
  installment_count integer,
  parent_transaction_id text,
  source_account_id text,
  destination_account_id text,
  source_piggy_bank_id text,
  destination_piggy_bank_id text,
  destination_group_id text,
  destination_credit_card_id text,
  invoice_reference text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (amount_cents > 0),
  check (type in ('INCOME','EXPENSE','TRANSFER')),
  check (nature in ('PERSONAL','CREDIT_CARD','GROUP','PIGGY_BANK','ACCOUNT_TRANSFER')),
  check (financial_scope is null or financial_scope in ('PERSONAL','SHARED')),
  check (status in ('PAID','RECEIVED','PENDING','OVERDUE')),
  check (recurrence_type in ('SINGLE','RECURRING','INSTALLMENT')),
  check (installment_number >= 1),
  check (installment_count >= installment_number),
  check ((payment_method='CREDIT' and account_id is null and credit_card_id is not null) or payment_method<>'CREDIT')
);

create table cofrin.budgets (
  id text primary key,
  user_id uuid not null,
  category_id text not null,
  limit_amount_cents bigint not null,
  period text not null,
  reference_month text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (limit_amount_cents > 0),
  check (period in ('MONTHLY','WEEKLY','CUSTOM')),
  check (reference_month is null or reference_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

create table cofrin.invoice_payments (
  id text primary key,
  card_id text not null,
  reference_month text not null,
  amount_cents bigint not null,
  account_id text not null,
  date date not null,
  transaction_id text not null,
  created_at timestamptz not null,
  check (amount_cents > 0),
  check (reference_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  unique (transaction_id)
);

create table cofrin.notifications (
  id text primary key,
  user_id uuid not null,
  type text not null,
  title text not null,
  message text not null,
  read boolean not null,
  created_at timestamptz not null,
  action_url text
);

create table cofrin.friend_requests (
  id text primary key,
  sender_id uuid not null,
  receiver_id uuid not null,
  status text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (sender_id <> receiver_id),
  check (status in ('PENDING','ACCEPTED','DECLINED','CANCELLED'))
);

create table cofrin.friendships (
  id text primary key,
  user_a uuid not null,
  user_b uuid not null,
  created_at timestamptz not null,
  check (user_a <> user_b),
  unique (user_a,user_b)
);

create table cofrin.conversations (
  id text primary key,
  type text not null,
  group_id text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (type in ('DIRECT','GROUP')),
  check ((type='DIRECT' and group_id is null) or (type='GROUP' and group_id is not null))
);

create table cofrin.conversation_members (
  id text primary key,
  conversation_id text not null,
  user_id uuid not null,
  joined_at timestamptz not null,
  last_read_at timestamptz,
  unique (conversation_id,user_id)
);

create table cofrin.messages (
  id text primary key,
  conversation_id text not null,
  sender_id uuid not null,
  content text not null,
  created_at timestamptz not null,
  check (char_length(content) between 1 and 2000)
);

create table cofrin.audit_logs (
  id text primary key,
  event_type text not null,
  user_id uuid,
  timestamp timestamptz not null
);

create table cofrin.audit_attributes (
  id text primary key,
  audit_id text not null,
  attribute text not null,
  value text not null,
  value_type text not null,
  check (value_type in ('string','number','boolean','null')),
  unique (audit_id,attribute)
);

create table cofrin.piggy_movements (
  id text primary key,
  piggy_bank_id text not null,
  type text not null,
  amount_cents bigint not null,
  date date not null,
  description text,
  account_id text,
  transaction_id text,
  created_at timestamptz not null,
  check (amount_cents > 0),
  check (type in ('DEPOSIT','WITHDRAWAL'))
);

create table cofrin.group_members (
  id text primary key,
  group_id text not null,
  user_id uuid not null,
  role text not null,
  expected_contribution_cents bigint not null,
  joined_at timestamptz not null,
  status text not null,
  check (expected_contribution_cents >= 0),
  check (role in ('OWNER','ADMIN','MEMBER')),
  check (status in ('ACTIVE','INVITED','LEFT','REMOVED')),
  unique (group_id,user_id)
);

create table cofrin.group_contributions (
  id text primary key,
  group_id text not null,
  user_id uuid not null,
  amount_cents bigint not null,
  source_account_id text,
  financial_transaction_id text,
  date date not null,
  description text,
  status text not null,
  created_at timestamptz not null,
  check (amount_cents > 0),
  check (status in ('CONFIRMED','PENDING','CANCELLED'))
);

create table cofrin.group_expenses (
  id text primary key,
  group_id text not null,
  description text not null,
  amount_cents bigint not null,
  paid_by_user_id uuid not null,
  date date not null,
  category text not null,
  split_type text not null,
  payment_source text not null,
  source_account_id text,
  financial_transaction_id text,
  notes text,
  created_at timestamptz not null,
  check (amount_cents > 0),
  check (payment_source in ('GROUP_FUND','MEMBER')),
  check (split_type in ('EQUAL','PERCENTAGE','SHARES','MANUAL'))
);

create table cofrin.group_expense_splits (
  id text primary key,
  expense_id text not null,
  user_id uuid not null,
  amount_cents bigint not null,
  percentage numeric(9,4),
  shares integer,
  status text not null,
  check (amount_cents >= 0),
  check (percentage between 0 and 100),
  check (shares > 0),
  check (status in ('PENDING','SETTLED')),
  unique (expense_id,user_id)
);

create table cofrin.group_fund_movements (
  id text primary key,
  expense_id text not null,
  type text not null,
  amount_cents bigint not null,
  date date not null,
  description text not null,
  created_at timestamptz not null,
  check (amount_cents > 0),
  check (type='EXPENSE'),
  unique (expense_id)
);

create table cofrin.settlements (
  id text primary key,
  group_id text not null,
  from_user_id uuid not null,
  to_user_id uuid not null,
  amount_cents bigint not null,
  status text,
  created_at timestamptz,
  settled_at timestamptz,
  check (amount_cents > 0),
  check (from_user_id <> to_user_id),
  check (status is null or status in ('SUGGESTED','PENDING','PAID','CANCELLED'))
);

create table cofrin.user_preferences (
  id uuid primary key,
  hidden boolean not null,
  compact boolean not null
);

alter table cofrin.accounts add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.credit_cards add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.piggy_banks add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.groups add foreign key (owner_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (category_id) references cofrin.categories(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (credit_card_id) references cofrin.credit_cards(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (parent_transaction_id) references cofrin.transactions(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (source_account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (destination_account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (source_piggy_bank_id) references cofrin.piggy_banks(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (destination_piggy_bank_id) references cofrin.piggy_banks(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (destination_group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.transactions add foreign key (destination_credit_card_id) references cofrin.credit_cards(id) deferrable initially deferred;

alter table cofrin.budgets add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.budgets add foreign key (category_id) references cofrin.categories(id) deferrable initially deferred;

alter table cofrin.invoice_payments add foreign key (card_id) references cofrin.credit_cards(id) deferrable initially deferred;

alter table cofrin.invoice_payments add foreign key (account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.invoice_payments add foreign key (transaction_id) references cofrin.transactions(id) deferrable initially deferred;

alter table cofrin.notifications add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.friend_requests add foreign key (sender_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.friend_requests add foreign key (receiver_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.friendships add foreign key (user_a) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.friendships add foreign key (user_b) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.conversations add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.conversation_members add foreign key (conversation_id) references cofrin.conversations(id) deferrable initially deferred;

alter table cofrin.conversation_members add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.messages add foreign key (conversation_id) references cofrin.conversations(id) deferrable initially deferred;

alter table cofrin.messages add foreign key (sender_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.audit_logs add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.audit_attributes add foreign key (audit_id) references cofrin.audit_logs(id) deferrable initially deferred;

alter table cofrin.piggy_movements add foreign key (piggy_bank_id) references cofrin.piggy_banks(id) deferrable initially deferred;

alter table cofrin.piggy_movements add foreign key (account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.piggy_movements add foreign key (transaction_id) references cofrin.transactions(id) deferrable initially deferred;

alter table cofrin.group_members add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.group_members add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.group_contributions add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.group_contributions add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.group_contributions add foreign key (source_account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.group_contributions add foreign key (financial_transaction_id) references cofrin.transactions(id) deferrable initially deferred;

alter table cofrin.group_expenses add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.group_expenses add foreign key (paid_by_user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.group_expenses add foreign key (source_account_id) references cofrin.accounts(id) deferrable initially deferred;

alter table cofrin.group_expenses add foreign key (financial_transaction_id) references cofrin.transactions(id) deferrable initially deferred;

alter table cofrin.group_expense_splits add foreign key (expense_id) references cofrin.group_expenses(id) deferrable initially deferred;

alter table cofrin.group_expense_splits add foreign key (user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.group_fund_movements add foreign key (expense_id) references cofrin.group_expenses(id) deferrable initially deferred;

alter table cofrin.settlements add foreign key (group_id) references cofrin.groups(id) deferrable initially deferred;

alter table cofrin.settlements add foreign key (from_user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.settlements add foreign key (to_user_id) references cofrin.profiles(user_id) deferrable initially deferred;

alter table cofrin.user_preferences add foreign key(id) references cofrin.profiles(user_id) deferrable initially deferred;

create table cofrin.rate_limits(id text primary key,window_started_at timestamptz not null,attempts integer not null check(attempts>0));

insert into cofrin.categories(id,name) values ('salary','salary'),('freelance','freelance'),('reimbursement','reimbursement'),('food','food'),('housing','housing'),('transport','transport'),('health','health'),('subscriptions','subscriptions'),('leisure','leisure'),('education','education'),('shopping','shopping'),('transfer','transfer'),('other','other'),('other_income','other_income'),('group','group'),('invoice','invoice'),('savings','savings');

alter table cofrin.persistence_metadata enable row level security;

revoke all on cofrin.persistence_metadata from anon,authenticated,public;

grant select,insert,update,delete on cofrin.persistence_metadata to cofrin_api;

create policy backend_only on cofrin.persistence_metadata to cofrin_api using (true) with check (true);

alter table cofrin.categories enable row level security;

revoke all on cofrin.categories from anon,authenticated,public;

grant select,insert,update,delete on cofrin.categories to cofrin_api;

create policy backend_only on cofrin.categories to cofrin_api using (true) with check (true);

alter table cofrin.accounts enable row level security;

revoke all on cofrin.accounts from anon,authenticated,public;

grant select,insert,update,delete on cofrin.accounts to cofrin_api;

create policy backend_only on cofrin.accounts to cofrin_api using (true) with check (true);

alter table cofrin.credit_cards enable row level security;

revoke all on cofrin.credit_cards from anon,authenticated,public;

grant select,insert,update,delete on cofrin.credit_cards to cofrin_api;

create policy backend_only on cofrin.credit_cards to cofrin_api using (true) with check (true);

alter table cofrin.piggy_banks enable row level security;

revoke all on cofrin.piggy_banks from anon,authenticated,public;

grant select,insert,update,delete on cofrin.piggy_banks to cofrin_api;

create policy backend_only on cofrin.piggy_banks to cofrin_api using (true) with check (true);

alter table cofrin.groups enable row level security;

revoke all on cofrin.groups from anon,authenticated,public;

grant select,insert,update,delete on cofrin.groups to cofrin_api;

create policy backend_only on cofrin.groups to cofrin_api using (true) with check (true);

alter table cofrin.transactions enable row level security;

revoke all on cofrin.transactions from anon,authenticated,public;

grant select,insert,update,delete on cofrin.transactions to cofrin_api;

create policy backend_only on cofrin.transactions to cofrin_api using (true) with check (true);

alter table cofrin.budgets enable row level security;

revoke all on cofrin.budgets from anon,authenticated,public;

grant select,insert,update,delete on cofrin.budgets to cofrin_api;

create policy backend_only on cofrin.budgets to cofrin_api using (true) with check (true);

alter table cofrin.invoice_payments enable row level security;

revoke all on cofrin.invoice_payments from anon,authenticated,public;

grant select,insert,update,delete on cofrin.invoice_payments to cofrin_api;

create policy backend_only on cofrin.invoice_payments to cofrin_api using (true) with check (true);

alter table cofrin.notifications enable row level security;

revoke all on cofrin.notifications from anon,authenticated,public;

grant select,insert,update,delete on cofrin.notifications to cofrin_api;

create policy backend_only on cofrin.notifications to cofrin_api using (true) with check (true);

alter table cofrin.friend_requests enable row level security;

revoke all on cofrin.friend_requests from anon,authenticated,public;

grant select,insert,update,delete on cofrin.friend_requests to cofrin_api;

create policy backend_only on cofrin.friend_requests to cofrin_api using (true) with check (true);

alter table cofrin.friendships enable row level security;

revoke all on cofrin.friendships from anon,authenticated,public;

grant select,insert,update,delete on cofrin.friendships to cofrin_api;

create policy backend_only on cofrin.friendships to cofrin_api using (true) with check (true);

alter table cofrin.conversations enable row level security;

revoke all on cofrin.conversations from anon,authenticated,public;

grant select,insert,update,delete on cofrin.conversations to cofrin_api;

create policy backend_only on cofrin.conversations to cofrin_api using (true) with check (true);

alter table cofrin.conversation_members enable row level security;

revoke all on cofrin.conversation_members from anon,authenticated,public;

grant select,insert,update,delete on cofrin.conversation_members to cofrin_api;

create policy backend_only on cofrin.conversation_members to cofrin_api using (true) with check (true);

alter table cofrin.messages enable row level security;

revoke all on cofrin.messages from anon,authenticated,public;

grant select,insert,update,delete on cofrin.messages to cofrin_api;

create policy backend_only on cofrin.messages to cofrin_api using (true) with check (true);

alter table cofrin.audit_logs enable row level security;

revoke all on cofrin.audit_logs from anon,authenticated,public;

grant select,insert,update,delete on cofrin.audit_logs to cofrin_api;

create policy backend_only on cofrin.audit_logs to cofrin_api using (true) with check (true);

alter table cofrin.audit_attributes enable row level security;

revoke all on cofrin.audit_attributes from anon,authenticated,public;

grant select,insert,update,delete on cofrin.audit_attributes to cofrin_api;

create policy backend_only on cofrin.audit_attributes to cofrin_api using (true) with check (true);

alter table cofrin.piggy_movements enable row level security;

revoke all on cofrin.piggy_movements from anon,authenticated,public;

grant select,insert,update,delete on cofrin.piggy_movements to cofrin_api;

create policy backend_only on cofrin.piggy_movements to cofrin_api using (true) with check (true);

alter table cofrin.group_members enable row level security;

revoke all on cofrin.group_members from anon,authenticated,public;

grant select,insert,update,delete on cofrin.group_members to cofrin_api;

create policy backend_only on cofrin.group_members to cofrin_api using (true) with check (true);

alter table cofrin.group_contributions enable row level security;

revoke all on cofrin.group_contributions from anon,authenticated,public;

grant select,insert,update,delete on cofrin.group_contributions to cofrin_api;

create policy backend_only on cofrin.group_contributions to cofrin_api using (true) with check (true);

alter table cofrin.group_expenses enable row level security;

revoke all on cofrin.group_expenses from anon,authenticated,public;

grant select,insert,update,delete on cofrin.group_expenses to cofrin_api;

create policy backend_only on cofrin.group_expenses to cofrin_api using (true) with check (true);

alter table cofrin.group_expense_splits enable row level security;

revoke all on cofrin.group_expense_splits from anon,authenticated,public;

grant select,insert,update,delete on cofrin.group_expense_splits to cofrin_api;

create policy backend_only on cofrin.group_expense_splits to cofrin_api using (true) with check (true);

alter table cofrin.group_fund_movements enable row level security;

revoke all on cofrin.group_fund_movements from anon,authenticated,public;

grant select,insert,update,delete on cofrin.group_fund_movements to cofrin_api;

create policy backend_only on cofrin.group_fund_movements to cofrin_api using (true) with check (true);

alter table cofrin.settlements enable row level security;

revoke all on cofrin.settlements from anon,authenticated,public;

grant select,insert,update,delete on cofrin.settlements to cofrin_api;

create policy backend_only on cofrin.settlements to cofrin_api using (true) with check (true);

alter table cofrin.user_preferences enable row level security;

revoke all on cofrin.user_preferences from anon,authenticated,public;

grant select,insert,update,delete on cofrin.user_preferences to cofrin_api;

create policy backend_only on cofrin.user_preferences to cofrin_api using (true) with check (true);

alter table cofrin.rate_limits enable row level security;

revoke all on cofrin.rate_limits from anon,authenticated,public;

grant select,insert,update,delete on cofrin.rate_limits to cofrin_api;

create policy backend_only on cofrin.rate_limits to cofrin_api using (true) with check (true);

grant select,insert,update on cofrin.profiles to cofrin_api;

create policy backend_profile_access on cofrin.profiles to cofrin_api using (true) with check (true);

drop index if exists cofrin.cofrin_sessions_user_id_idx;

comment on schema cofrin is 'Cofrin: normalized relational data; financial values in integer cents; no business triggers or standalone indexes.';
