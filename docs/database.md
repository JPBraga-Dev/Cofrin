# Banco de dados

A autenticação usa Supabase Auth quando `AUTH_PROVIDER=supabase`. No projeto compartilhado com Integriscale, `cofrin.profiles` contém identidades públicas do Cofrin e `cofrin.sessions` controla suas sessões. Ambas têm RLS; as funções `public.cofrin_*` usam SECURITY INVOKER e respeitam as permissões do usuário autenticado. Nenhuma service role é necessária.

Ter uma identidade Supabase não concede acesso ao Cofrin: é preciso ativar um perfil pelo cadastro, comprovando a senha ou confirmando o e-mail. O vínculo com o estado da API usa o UUID Supabase, sem associar contas locais antigas automaticamente por e-mail.

As finanças ainda usam o adapter de arquivo (`DATABASE_FILE`) ou memória na prévia gratuita. O razão pessoal (`PERSONAL`) é separado do compartilhado (`SHARED`), e os serviços mantêm verificações de usuário/membro. Finanças não são persistidas pelo schema `cofrin` nesta etapa. Mídia também continua no armazenamento local.

`supabase/schema.sql` registra um modelo financeiro anterior, com autenticação própria e valores bigint em centavos. Não aplique esse arquivo nem as migrations históricas `0001`/`0002` no projeto compartilhado. A única migration desta integração é `20261207132701_cofrin_shared_auth.sql`.

Veja [supabase-auth.md](supabase-auth.md) para configuração e validação.
