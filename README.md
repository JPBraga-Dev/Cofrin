# Cofrin

Aplicação web de organização financeira pessoal e compartilhada. O foco social permite encontrar pessoas pelo `@`, criar amizades, conversar e organizar objetivos e despesas em grupo.

## Funcionalidades

- Cadastro, login, confirmação de e-mail, recuperação de senha e gerenciamento de sessões com Supabase Auth.
- Perfil com nome, `@username`, biografia, foto e capa.
- Receitas e despesas, situação de pagamento, saldo por conta, calendário e relatórios.
- Cartões de crédito, compras parceladas, faturas e pagamentos de fatura.
- Orçamentos mensais e cofrinhos com metas, depósitos e retiradas.
- Busca de usuários, solicitações de amizade, conversas e mensagens.
- Grupos com participantes, contribuições, fundo compartilhado, despesas, divisão de valores e acertos.
- Preferências de exibição e notificações dentro da aplicação.

Os valores representam registros de planejamento financeiro. A aplicação não movimenta dinheiro em bancos nem executa Pix.

## Tecnologias e estrutura

| Parte | Implementação |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, React Router, Recharts e Framer Motion |
| API | Node.js, Express 5, TypeScript e Zod |
| Autenticação | Supabase Auth, SDK Supabase e cookies HttpOnly |
| Persistência | PostgreSQL do Supabase, cliente `pg` e transações |
| Imagens | Supabase Storage e processamento com Sharp |
| Testes | Vitest, Testing Library, Supertest, PGlite e Playwright |
| Hospedagem | Frontend na Vercel e API no Render |

```text
frontend/src/        telas, componentes, navegação e cliente da API
frontend/e2e/        testes de navegador em ambiente isolado
backend/src/         API, regras financeiras, serviços sociais e persistência
backend/tests/       testes, fixtures e adaptadores exclusivos de teste
backend/certs/       certificado CA para a conexão PostgreSQL
supabase/migrations/ migrações do banco e políticas de acesso
supabase/tests/      verificações SQL de acesso
scripts/            build, configuração e importação controlada
```

## Executar localmente

Requer Node.js **22 a 24**, npm e acesso ao projeto Supabase configurado. Execute os comandos na raiz do repositório. Os comandos abaixo preservam arquivos `.env` que já existem.

```powershell
npm ci
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (-not (Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

Se os arquivos `.env` já existem, preserve os valores configurados. Preencha os campos do backend antes de iniciar:

| Variável | Uso |
| --- | --- |
| `DATA_SOURCE=supabase` | Persistência obrigatória no PostgreSQL do Supabase |
| `DATABASE_URL` | Conexão da role restrita `cofrin_api`; no pooler, o usuário inclui o identificador do projeto |
| `DATABASE_CA_FILE` | Opcional; o certificado padrão fica em `backend/certs/` |
| `AUTH_PROVIDER=supabase` | Provedor obrigatório de autenticação |
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publishable ou anon; não usar `service_role` |
| `AUTH_COOKIE_SECRET` | Segredo aleatório estável, com pelo menos 32 caracteres em produção |
| `MEDIA_PROVIDER=supabase` | Fotos e capas no Supabase Storage |
| `PUBLIC_APP_ORIGIN` | Origem do frontend; localmente, `http://localhost:5173` |
| `PUBLIC_API_ORIGIN` | Origem da API; localmente, `http://localhost:3001` |
| `ALLOWED_ORIGINS` | Origens permitidas, separadas por vírgula |
| `PORT` | Porta da API; padrão `3001` |

No frontend, mantenha `VITE_API_URL=/api`. O Vite encaminha as requisições à API local. Credenciais de banco e chaves secretas não devem ser adicionadas ao frontend ou ao Git.

```powershell
npm run dev
```

- Frontend: `http://localhost:5173`
- Saúde da API: `http://localhost:3001/api/health`

O servidor da aplicação exige Supabase para autenticação, dados e imagens. Não há fallback de produção para SQLite, arquivo local ou dados de demonstração. As fixtures e os adaptadores antigos dentro de `backend/tests/` são usados somente nos testes isolados.

## Banco e instalação

O contrato atual utiliza o schema `cofrin`, com 28 tabelas relacionais e RLS. As entidades financeiras são gravadas em colunas normais; valores monetários são persistidos em centavos. O Supabase gerencia as contas de autenticação no schema `auth`.

As migrações atuais são:

1. `20261207132701_cofrin_shared_auth.sql`: perfis, sessões e funções de integração com Supabase Auth.
2. `20261208000247_cofrin_relational_3nf.sql`: entidades financeiras e sociais, políticas e role restrita da API.
3. `20261207182340_cofrin_profile_media.sql`: integração de sessões e políticas para imagens.

Os arquivos `0001_initial.sql`, `0002_social.sql`, `schema.sql` e `seed.sql` pertencem ao histórico da arquitetura anterior. Foram preservados como código do projeto; **não substituem as migrações atuais e não devem ser reaplicados sobre o banco em uso**.

