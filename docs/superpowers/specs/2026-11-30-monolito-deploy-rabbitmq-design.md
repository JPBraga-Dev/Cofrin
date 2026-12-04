# Cofrin: monólito em camadas, Vercel, Render e RabbitMQ

Status: proposta para revisão; implementação e publicação ainda não executadas.

## Objetivo e decisões do usuário

Organizar o Cofrin como um monólito com controllers e camadas bem definidas, publicar o frontend na Vercel, publicar o backend no Render e usar RabbitMQ para mensageria. Interpretamos "cascata" como o fluxo entre camadas. Se também representar o processo de desenvolvimento, a entrega segue as etapas sequenciais abaixo, com validação antes da próxima.

React/Vite, Express/TypeScript e o monorepo npm atual permanecem. Vercel e Render são decisões do usuário. PostgreSQL no Render, o escopo inicial das filas e o armazenamento de imagens abaixo são propostas técnicas, ainda não escolhas confirmadas pelo usuário.

## Situação encontrada

- `backend/src/http/routes.ts` centraliza as rotas.
- `backend/src/http/controllers.ts` concentra diversos recursos, cálculos e acesso direto a `mockDatabase`.
- Existem serviços e interfaces de repositório, mas serviços financeiros e sociais também acessam os arrays diretamente.
- Usuários, sessões, finanças, conversas e notificações são armazenados em memória; reiniciar o processo restaura os dados de demonstração.
- `supabase/schema.sql` é um contrato PostgreSQL para base nova. Os adapters persistentes ainda não existem; a pasta Supabase não representa uma conexão ativa.
- Avatar e capa são arquivos locais. A API não possui script de início de produção, configuração Render ou integração AMQP.
- A sessão usa cookie HttpOnly, SameSite=Lax e Secure em produção. O frontend faz chamadas diretas à API em localhost por padrão.

## Abordagens

1. **Monólito em camadas por responsabilidade — proposta recomendada:** pastas de rotas, controllers, services, repositories e infraestrutura; arquivos por recurso dentro de cada camada. Corresponde ao pedido e permite migrar o código existente gradualmente.
2. **Monólito modular por domínio:** cada módulo contém suas próprias camadas. Facilita autonomia de equipes, mas introduz uma reorganização maior do que a necessária agora.

Microserviços ficam fora do escopo solicitado. RabbitMQ é infraestrutura do monólito; publicador e consumidor pertencem ao mesmo backend e à mesma versão implantada.

## Organização proposta

```text
frontend/                       React/Vite, publicado na Vercel
backend/
  src/
    config/                     ambiente validado e composição das dependências
    routes/                     paths, middlewares e encaminhamento
    controllers/                entrada HTTP e apresentação da resposta
    services/                   autorização e regras de negócio por recurso
    repositories/
      contracts/                contratos e unidade de trabalho
      memory/                   adapters para desenvolvimento e testes
      postgres/                 SQL e mapeamento de registros
    core/                       tipos, schemas, dinheiro e erros existentes
    middlewares/                sessão, limites, origem e tratamento de erros
    infrastructure/
      database/                 pool, transações e execução de migrations
      messaging/                conexão AMQP, topologia e despacho da outbox
      storage/                  persistência de avatar e capa
    consumers/                  tratamento dos eventos e notificações
    app.ts                      montagem do Express sem iniciar processos
    server.ts                   início e encerramento de HTTP, filas e banco
  migrations/                   schema inicial e alterações incrementais
  tests/
infra/rabbitmq/                  imagem e configuração do broker
compose.yaml                    PostgreSQL e RabbitMQ para integração local
render.yaml                     API, PostgreSQL e RabbitMQ no Render
frontend/vercel.json             proxy da API e fallback da SPA
docs/                           arquitetura e operação
```

Fluxo HTTP: rota → controller → service → contrato do repository → banco.

Controller valida transporte, chama serviço e formata resposta. Service recebe dependências por composição, decide autorização e controla a transação. Repository executa consultas parametrizadas e mapeia dados; serviços não importam Express, arrays de demonstração ou clientes AMQP. Acesso a memória fica restrito aos adapters e fixtures. Consumers usam serviços e não chamam controllers. Rotas públicas, respostas, regras em centavos e autorização atuais são preservadas.

