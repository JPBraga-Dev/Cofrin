# Arquitetura

O Cofrin é um monorepo npm: React/Vite no `frontend` e Express/TypeScript no `backend`. O navegador fala somente com `/api`; credenciais e regras financeiras permanecem no servidor.

O fluxo pretendido é rota → controller → service → repository. A separação está parcial: o controller geral e alguns services ainda usam o estado diretamente. A beta conserva esses contratos e fornece um contexto de estado isolado por requisição. Quando `DATABASE_FILE` está configurado, um adapter serializa as operações, persiste snapshots por gravação atômica antes da resposta e descarta alterações de respostas de erro ou conexões canceladas. O armazenamento exige uma única instância com disco persistente. O schema PostgreSQL continua sendo um contrato para o adapter relacional futuro.

Em execução normal a base inicia vazia; fixtures são carregadas somente nos testes ou por opt-in local explícito. O cadastro cria uma conta própria com saldo zero. O processo de produção recusa dados de demonstração. A prévia gratuita usa memória descartável com `TEMPORARY_PREVIEW=true`, sem disco, e perde o estado quando o processo reinicia. Sem essa opção explícita, produção exige `DATABASE_FILE`. Notificações continuam no fluxo síncrono existente; a integração RabbitMQ do desenho ainda não foi implementada nesta liberação.

A autenticação usa o Supabase Auth por meio do backend (`backend/src/services/supabaseAuthProvider.ts`): o navegador só conhece cookies `HttpOnly`, e o backend valida e renova os tokens. A implementação própria (Argon2id, sessão revogável, recuperação por token de uso único) segue como `AUTH_PROVIDER=local` para testes e uso offline; os dois atendem à interface `AuthProvider`. Falhas 5xx não apagam a identidade do frontend; somente uma resposta 401 encerra a sessão local.

Dinheiro é calculado em centavos inteiros. Transferências são neutras em receita/despesa. Uma contribuição conta→grupo debita a conta e credita o fundo em um fluxo; uma despesa paga pelo fundo reduz apenas o razão compartilhado. Compras parceladas geram competências mensais e o pagamento de fatura é uma transferência, nunca uma segunda despesa.

O estado do front separa recursos carregados, mensagens por conversa e mutações pendentes. Uma falha parcial preserva dados válidos já exibidos. Perfil, sidebar, social, grupos e conversas compartilham a mesma identidade por `userId`.
