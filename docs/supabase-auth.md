# Supabase Auth no Cofrin

O Supabase Auth guarda e-mails e senhas, confirma cadastros e envia os e-mails de confirmação e de recuperação de senha. O navegador nunca fala com o Supabase: o backend faz as chamadas e guarda os tokens em cookies `HttpOnly` (`cofrin_access` e `cofrin_refresh`). Perfil, contas e finanças continuam no Cofrin, com o mesmo `id` do usuário no Supabase; se a prévia gratuita perder a memória, o perfil é recriado no próximo acesso a partir dos dados do cadastro. Os lançamentos e as demais finanças não voltam, porque nunca foram para o Supabase.

`AUTH_PROVIDER=local` mantém a autenticação própria (Argon2id + sessão revogável). Ela é usada pelos testes automatizados e serve para desenvolver sem internet. As contas de um provedor não existem no outro.

## 1. Criar o projeto

1. Crie um projeto em [supabase.com](https://supabase.com) (plano Free).
2. Em **Project Settings → API**, copie:
   - **Project URL** → `SUPABASE_URL`;
   - chave **anon**/**publishable** → `SUPABASE_ANON_KEY`;
   - chave **service_role**/**secret** → `SUPABASE_SERVICE_ROLE_KEY`. Ela dá acesso administrativo: fica só no `backend/.env` e no painel do Render. Nunca coloque essa chave no frontend, no Git nem em mensagens.

## 2. Configurar a autenticação (painel do Supabase)

Em **Authentication**:

- **Sign In / Providers → Email**: deixe **Confirm email** ligado. Em **Minimum password length**, use 10, a mesma regra do Cofrin.
- **URL Configuration**:
  - **Site URL**: o endereço do frontend publicado (ex.: `https://cofrin-jpbraga.vercel.app`);
  - **Redirect URLs**: adicione `http://localhost:5173/**` e `https://<frontend publicado>/**`. Um endereço fora desta lista faz o Supabase trocar o link pelo Site URL, e o link do e-mail para de funcionar.
- **Emails → Templates** (opcional; o painel só permite editar depois de configurar um SMTP próprio): o Cofrin aceita o link padrão do Supabase, que volta ao site com a sessão no fragmento da URL (`#access_token=…`). A redefinição de senha só aceita uma sessão aberta por um link de e-mail na última hora (o Supabase marca essas sessões como `otp`); uma sessão de login com senha não troca a senha. Com SMTP próprio, prefira trocar o link dos dois modelos pelo formato abaixo, que não expõe a sessão na URL:
  - **Confirm signup**:
    ```html
    <h2>Confirme seu e-mail</h2>
    <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email">Ativar minha conta no Cofrin</a></p>
    ```
  - **Reset password**:
    ```html
    <h2>Redefinir senha</h2>
    <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Criar uma nova senha</a></p>
    ```

## 3. Envio de e-mails (SMTP)

O servidor de e-mail padrão do Supabase serve apenas para testes: ele só entrega para endereços da equipe do projeto e com limite baixo por hora. Fora disso o Cofrin mostra "O envio de e-mails do Cofrin ainda não está configurado para este endereço". Para cadastrar qualquer pessoa, configure um SMTP próprio em **Authentication → Emails → SMTP Settings**. O Brevo, por exemplo, tem plano gratuito e aceita um remetente confirmado sem domínio próprio. Use host, porta, usuário e senha SMTP do provedor, e um remetente já verificado nele.

## 4. Configurar o Cofrin

`backend/.env` (local):

```env
AUTH_PROVIDER=supabase
SUPABASE_URL=https://<projeto>.supabase.co
SUPABASE_ANON_KEY=<anon/publishable>
SUPABASE_SERVICE_ROLE_KEY=<service_role/secret>
PUBLIC_APP_ORIGIN=http://localhost:5173
```

No Render, as mesmas variáveis (já declaradas em `render.yaml`), com `PUBLIC_APP_ORIGIN` igual ao frontend publicado. Sem elas, a API não inicia e informa a variável que falta.

## Comportamento

| Fluxo | O que acontece |
| --- | --- |
| Cadastro | O @username é reservado no Cofrin e o Supabase envia o e-mail de confirmação; a tela pede para confirmar. Um e-mail já cadastrado recebe a mesma resposta, para não revelar quem tem conta. |
| Confirmação | O link abre `/auth/confirm`, que ativa a conta e já entra no app. O link vale uma vez. |
| Login sem confirmar | Recusado com a opção de reenviar o e-mail. |
| Sessão | O token de acesso é validado no Supabase (com cache de até 30 s, nunca além da validade do token) e renovado automaticamente pelo refresh token. |
| Esqueci a senha | Resposta igual exista ou não a conta. O link abre `/reset-password`; ao salvar, todas as sessões são encerradas. |
| Alterar senha | Confere a senha atual, troca, mantém esta sessão e encerra as demais. |
| Sessões ativas | O Supabase não lista sessões pela API pública: a tela mostra só a atual. "Encerrar outras sessões" funciona. |
