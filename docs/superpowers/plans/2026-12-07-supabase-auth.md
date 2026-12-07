# Supabase Auth Implementation Plan

> **For agentic workers:** Implementar nativamente nesta sessão, seguindo a autorização do usuário para executar a integração.

**Goal:** Usar Supabase Auth no Cofrin, preservando o Integriscale.

**Architecture:** Express com cliente SSR por requisição, cookies HttpOnly e PKCE. Perfis e sessões em schema cofrin, acessados por RPCs com RLS; o adapter financeiro atual permanece.

**Tech Stack:** Express, React, TypeScript, @supabase/ssr, @supabase/supabase-js, PostgreSQL, Vitest.

**Spec:** ../specs/2026-12-07-supabase-auth-design.md

## Global Constraints

- Não alterar tabelas, políticas ou configurações globais do Integriscale.
- Nenhuma credencial privilegiada ou token retornado no JSON da API.
- Não associar contas locais por e-mail sem processo explícito de migração.

## Tarefas

- [ ] Criar migration aditiva: profiles, sessions, RLS e RPCs SECURITY INVOKER. Verificar acesso anon, outro usuário, revogação definitiva e membership.
- [ ] Implementar cliente SSR por requisição, provider explícito e contexto de requisição para repositórios. Validar cookie flags, atualização e falha de configuração.
- [ ] Implementar endpoints de cadastro/login/callback/senha/sessões com erros traduzidos; impedir login de usuários sem perfil Cofrin e cookies locais no provider Supabase.
- [ ] Materializar identidade local por UUID; persistir atualizações de perfil no Supabase sem mudar contratos financeiros.
- [ ] Ajustar UI para confirmação pendente e erros de callback. Preservar fluxos locais dos testes.
- [ ] Aplicar migration no projeto compartilhado, configurar ambiente local e documentar callback/produção. Testar RPCs reais sem deixar usuários ou e-mails de teste.
- [ ] Rodar testes, lint, build e revisar falhas, recursos e limites. Registrar evidência e pendências de hospedagem.

## Review Focus

Cadastro sem sessão não entra no dashboard. Erro de rede não vira credencial inválida. UUID autenticado não herda dados pelo e-mail. Sessão revogada não volta após refresh. Logout de outros dispositivos não afeta o Integriscale. Callback não aceita redirecionamentos arbitrários.