## Persistência antes do deploy de produção

Proposta: PostgreSQL gerenciado no Render, acessado por `pg` no backend. Reaproveitar o contrato SQL existente como ponto de partida, com revisão e migrations versionadas; não aplicar migrations históricas do Supabase junto com esse contrato. Não há migração de dados reais conhecida; uma base nova começa vazia e o seed de demonstração exige comando explícito fora de produção.

Cobrir todos os recursos usados pelo produto, incluindo usuários, sessões, recuperação de senha, contas, categorias, transações, grupos, cartões/faturas, porquinhos, orçamentos, perfis, social, mensagens, notificações e auditoria. Corrigir dependências diretas de memória durante a migração. Produção deve recusar configuração `mock`.

Transações financeiras usam uma única conexão e uma unidade de trabalho para todas as escritas vinculadas. Concorrência deve preservar saldo e impedir pagamento duplicado. `_cents` permanece bigint no banco, com validação de faixa na conversão para números da aplicação.

Preservar isolamento por usuário e políticas RLS. O pool da aplicação usa role sem BYPASSRLS e sem propriedade das tabelas; migrations usam outra credencial. O contexto `app.user_id` é definido localmente na mesma transação das consultas. Autenticação pré-sessão precisa de operações SQL específicas com acesso mínimo, sem liberar leitura geral de usuários e sessões. Processamento de eventos entre usuários usa operações restritas que validam evento persistido, destinatários e permissões; não uma role administrativa para consultas comuns.

Imagens: inicialmente um disco persistente exclusivo da API em um caminho configurável; backend em uma instância. Remoção e upload mantêm a compensação existente. Armazenamento de objetos pode substituir esse adapter futuramente. Um disco não persiste os arrays em memória e não substitui PostgreSQL.

## Mensageria com RabbitMQ

Primeiro fluxo proposto: uma mensagem de conversa é persistida imediatamente; um evento `conversation.message.created.v1` dispara a criação de notificações para os demais participantes ativos. A mensagem e o evento da outbox são gravados na mesma transação PostgreSQL. Conversas e saldos não dependem de resposta do broker para serem confirmados ao usuário.

Envelope: `eventId`, `type`, `version`, `occurredAt`, `actorUserId`, `correlationId` e `payload` com os IDs da conversa e mensagem e os destinatários definidos pelo serviço. Não incluir senha, cookie, token de recuperação ou conteúdo de mensagem nos eventos ou logs. Consumers revalidam acesso antes de gravar notificações.

Topologia: exchange durável `cofrin.events`, fila durável `cofrin.notifications.v1`, fila de espera para novas tentativas e fila de falhas definitivas. Mensagens persistentes, publisher confirms e confirmação manual de consumo após o commit no banco. Entrega é pelo menos uma vez; não prometer exatamente uma vez. Um registro único por `eventId + consumer + destinatário`, gravado junto com a notificação, evita duplicação após reinício ou redelivery.

Um despachante consulta a outbox com limite e controle de concorrência, publica e só marca como enviado após confirmação do broker. Falha entre publicação e marcação pode duplicar a entrega, tratada pela idempotência do consumidor. Falhas transitórias têm até três novas tentativas com atraso; erro de schema vai direto para a fila de falhas. Encaminhamento entre filas também precisa de confirmação antes de reconhecer a mensagem original. Falha de conexão dispara reconexão com atraso limitado; filas não entram em requeue imediato infinito.

API, despachante e consumers executam no mesmo processo na primeira versão. Shutdown interrompe novas requisições e novas entregas, aguarda operações em curso até um prazo e fecha HTTP, AMQP e pool. Se o broker ficar indisponível, a API mantém operações persistentes e a outbox aguarda reconexão; não descarta eventos nem usa fallback silencioso para memória. Recuperação de senha mantém seu notificador existente nesta etapa; o destino de envio continua configurável.

## Publicação

