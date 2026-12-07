# Supabase do Cofrin

O projeto `xrmiiwzczcijobapxhga` é compartilhado com Integriscale. A integração de Auth usa o schema `cofrin` e funções `public.cofrin_*` SECURITY INVOKER; não altera tabelas do Integriscale.

- `migrations/20261207132701_cofrin_shared_auth.sql`: migração aditiva de perfis e sessões, aplicada ao projeto em 07/12/2026.
- `tests/cofrin_auth_rls.sql`: valida permissões, propriedade e revogação em transação descartada por ROLLBACK, sem envio de e-mail.
- `schema.sql` e migrations `0001`/`0002`: referência histórica anterior à integração. Não aplicar no projeto compartilhado.

A conexão usa `AUTH_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` e `AUTH_COOKIE_SECRET` no backend. Finanças e arquivos continuam no adapter atual; `DATA_SOURCE=supabase` permanece não implementado.

Leia [a configuração completa](../docs/supabase-auth.md) antes de publicar. Não execute um push de todas as migrations históricas neste projeto.