Em uma instalação nova, a migração de autenticação deve existir antes do script de configuração. Com uma conexão administrativa fornecida localmente por `COFRIN_ADMIN_DATABASE_URL`, `npm run setup:supabase` pode preparar a persistência, as políticas de mídia e uma credencial da role `cofrin_api`, salvando a conexão em `backend/.env`. O script recusa substituir uma credencial já ativa sem uma opção explícita de rotação. Não o execute apenas para iniciar a aplicação.

## Confirmação e recuperação por e-mail

Em produção, o Site URL do Supabase é `https://cofrin-jpbraga.vercel.app`. Os callbacks usados pela API precisam estar na lista de redirecionamentos permitidos:

```text
https://cofrin-jpbraga.vercel.app/api/auth/callback?flow=signup
https://cofrin-jpbraga.vercel.app/api/auth/callback?flow=recovery
```

Como o projeto Supabase também pode atender outras aplicações, preserve as URLs já autorizadas. Os links devem ser abertos no navegador em que foram solicitados, pois o fluxo utiliza PKCE.

O envio padrão do Supabase é limitado e restrito a destinatários autorizados. O Brevo foi escolhido como alternativa de SMTP, mas sua configuração e a entrega real a usuários externos ainda precisam ser concluídas. Veja as [restrições oficiais do SMTP do Supabase](https://supabase.com/docs/guides/auth/auth-smtp).

## Verificação

```powershell
npm test
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Os testes de navegador iniciam um frontend e uma API próprios com dados isolados de teste. Eles não cadastram usuários nem gravam valores no projeto Supabase real. Se as portas padrão estiverem ocupadas:

```powershell
$env:E2E_PORT="5185"
$env:E2E_API_PORT="3015"
npm run test:e2e
```

Os testes de e-mail simulam o servidor Auth usando o SDK instalado; isso verifica o fluxo de confirmação e recuperação, mas não comprova entrega de mensagens por SMTP.

### Resultado da revisão de 09/12/2026

A revisão foi dividida entre 10 workers, seguida de uma execução geral das correções integradas.

| Verificação | Resultado |
| --- | --- |
| Backend: regras, API, autenticação, persistência, mídia e segurança | 151 testes passaram |
| Frontend: componentes, estado, seletores e exportação CSV | 21 testes passaram |
| Navegador: desktop e celular | 17 testes passaram; 1 caso duplicado ignorado |
| Responsividade | Matriz de 8 tamanhos, sem cortes horizontais nas páginas verificadas |
| TypeScript, build e ESLint | Passaram |
| Dependências de produção | Nenhuma vulnerabilidade reportada por `npm audit --omit=dev` |
| PostgreSQL real, em modo somente leitura | 28 tabelas com RLS, 55 chaves estrangeiras e contrato de colunas validado |
| Pacote de código-fonte | README e 5 migrações preservados; sem `.env` privados ou caches |

O navegador percorreu dashboard, lançamentos, calendário, cartões, cofrinhos, grupos, orçamentos, relatórios, social, perfil próprio, perfil público e configurações, além dos detalhes de cofrinho, grupo e orçamento. A matriz visual duplicada no projeto móvel foi ignorada porque o teste desktop já percorre os oito tamanhos, incluindo celular.

Foram corrigidos erros reproduzidos em arredondamento/rateio de centavos, parcelas no fim do mês, despesas pendentes sem saldo, permissões de amizade e chat, confirmação de acertos recalculados, recorte de imagens, resposta de CORS, exportação CSV e empacotamento de arquivos privados. Os comandos SQL históricos foram preservados; somente comentários incorretos sobre a arquitetura foram ajustados.

## Publicação e estado verificado

- Aplicação: [cofrin-jpbraga.vercel.app](https://cofrin-jpbraga.vercel.app)
- API: [cofrin-api-jpbraga.onrender.com/api/health](https://cofrin-api-jpbraga.onrender.com/api/health)
- `frontend/vercel.json` contém o proxy para a API. `render.yaml` contém o build, a inicialização e as variáveis necessárias ao backend.

Em 08/12/2026, a API publicada foi atualizada e testada com contas temporárias: login, leitura e gravação de valores, isolamento entre contas, grupos, contribuições, despesas, mensagens, imagens e logout passaram. As contas e os dados temporários foram removidos ao final.

Em 09/12/2026, o Site URL e os dois callbacks acima foram configurados no Supabase. Uma verificação com tokens inválidos confirmou que os redirecionamentos de confirmação e recuperação permanecem no domínio publicado; esse teste não comprova a conclusão de uma recuperação de senha real.

Na mesma data, o carregamento inicial foi consolidado em `GET /api/app-state` para reduzir a disputa por conexões. Também foram corrigidos os nomes de contas/cartões e a validação dos participantes de grupos. A suíte do backend passou com 155 testes; a do frontend, com 28. Build e lint passaram. O novo teste E2E de carregamento foi escrito, mas ainda aguarda execução contra a versão publicada; a simulação completa em produção ainda não foi concluída após essas correções.

Pendências confirmadas nesta revisão: a configuração do SMTP Brevo ainda não foi concluída. Orçamentos na interface são mensais; as opções de API `WEEKLY` e `CUSTOM` não possuem delimitação própria de período implementada. A auditoria completa também aponta três alertas nas ferramentas de teste (`vitest`, `@vitest/mocker` e `tinypool`), fora das dependências de produção.