**Vercel:** build do workspace frontend, saída `dist`, fallback das rotas React para `index.html`. Em produção o navegador chama `/api`; um rewrite externo encaminha ao Render antes do fallback da SPA. Avatar e capa também são encaminhados, com URLs públicas baseadas na origem do frontend. O destino exato do proxy é definido quando a URL real do Render estiver disponível.

O proxy mantém as chamadas no mesmo domínio visto pelo navegador, compatível com o cookie de sessão existente. Validar preservação de Set-Cookie, Cookie, Origin e uploads no ambiente publicado; rotas autenticadas não podem ser armazenadas em cache público. `ALLOWED_ORIGINS` contém somente origens explícitas aprovadas; previews não recebem acesso ao banco de produção automaticamente. Não mudar para cookie cross-site como atalho.

**Render:** web service Node para a API, PostgreSQL gerenciado e serviço privado Docker para RabbitMQ, na mesma região e rede privada. Broker com usuário próprio, segredo fora do Git, nome de nó estável e disco em `/var/lib/rabbitmq`; não expor AMQP ou painel de gestão publicamente. Disco separado na API para imagens. Serviços e discos persistentes podem exigir plano pago; confirmar os valores reais apresentados pelo provedor antes de contratar.

Adicionar comandos explícitos de build, migration e start em produção, validação de ambiente, bind em `0.0.0.0:$PORT` e endpoints distintos de vida e prontidão. Falha do banco impede prontidão; falha do broker aparece como degradação com backlog persistido e não impede operações síncronas. Provisionamento do broker é infraestrutura; não é um segundo serviço de negócio.

Segredos: conexão PostgreSQL, conexão AMQP e notificador somente no Render. Vercel recebe configurações públicas de frontend. Não colocar credenciais em variáveis `VITE_*`. Domínios finais, projetos e acessos às contas devem ser inspecionados antes da publicação; esse documento não pressupõe que já estejam conectados.

## Entrega sequencial e critérios de aceite

1. **Organização:** separar controllers e rotas por recurso, extrair regras e compor dependências. Lint, build e testes atuais devem passar; imports proibidos entre camadas devem falhar em uma verificação automatizada.
2. **Persistência:** migrations e adapters PostgreSQL completos. Integração real valida isolamento, sessão após reinício, atomicidade e concorrência financeira. Modo memória permanece apenas para desenvolvimento/testes.
3. **RabbitMQ:** fluxo de mensagem → outbox → fila → notificação funcionando com banco e broker reais. Verificar duplicação, queda do broker, reinício do consumidor, limite de tentativas e fila de falhas.
4. **Deploy:** configurações Vercel/Render e guia de operação. Validar build e YAML/JSON, migrations em base descartável, fallback da SPA, sessão via proxy, upload e persistência após reinício. Só declarar publicado após conferir os URLs reais.

Casos de regressão financeira: transferências neutras, centavos exatos nas parcelas, contas privadas isoladas dos grupos e liquidação de fatura sem despesa duplicada. Recuperação de senha e notificações devem manter a confidencialidade nos logs.

## Decisões para revisão

- Confirmar PostgreSQL no Render em vez de implementar persistência no Supabase indicado pelo nome da pasta atual.
- Confirmar RabbitMQ inicialmente para notificações de mensagens e consumers no próprio monólito.
- Confirmar disco de mídia e uma instância na primeira publicação; escolher recursos pagos somente após ver os preços e a conta de destino.

As escolhas de nomes internos, biblioteca de validação já existente, implementação das queries e divisão de arquivos pequenos ficam com o implementador, respeitando os limites acima. Não incluir redesign de UI, microserviços, WebSocket, troca de autenticação ou features financeiras novas nesta entrega.

## Referências oficiais consultadas

- [Vercel: rewrites externos](https://vercel.com/docs/routing/rewrites)
- [Vercel: monorepos](https://vercel.com/docs/monorepos)
- [Render: RabbitMQ](https://render.com/docs/deploy-rabbitmq)
- [Render: discos persistentes](https://render.com/docs/disks)
- [Render: referência de Blueprints](https://render.com/docs/blueprint-spec)
- [RabbitMQ: confiabilidade](https://www.rabbitmq.com/docs/reliability)
- [RabbitMQ: confirmações](https://www.rabbitmq.com/docs/confirms)
