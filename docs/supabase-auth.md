# Supabase Auth no Cofrin

## Configuração

Projeto compartilhado: `xrmiiwzczcijobapxhga`. Perfis e sessões Cofrin usam o schema `cofrin`; a base de usuários e as configurações de Auth pertencem ao projeto inteiro. A migration aditiva não altera tabelas/políticas do Integriscale. Nenhuma credencial privilegiada foi adicionada.

O `backend/.env` local está configurado com `AUTH_PROVIDER=supabase`, URL e chave publishable; o segredo de cookie foi gerado localmente. Esses arquivos são ignorados pelo Git. Para outra instalação, configure as mesmas variáveis a partir de `.env.example`, incluindo `PUBLIC_APP_ORIGIN` com a origem do frontend. O servidor recusa configuração Supabase incompleta e exige um segredo estável com pelo menos 32 caracteres em produção.

No painel **Authentication → URL Configuration → Redirect URLs**, autorize os dois destinos exatos abaixo para desenvolvimento:

```
http://localhost:5173/api/auth/callback?flow=signup
http://localhost:5173/api/auth/callback?flow=recovery
```

Para publicação, repita ambos com o domínio HTTPS final do frontend Cofrin. Mantenha o Site URL e quaisquer URLs do Integriscale. Evite wildcards de domínio. Use o mesmo navegador e origem para pedir e abrir os links: o fluxo PKCE guarda seu verificador em um cookie HttpOnly. Sem a URL permitida, o Supabase pode retornar ao Site URL padrão e o fluxo não será concluído no Cofrin.

O código e o banco estão integrados; as URLs acima ainda precisam ser autorizadas no painel. A publicação na Vercel/Render também exige aplicar as variáveis e publicar a alteração; modificar `render.yaml` não atualiza um serviço existente por si só.

## Fluxos

- Cadastro novo usa Supabase signUp e apresenta confirmação pendente quando o projeto exige e-mail verificado. Não entra no dashboard antes da confirmação.
- Conta já existente no projeto compartilhado pode ativar o Cofrin em **Criar conta**, comprovando sua senha. Login simples não cria perfil Cofrin automaticamente.
- Somente perfil Cofrin persistido concede acesso à API. Nome e username de metadata são dados de apresentação, nunca papéis ou permissões.
- A API valida a identidade no Supabase com getUser antes de ler o token para identificar a sessão. Cookies exclusivos do Cofrin são HttpOnly, SameSite=Lax e Secure em produção.
- Logout usa `scope: local`. “Encerrar outras sessões” atualiza apenas o registro Cofrin, sem logout global do Integriscale. Sessões revogadas não podem voltar com refresh.
- Recuperação exige callback PKCE, perfil Cofrin e uma autorização em cookie assinado. A redefinição encerra as sessões Cofrin. A troca de senha comum também exige a senha atual.
- **A senha é compartilhada:** alterar a senha da mesma identidade Supabase afeta os outros aplicativos que usam essa identidade. A tela de segurança informa isso.
- Contas locais antigas não são vinculadas por e-mail. Um conflito retorna `ACCOUNT_MIGRATION_REQUIRED`; a migração de dados precisa ser planejada separadamente.

## Persistência e entrega

Perfis e sessões persistem no Supabase. Finanças e mídia permanecem em arquivo local ou memória da prévia gratuita. Uma reinicialização da API em memória recria a identidade/conta zerada; não restaura os lançamentos anteriores.

O provedor padrão de e-mail do Supabase tem restrições de destinatários e limites baixos. Para cadastrar outras pessoas, configure e valide SMTP próprio no projeto antes de compartilhar o app. O código usa o envio do Supabase, sem `PASSWORD_RESET_WEBHOOK_URL` no provider Supabase. Não foi enviado e-mail a usuários durante a verificação.

## Evidências de 07/12/2026

- 77 testes backend e 10 frontend passaram; build e lint passaram.
- RLS real passou: anonimato, propriedade de perfil/sessão, sessão forjada e revogação permanente.
- Teste com Supabase real passou: conta Auth sem perfil bloqueada, adesão explícita, login, saldo zero, perfil persistido, duas sessões, revogação e logout. Usuário descartável foi removido ao final; nenhum e-mail foi enviado.
- Checagens de segurança, performance e saúde concluíram sem novos avisos. Dois avisos anteriores referem-se à função existente `public.rls_auto_enable()`; ela não foi alterada por esta integração.
- `npm audit` ainda aponta vulnerabilidades nas dependências de desenvolvimento Vitest/tinypool já existentes. Não foi feito upgrade maior do runner nesta integração.
