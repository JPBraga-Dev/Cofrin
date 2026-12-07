# Autenticação Cofrin no Supabase compartilhado

## Decisão e escopo

O usuário autorizou usar o projeto existente `xrmiiwzczcijobapxhga`, após conhecer o compartilhamento de Auth e os limites do plano gratuito. Integrar cadastro, confirmação de e-mail, login, recuperação, troca de senha e sessões. Criar o schema `cofrin` para perfis e registros de sessões. Os dados financeiros e arquivos de mídia continuam no adapter atual; esta etapa não promete persistência financeira no Supabase.

## Abordagens

Projeto dedicado foi tentado e bloqueado pelo limite gratuito. O usuário escolheu compartilhar o projeto com schema separado. Dentro dessa abordagem, a implementação usa Express como intermediário do SDK Supabase, com cookies HttpOnly exclusivos do Cofrin, preservando a interface HTTP existente. Um SDK no navegador exigiria mudar todo o transporte de autenticação e exporia tokens ao JavaScript; a escolha de implementação é manter cookies.

## Contratos e proteção

- `AUTH_PROVIDER=supabase` ativa o provider; `local` mantém os testes e instalações anteriores explícitos. Configuração incompleta falha ao iniciar, sem fallback de senha.
- `@supabase/ssr` cria um cliente por requisição, usa PKCE, atualiza cookies e valida identidade com `auth.getUser()`. Somente chave publishable; nenhuma service role.
- Um usuário Supabase precisa de perfil Cofrin para acessar a API. Apenas login no Integriscale não cria esse perfil. Cadastro e callback de confirmação fazem adesão explícita com nome e username validados; metadata nunca fornece papel ou autorização.
- Cadastro sem sessão retorna confirmação pendente. Callback valida código PKCE e redireciona somente para destinos fixos. Recuperação requer sessão validada e perfil Cofrin antes de atualizar senha.
- Perfis ficam em `cofrin.profiles`; sessões em `cofrin.sessions`, com RLS e funções `public.cofrin_*` SECURITY INVOKER para acesso via Data API sem expor o schema. Username é público; e-mail e credenciais não ficam em perfis.
- Sessões Cofrin revogadas não podem ser reativadas. Encerrar outras sessões revoga somente os registros Cofrin, sem logout global do Integriscale. Logout usa scope local.
- O estado local é materializado pelo UUID Supabase, nunca vinculado automaticamente por e-mail. Conflitos com contas locais antigas exigem migração explícita.
- Perfis remotos são a autoridade de identidade. As alterações de nome, username e bio são persistidas no Supabase; mídia e razão financeiro permanecem locais.
- Configurações globais de Auth e políticas/tabelas do Integriscale serão preservadas. URLs de callback precisam estar autorizadas no painel de Auth; a configuração deve ser verificada, e eventual etapa manual deve ser declarada.

## Verificação

Testes de API com Supabase simulado para confirmação pendente, identidade inválida, ausência de perfil, sessão revogada, erros de rede, isolamento de sessões e conflitos. Testes de UI para cadastro pendente. Build, lint e suíte existente. No Supabase, verificar schema, RLS, grants, funções e avisos antes/depois; testar acesso anônimo e isolamento de usuários com transações descartadas. Não criar usuários reais ou enviar e-mails a terceiros durante testes.
