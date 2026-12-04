# Cofrin: publicação para teste do grupo

**Goal:** preparar e publicar uma versão sem contas nem valores de demonstração, preservando os dados cadastrados pelo grupo.

**Architecture:** manter o monólito Express e React/Vite. Para a primeira beta, persistir o estado em arquivo com gravação atômica e isolamento por requisição, em uma única instância Render com disco persistente. A migração relacional PostgreSQL e a reorganização completa do desenho de 30/11 continuam separadas desta liberação urgente.

**Spec:** `docs/superpowers/specs/2026-11-30-monolito-deploy-rabbitmq-design.md`, com escopo de entrega ajustado pela solicitação de publicação imediata em 04/12.

## Restrições

- Não expor seed, credenciais, perfis ou valores fictícios no ambiente publicado.
- Não apagar dados reais existentes. Uma base nova começa vazia.
- Cada cadastro recebe uma conta própria com saldo zero; nenhum formulário usa `main` como conta fixa.
- Produção exige persistência configurada. Corrupção de arquivo ou falha de escrita não pode apagar dados nem produzir resposta de sucesso.
- Preservar cookie HttpOnly e a proteção de origem usando proxy `/api` na Vercel.
- Não declarar publicação sem verificar os URLs retornados pelos provedores.

## Revisão de falhas

Concorrência entre cadastros; requisição cancelada durante uma operação; falha de escrita antes de responder; reinício com estado inválido; carregamento das opções de conta depois da abertura do formulário.

## Tarefas

- [x] Separar seed em fixture opt-in (`backend/src/data/demoSeed.ts`) e estado vazio (`databaseContext.ts`); manter testes existentes com fixtures.
- [x] Criar conta inicial no serviço de cadastro, com compensação em falha, e corrigir conta/cartão selecionados no frontend. Remover textos e credenciais de demonstração. Testar isolamento e saldo zero de usuários novos.
- [x] Implementar persistência atômica em `backend/src/infrastructure/fileDatabase.ts`, contexto por requisição e fila de transações. Testar reinício, falha de disco, concorrência e cancelamento.
- [x] Preparar `server.ts`, armazenamento de mídia configurável, ambiente de produção, proxy Vercel e Blueprint Render. Adicionar início de produção e documentação operacional.
- [x] Rodar lint, build, testes de backend/frontend e testes de fluxo pertinentes; revisar falhas e recursos abertos usando `ai-debt-detector`.
- [ ] Conectar aos projetos corretos Vercel/Render, publicar e verificar cadastro, login, dados vazios e persistência pelos URLs reais. Credenciais/conexões ainda não disponíveis na verificação inicial.

Execução direta nesta sessão, autorizada pelo pedido "publique ... faça"; sem nova rodada de aprovação de desenho. Publicação depende de acesso autenticado aos provedores e de contratação explícita caso apareça um custo ainda não autorizado.

Verificação em 04/12: frontend (9) e backend (60) passaram; fluxos desktop/mobile de login, navegação, logout e conta nova passaram (6 executados, 2 casos móveis duplicados omitidos). Build, lint e configuração Vercel tipada passaram. Dependências de produção atualizadas, incluindo Zod 4; `npm audit --omit=dev` retornou zero vulnerabilidades. A revisão encontrou e corrigiu rollback de mídia e persistência de auditoria de falhas. Deploy permanece pendente: o Render retornou `USER_NOT_LOGGED_IN` duas vezes, e as ferramentas Vercel não foram disponibilizadas. Na inspeção seguinte ambos os plugins foram reportados como não instalados; credenciais CLI não existem no ambiente.

Retomada pelo navegador: acesso confirmado à Vercel `jpbraga-dev` e ao Render `My Workspace`. O Render leu `render.yaml` da branch `codex/group-beta`, mas bloqueou o provisionamento com "Payment Information Required" (não há cartão cadastrado). Nenhum recurso Cofrin foi criado ou contratado. A importação frontend na Vercel foi preparada com nome `cofrin-jpbraga` e diretório `frontend`, mas não foi executada para não publicar um frontend sem API. A importação inicial aponta a `main`; antes do deploy, selecionar a branch validada ou avançar `main` por fast-forward e recarregar. O repositório tem a versão validada no commit `74f6a14` da branch de beta. A tentativa de abrir PR pelo plugin GitHub retornou "must be a collaborator"; o push Git autenticado localmente funcionou. O bloqueio atual é pagamento/autorização de custos do backend, não falta de login no navegador.
