# Cofrin

Gestão financeira pessoal e compartilhada com contas, lançamentos, orçamento mensal, cartões e faturas, porquinhos, grupos, perfil e conversas.

## Estado do projeto

O produto roda com React e uma API Express, sem usuários ou valores de demonstração. Cada cadastro recebe uma conta própria com saldo zero. A publicação para testes usa Vercel Hobby e Render Free, sem disco pago: os dados são temporários e somem quando a API reinicia. Localmente, `DATABASE_FILE` permite persistir dados e sessões em arquivo com gravação atômica. O contrato PostgreSQL está em `supabase/schema.sql`, mas o adapter relacional e RabbitMQ ainda são etapas futuras; não habilite `DATA_SOURCE=supabase` ou `postgres`.

## Stack e arquitetura

- Frontend: React 18, TypeScript, Vite, React Router, Framer Motion, Lucide, Recharts e Zod.
- Backend: Node.js, Express 5, TypeScript, Zod, Argon2id, Sharp e Vitest.
- Fluxo: rota → controller → service → repository.
- Autenticação: própria do Cofrin, com cookie `HttpOnly`, sessão revogável, validade absoluta de 7 dias e inatividade máxima de 24 horas.
- Dinheiro: regras executadas em centavos inteiros; valores decimais existem apenas nas bordas da API e da interface.

## Onde encontrar cada coisa

A estrutura foi reduzida para evitar pastas técnicas espalhadas. Para alterar uma tela, abra `frontend/src/pages`; para componentes visuais reutilizáveis, use `frontend/src/components`; e para tudo que conecta o aplicativo (API, tipos, autenticação, estado e formatação), use `frontend/src/app`.

No servidor, `backend/src/http` reúne rotas, controllers e proteções HTTP; `backend/src/core` concentra tipos, validações, dinheiro e erros; os serviços de negócio ficam em `backend/src/services`; e os dados/adapters ficam em `backend/src/data` e `backend/src/repositories`.

## Executar localmente

Requisitos: Node.js 22+ e npm 10+.

```powershell
cd C:\Users\BragaBook\Documents\GitHub\Cofrin
npm install
Copy-Item backend\.env.example backend\.env
npm run dev
```

