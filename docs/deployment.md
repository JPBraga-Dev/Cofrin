# Publicação da beta do Cofrin

Atualização solicitada pelo usuário em 04/12: a publicação imediata é uma prévia gratuita e descartável, substituindo o Elo Social. `render.yaml` usa `plan: free`, `DATA_SOURCE=memory` e `TEMPORARY_PREVIEW=true`, sem disco. Dados começam vazios e são apagados quando o processo reinicia. As instruções de persistência abaixo são uma opção posterior, não uma exigência desta prévia. O serviço existente deve ser reconfigurado, sem apagar dados externos nem excluir o projeto antigo para criar outro.

Esta beta mantém frontend React/Vite na Vercel e um único processo Express no Render. O estado fica em um arquivo privado com gravação atômica, em disco persistente. PostgreSQL relacional e RabbitMQ ainda não estão implementados; o desenho em `superpowers/specs/` descreve a etapa posterior.

## Backend no Render

1. Importar o repositório e a branch da versão validada pelo Blueprint `render.yaml`.
2. Revisar os custos do web service `starter` e do disco antes de criar os recursos. Não usar uma instância gratuita com armazenamento efêmero para os dados do grupo.
3. Configurar `PUBLIC_APP_ORIGIN` com a origem HTTPS da produção na Vercel e `ALLOWED_ORIGINS` com essa mesma origem, sem barra final. Uma origem de preview deve ser autorizada individualmente e deliberadamente.
4. A API compila com `npm ci --include=dev && npm run build --workspace backend` e inicia com `npm run start --workspace backend`. O runtime usa `PORT` fornecida pelo Render e bind em `0.0.0.0`.
5. O disco monta em `/var/data/cofrin`. O arquivo é `/var/data/cofrin/cofrin.json` e a mídia fica em `/var/data/cofrin/media`. Mantenha exatamente uma instância; não usar clustering Node ou workers escrevendo no mesmo arquivo.
6. Confirmar `/api/health` no host real retornado pelo provedor. A primeira execução cria uma base vazia; nunca carrega os fixtures de demonstração nem apaga uma base existente.

`NODE_ENV=production`, `DATA_SOURCE=file`, `SEED_DEMO_DATA=false` e os caminhos de persistência já são declarados no Blueprint. Usuários, sessões, finanças e mensagens são privados no backend; não servir o diretório do arquivo pela web. Apenas as pastas de avatar/capa são públicas intencionalmente. Dados, locks, mídia e `.env` ficam fora do Git.

## Frontend na Vercel

1. Importar a mesma branch e selecionar `frontend` como **Root Directory**. Permitir acesso aos arquivos do monorepo fora dessa pasta para usar o lockfile da raiz.
2. Configurar `COFRIN_API_ORIGIN` com a origem HTTPS real da API Render. Não adivinhar um subdomínio; `frontend/vercel.ts` recusa configuração ausente ou que contenha credenciais/caminho.
3. A configuração executa `npm ci --include=dev --prefix ..`, build `npm run build` e publica `dist`.
4. Manter `VITE_API_URL=/api` ou omitir a variável. Rewrites de `/api`, `/avatars` e `/covers` vão ao backend antes do fallback das rotas React. Não encaminhar o navegador diretamente a outro domínio usando o cookie SameSite=Lax.
5. Confirmar que a origem de produção final corresponde a `PUBLIC_APP_ORIGIN` e `ALLOWED_ORIGINS` no Render; reiniciar o backend caso altere essas variáveis.

## Validação antes de compartilhar

- Abrir `/register`, criar uma conta própria e verificar saldo zero, ausência de perfis fictícios, cartões, lançamentos, porquinhos e grupos preenchidos.
- Registrar receita na conta criada, sair e entrar novamente.
- Criar outra conta e confirmar que os lançamentos privados da primeira não aparecem.
- Abrir uma rota diretamente e recarregar para validar o fallback da SPA.
- Conferir cookie HttpOnly/Secure e sessão nas chamadas que passam pelo proxy Vercel.
- Reiniciar a API e confirmar que cadastro, sessão e receita continuam presentes. Testar upload e leitura da mídia.
- Repetir no celular usando o URL real de produção.

## Operação e limites

O arquivo contém hashes de senha, hashes de sessão e dados financeiros: backups devem ficar em armazenamento privado com acesso restrito. Para obter backup consistente, interromper a API e copiar o arquivo e a pasta de mídia, ou usar um snapshot consistente do disco do provedor. Nunca substituir a base pelo seed ou apagar o arquivo para corrigir uma falha de inicialização.

Um arquivo inválido impede a inicialização e permanece intacto. Se a escrita falhar durante uma operação, a API responde 503 e não confirma as alterações. O adapter usa um lock de processo e só suporta uma instância; não é uma solução de escala horizontal. Sem disco persistente, o próprio processo de produção é recusado quando falta `DATABASE_FILE`, mas configurar um caminho temporário não transforma o filesystem em persistente: a montagem deve ser conferida no painel.

Recuperação de senha depende de um serviço de entrega configurado em `PASSWORD_RESET_WEBHOOK_URL`; sem ele o endpoint retorna indisponibilidade para usuários existentes. Configurar e validar esse destino antes de oferecer recuperação de senha ao grupo. Tokens não devem aparecer em logs públicos. Notificações de conversas usam a implementação síncrona atual.

Os arquivos de configuração e um push no GitHub não são evidência de publicação. Só compartilhar o endereço depois que os provedores confirmarem o deploy e o fluxo acima passar no domínio final.
