# Publicação gratuita do Cofrin

O frontend usa o plano Hobby da Vercel e a API usa uma instância Free do Render, sem disco pago. O código vem de `JPBraga-Dev/Cofrin`, branch `main`. Os projetos e serviços devem usar o nome Cofrin, com configurações próprias; não copiar variáveis nem credenciais do Elo Social.

As identidades, perfis e registros de sessões do Cofrin ficam no Supabase quando `AUTH_PROVIDER=supabase`. Finanças e imagens desta prévia continuam descartáveis e são apagadas quando a API reinicia ou é publicada novamente. O adapter financeiro PostgreSQL e RabbitMQ ainda não estão implementados.

## Backend no Render

Criar um **Web Service**, usando o repositório público `https://github.com/JPBraga-Dev/Cofrin`, branch `main` e plano **Free**. Usar os valores abaixo, também declarados em `render.yaml`:

| Campo | Valor |
| --- | --- |
| Nome | `cofrin-api-jpbraga` |
| Runtime | Node |
| Root Directory | vazio (raiz do monorepo) |
| Build Command | `npm ci --include=dev && npm run build --workspace backend` |
| Start Command | `npm run start --workspace backend` |
| Health Check Path | `/api/health` |
| Instâncias | 1 |
| Disco | nenhum |

| Variável | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `DATA_SOURCE` | `memory` |
| `TEMPORARY_PREVIEW` | `true` |
| `SEED_DEMO_DATA` | `false` |
| `AUTH_PROVIDER` | `supabase` |
| `SUPABASE_URL` | `https://xrmiiwzczcijobapxhga.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | chave publishable do projeto, nunca service role |
| `AUTH_COOKIE_SECRET` | segredo estável gerado pelo Render, pelo menos 32 caracteres |
| `PUBLIC_APP_ORIGIN` | origem HTTPS final do frontend Cofrin |
| `PUBLIC_API_ORIGIN` | a mesma origem do frontend, para mídia pelo proxy |
| `ALLOWED_ORIGINS` | a mesma origem do frontend, sem barra final |

Não configurar `DATABASE_FILE` nem contratar disco nesta modalidade. `PORT` é fornecida pelo Render. Confirmar que o endereço real do serviço responde a `/api/health` com `service: cofrin-api` antes de configurar o proxy.

## Frontend na Vercel

Usar o projeto **cofrin-jpbraga**, plano **Hobby**, conectado ao mesmo repositório e à branch `main`. Se ele já existir, corrigir esse projeto em vez de criar uma duplicata.

1. Selecionar `frontend` como **Root Directory** e permitir acesso aos arquivos do monorepo fora dessa pasta.
2. `frontend/vercel.json` encaminha a API e a mídia para `https://cofrin-api-jpbraga.onrender.com`, endereço confirmado no Render. Se o serviço mudar, atualizar os três destinos no arquivo.
3. A configuração JSON define instalação `npm ci --include=dev --prefix ..`, build `npm run build` e saída `dist`. Não depende de variável para gerar os destinos do proxy.
4. Manter `VITE_API_URL=/api` ou omitir a variável. O proxy encaminha `/api`, `/avatars` e `/covers` ao Render; as rotas da aplicação usam `index.html`.
5. Publicar novamente depois de configurar a variável. Confirmar que o domínio final coincide com as três variáveis de origem do backend.

## Validação antes de compartilhar

- Conferir o status de publicação nos dois provedores e `/api/health` pelo domínio do frontend.
- Abrir `/register`, criar uma conta e verificar saldo zero e ausência de dados fictícios.
- Registrar uma receita na conta criada, sair e entrar novamente.
- Criar outra conta e confirmar que os lançamentos privados da primeira não aparecem.
- Abrir `/dashboard` diretamente e recarregar para conferir as rotas da aplicação.
- Validar envio/leitura de imagem e sessão pelo proxy, com cookie HttpOnly/Secure.
- Repetir o fluxo no celular. Informar aos participantes que os dados são temporários.

Excluir os serviços antigos do Elo Social somente após validar o Cofrin e confirmar a exclusão permanente. Um push no GitHub e os arquivos de configuração, isoladamente, não comprovam publicação.

## Limites e evolução

A API gratuita pode suspender por inatividade e demorar na primeira requisição. Não adicionar recursos pagos nem cartão para esta prévia. Conferir os limites vigentes nas telas dos provedores antes de criar recursos.

Confirmação de e-mail e recuperação de senha usam Supabase Auth. Adicione as URLs exatas de callback do frontend à lista permitida no painel, preservando o Site URL e as URLs do Integriscale. Confira [supabase-auth.md](supabase-auth.md), incluindo os limites de entrega de e-mail e a configuração SMTP. Notificações usam o fluxo síncrono atual.

O adapter de arquivo continua disponível para uso local. Uma futura publicação persistente exige armazenamento apropriado, backups e nova decisão de infraestrutura; apontar `DATABASE_FILE` para uma pasta temporária não torna os dados persistentes.