Abra [http://localhost:5173](http://localhost:5173). A API responde em [http://localhost:3001/api/health](http://localhost:3001/api/health).

Crie sua conta em `/register`. Não existe acesso de demonstração habilitado por padrão. Os testes usam fixtures isoladas; para demonstração local explícita, use `SEED_DEMO_DATA=true` sem `DATABASE_FILE`, fora de produção. Não reutilize fixtures em uma base de teste do grupo.

Se uma porta estiver ocupada, encerre o processo anterior antes de iniciar outra instância. Não abra uma segunda cópia do backend na porta 3001.

## Variáveis de ambiente

Os scripts do backend carregam `backend/.env` quando ele existe. Para configurar o ambiente local:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Backend:

- `PORT`: porta HTTP, padrão `3001`.
- `ALLOWED_ORIGINS`: origens CORS separadas por vírgula.
- `PUBLIC_APP_ORIGIN`: origem usada em links de recuperação.
- `PUBLIC_API_ORIGIN`: origem usada nas URLs de avatar e capa.
- `AUTH_PROVIDER`: `supabase` para a integração real; `local` para instalações anteriores e testes.
- `AUTH_COOKIE_SECRET`: segredo estável de pelo menos 32 caracteres para proteger a recuperação por cookie assinado.
- `PASSWORD_RESET_WEBHOOK_URL`: entrega de recuperação somente quando `AUTH_PROVIDER=local`.
- `DATA_SOURCE`: `file` para persistência local; `memory` para a prévia gratuita; `mock` somente em execução local descartável.
- `DATABASE_FILE`: caminho do arquivo persistente; omitir na prévia gratuita.
- `TEMPORARY_PREVIEW`: `true` permite a publicação descartável em memória, sem disco.
- `MEDIA_STORAGE_PATH`: diretório persistente de avatar e capa.
- `SEED_DEMO_DATA`: padrão `false`; `true` é recusado em produção.
- `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`: conexão do backend ao Supabase. Não é necessária service role, e o frontend não recebe tokens no JavaScript.

Frontend:

- `VITE_API_URL`: padrão `/api`; o Vite encaminha ao backend local e a Vercel usa o proxy configurado.
- `frontend/vercel.json` define o proxy para a API Cofrin no Render. Atualize os três destinos se o endereço do serviço mudar.

## Publicar o Cofrin gratuitamente

Siga `docs/deployment.md`. O repositório contém o Blueprint `render.yaml` e a configuração Vercel para o diretório raiz `frontend`. Os arquivos de configuração não significam que uma publicação já foi executada; confirme os URLs reais e o fluxo de cadastro antes de compartilhar.

## Rotas

Públicas: `/login`, `/register`, `/forgot-password` e `/reset-password`.

Autenticadas: `/dashboard`, `/transactions`, `/calendar`, `/cards`, `/piggy-banks`, `/piggy-banks/:id`, `/groups`, `/groups/:id`, `/budgets`, `/budgets/:id`, `/reports`, `/social`, `/profile`, `/u/:username` e `/settings`.

## Regras financeiras importantes

- Transferências não são receita nem despesa.
- Conta→porquinho e conta→grupo são operações vinculadas; não existe o fluxo antigo de “aportar” sem origem.
- Uma despesa paga pelo fundo do grupo reduz somente o fundo compartilhado. Quando o próprio usuário paga, uma conta pessoal explícita é obrigatória. O Cofrin nunca acessa a conta privada de outro membro.
- Compras parceladas são distribuídas por competência da fatura, com soma exata em centavos.
- Pagar fatura cria uma transferência de liquidação e não duplica a despesa da compra.
- Dashboard e orçamentos consideram somente despesas pessoais e o mês selecionado.

## Segurança e mídia

Senhas usam Argon2id. Cookies são `HttpOnly`, `SameSite=Lax` e `Secure` em produção. Recuperação usa tokens de uso único com expiração de 20 minutos; em produção o token só é enviado pelo notificador configurado. O rate limiter em memória é adequado ao modo local e deve ser trocado por armazenamento compartilhado antes de escalar horizontalmente.

Avatar e capa são tratados como mídia pública do perfil. Upload e remoção passam pelo backend, com validação e compensação atômica. Nenhum e-mail ou dado financeiro faz parte do caminho público da imagem.

## Qualidade

```powershell
npm run lint
npm run build
npm test
npm run test:e2e
```

Os testes unitários e de integração cobrem autenticação, autorização, centavos, ledger de contas/grupos, divisão, orçamento, social, faturas e componentes críticos. O Playwright cobre login, proteção de rotas, navegação principal e logout em desktop e mobile. Na primeira execução do E2E, instale o navegador com `npx playwright install chromium`.

## Pacote portátil

```powershell
npm run package:source
```

O comando gera `cofrin-source.zip` somente com fontes, configurações, documentação e lockfile. Ele exclui `.git`, `node_modules`, builds, armazenamento de uploads, relatórios de teste, logs, caches e segredos. Após extrair em outra máquina: `npm install`, `npm run build`, `npm test` e `npm run dev`.

## Banco futuro

O Supabase Auth está integrado por cookies HttpOnly e PKCE. A migration `supabase/migrations/20261207132701_cofrin_shared_auth.sql` cria perfis e sessões em `cofrin`, preservando o Integriscale no projeto compartilhado. Veja [docs/supabase-auth.md](docs/supabase-auth.md) para configuração e limites. Finanças e mídia continuam no armazenamento atual.

`supabase/schema.sql` é uma referência anterior para um futuro adapter financeiro relacional; não deve ser aplicada no projeto compartilhado junto desta integração.
