// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export const PT_BR_INSTALLING = {
  "install-with-docker-compose": {
    "The documented production core is three core containers: Postgres, the FastAPI backend, and the nginx frontend. The optional runner is a fourth service behind a Compose profile, but that profile is not part of the first successful platform boot.":
      "O núcleo de produção documentado tem três contêineres principais: Postgres, o backend FastAPI e o frontend nginx. O runner opcional é um quarto serviço disponível por um perfil do Compose, mas esse perfil não faz parte da primeira inicialização bem-sucedida da plataforma.",
    "What the default stack contains": "O que a stack padrão contém",
    "Postgres 16 stores boards, cards, users, executions, and events in the postgres-data named volume.":
      "O Postgres 16 armazena quadros, cartões, usuários, execuções e eventos no volume nomeado postgres-data.",
    "The backend waits for Postgres, runs Alembic migrations, and then starts gunicorn. It has no host port.":
      "O backend aguarda o Postgres, executa as migrações do Alembic e depois inicia o gunicorn. Ele não publica porta no host.",
    "The frontend serves the SPA on the only published port and proxies /api and /ws to the backend.":
      "O frontend serve a SPA na única porta publicada e encaminha /api e /ws ao backend.",
    "Uploaded resources use the backplane-storage volume when GCS_BUCKET is empty. runner-repos exists for the optional runner profile, not for the three-service core.":
      "Os recursos enviados usam o volume backplane-storage quando GCS_BUCKET está vazio. runner-repos existe para o perfil opcional do runner, não para o núcleo de três serviços.",
    "The remote MCP, which lets people connect their own agent to this instance over HTTPS, is not part of the default stack. To switch it on, see":
      "O MCP remoto, que permite a cada pessoa conectar o próprio agente a esta instância por HTTPS, não faz parte da stack padrão. Para ativá-lo, consulte",
    "Enable the Remote MCP": "Ativação do MCP remoto",
    "Before you start": "Antes de começar",
    "Use a recent Docker installation with the Compose v2 command, written as docker compose. The repository does not declare a tested minimum Docker version or RAM requirement, so verify capacity for your own host rather than treating an undocumented number as a guarantee.":
      "Use uma instalação recente do Docker com o comando do Compose v2, escrito como docker compose. O repositório não declara uma versão mínima testada do Docker nem um requisito de RAM; verifique a capacidade do seu host em vez de tratar um número não documentado como garantia.",
    "Create and review .env": "Crie e revise o .env",
    "Copy the tracked example, then replace the existing values in .env. Do not append duplicate keys: which duplicate wins depends on the parser and makes the resulting deployment hard to audit.":
      "Copie o exemplo versionado e substitua os valores existentes no .env. Não acrescente chaves duplicadas: qual delas prevalece depende do parser e torna a implantação resultante difícil de auditar.",
    "Fetch the source and generate secrets": "Obtenha o código-fonte e gere segredos",
    "The minimum decisions for a local production boot are:":
      "As decisões mínimas para uma inicialização local de produção são:",
    "POSTGRES_PASSWORD is required. POSTGRES_USER and POSTGRES_DB both default to backplane.":
      "POSTGRES_PASSWORD é obrigatória. POSTGRES_USER e POSTGRES_DB usam backplane por padrão.",
    "OAUTH_STATE_SIGNING_KEY is required by docker-compose.prod.yml. The backend uses it for built-in local or OIDC login sessions and for OAuth and OIDC state.":
      "docker-compose.prod.yml exige OAUTH_STATE_SIGNING_KEY. O backend a usa para as sessões do login local integrado ou OIDC e para o estado do OAuth e do OIDC.",
    "BACKPLANE_URL defaults to http://localhost:8080 and feeds the frontend, API, CORS, and callback URLs. BACKPLANE_HTTP_PORT defaults to 8080.":
      "BACKPLANE_URL usa http://localhost:8080 por padrão e alimenta as URLs do frontend, da API, do CORS e dos callbacks. BACKPLANE_HTTP_PORT usa 8080 por padrão.",
    "LOCAL_AUTH_ENABLED defaults to true. A fresh database presents the first-run administrator setup before the workspace picker. Configure OIDC, IAP, or trusted-proxy authentication before exposing the host beyond localhost.":
      "LOCAL_AUTH_ENABLED usa true por padrão. Um banco de dados novo apresenta a configuração inicial do administrador antes do seletor de espaços de trabalho. Configure OIDC, IAP ou autenticação por proxy confiável antes de expor o host além de localhost.",
    "The application services build from this checkout":
      "Os serviços da aplicação são compilados a partir deste checkout",
    "docker-compose.prod.yml declares build contexts and pull_policy: build for backend and frontend. The repository explicitly says those two application images are not yet published, even though image names are present in the file. Your checkout is therefore the version you run; do not expect a tag change or docker compose pull to upgrade it.":
      "docker-compose.prod.yml declara contextos de compilação e pull_policy: build para o backend e o frontend. O repositório informa expressamente que essas duas imagens ainda não são publicadas, embora o arquivo contenha nomes de imagem. Portanto, o checkout define a versão executada; não espere que uma mudança de tag ou docker compose pull faça a atualização.",
    "Build and start the platform": "Compile e inicie a plataforma",
    "Start and verify the core stack": "Inicie e verifique a stack principal",
    "A successful backend boot logs Running database migrations... and Starting production server.... The readiness request must return successfully; a zero exit code from Compose alone does not prove that the application is usable. Open http://localhost:8080, complete the first-run administrator setup, and then create or select a workspace.":
      "Uma inicialização correta do backend registra Running database migrations... e Starting production server.... A solicitação de prontidão precisa responder com sucesso; apenas um código de saída zero do Compose não comprova que a aplicação pode ser usada. Abra http://localhost:8080, conclua a configuração inicial do administrador e depois crie ou selecione um espaço de trabalho.",
    "Demo data is optional and requires an explicit account email:":
      "Os dados de demonstração são opcionais e exigem o e-mail explícito de uma conta:",
    "Optionally seed a demo workspace": "Opcional: carregue um espaço de trabalho de demonstração",
    "Only the frontend port is published": "Somente a porta do frontend é publicada",
    "Keep the backend and Postgres private on the Compose network. Every browser request should enter through nginx on the frontend. Publishing port 8000 creates a path around the intended front door and its authentication topology.":
      "Mantenha o backend e o Postgres privados na rede do Compose. Toda solicitação do navegador deve entrar pelo nginx no frontend. Publicar a porta 8000 cria um caminho que contorna a entrada prevista e sua topologia de autenticação.",
    "Never expose the development Compose stack": "Nunca exponha a stack de desenvolvimento do Compose",
    "docker-compose.yml is for local development and trusts X-User-Email as identity. Production self-hosting uses docker-compose.prod.yml, which sets ENV=production and refuses to start when every production authentication verifier is disabled.":
      "docker-compose.yml serve para desenvolvimento local e confia em X-User-Email como identidade. A hospedagem própria em produção usa docker-compose.prod.yml, que define ENV=production e se recusa a iniciar quando todos os verificadores de autenticação de produção estão desabilitados.",
    "The bundled runner profile is not turnkey": "O perfil incluído do runner não está pronto para uso",
    "The current runner profile mounts one YAML file at /etc/backplane/runner.yaml. The example YAML points to mcp-config.json, but Compose does not provide the second mount for that MCP file. As shipped, starting the profile can therefore leave the runner without its required MCP configuration. This limitation does not prevent the three core services from being installed and verified.":
      "O perfil atual do runner monta um arquivo YAML em /etc/backplane/runner.yaml. O YAML de exemplo aponta para mcp-config.json, mas o Compose não fornece a segunda montagem para esse arquivo MCP. Assim, no estado em que é distribuído, iniciar o perfil pode deixar o runner sem a configuração MCP obrigatória. Essa limitação não impede a instalação e a verificação dos três serviços principais.",
    "Register a runner in the UI and follow the two-file, explicit -config flow in the Registering a Runner and Your First Pipeline Run pages. Do not treat docker compose --profile runner up as a complete runner installation until your deployment supplies both files at matching in-container paths.":
      "Registre um runner na interface e siga o fluxo explícito com -config e dois arquivos nas páginas Como registrar um runner e Sua primeira execução de pipeline. Não trate docker compose --profile runner up como uma instalação completa do runner até que sua implantação forneça os dois arquivos em caminhos correspondentes dentro do contêiner.",
    "Verify persisted behavior, not only health": "Verifique o comportamento persistido, não apenas a saúde",
    "After the readiness check, create a workspace, board, and card, reload the page, and restart the three core services normally. Confirm the card still exists. That covers authentication, migrations, Postgres, nginx proxying, and basic persistence in one small smoke test.":
      "Depois da verificação de prontidão, crie um espaço de trabalho, um quadro e um cartão, recarregue a página e reinicie normalmente os três serviços principais. Confirme que o cartão continua existindo. Esse pequeno teste de fumaça cobre autenticação, migrações, Postgres, proxy do nginx e persistência básica.",
  },
  "securing-a-self-hosted-deployment": {
    "Backplane ships with built-in email and password login and built-in OIDC. It can also verify Google IAP assertions or trust an identity header from a proxy you operate. Choose one browser authentication topology, keep the backend private, and preserve its signing keys.":
      "O Backplane inclui login integrado por e-mail e senha e OIDC integrado. Ele também pode verificar asserções do Google IAP ou confiar em um cabeçalho de identidade enviado por um proxy que você opera. Escolha uma topologia de autenticação do navegador, mantenha o backend privado e preserve suas chaves de assinatura.",
    "How a request is authenticated": "Como uma solicitação é autenticada",
    "API bearer keys are checked first for runners and MCP clients. Browser users authenticate through a signed Backplane session created by local login or OIDC. Development identity, Google IAP, and trusted-proxy headers are then evaluated according to the configured environment. Local login and OIDC are login methods for the same session model, not competing per-request verifier tiers.":
      "As API keys bearer são verificadas primeiro para runners e clientes MCP. Usuários do navegador se autenticam por uma sessão assinada do Backplane, criada pelo login local ou pelo OIDC. A identidade de desenvolvimento, o Google IAP e os cabeçalhos de proxy confiável são então avaliados conforme o ambiente configurado. Login local e OIDC são métodos de entrada para o mesmo modelo de sessão, não níveis verificadores concorrentes em cada solicitação.",
    "See the internal API Authentication Modes reference for the current":
      "Consulte a referência interna Modos de autenticação da API para ver os contratos atuais de",
    "local login": "login local",
    and: "e",
    "OIDC login": "login OIDC",
    "contracts.": ".",
    "Production fails closed when every verifier is disabled":
      "A produção falha de forma segura quando todos os verificadores estão desabilitados",
    "With ENV=production, startup requires local login, OIDC, Google IAP, or trusted-proxy authentication. Local login or OIDC also requires OAUTH_STATE_SIGNING_KEY. If no production verifier is available, the backend exits instead of serving unauthenticated traffic.":
      "Com ENV=production, a inicialização exige login local, OIDC, Google IAP ou autenticação por proxy confiável. O login local ou OIDC também exige OAUTH_STATE_SIGNING_KEY. Se nenhum verificador de produção estiver disponível, o backend encerra em vez de servir tráfego sem autenticação.",
    "Built-in local login": "Login local integrado",
    "LOCAL_AUTH_ENABLED=true is the default. A fresh database opens the first-run administrator setup, and later accounts are managed through the product. Login attempts are rate-limited and repeated failures can lock an account. Use a long random OAUTH_STATE_SIGNING_KEY and HTTPS before exposing this mode beyond localhost.":
      "LOCAL_AUTH_ENABLED=true é o padrão. Um banco de dados novo abre a configuração inicial do administrador, e as contas posteriores são gerenciadas pelo produto. As tentativas de login têm limitação de frequência, e falhas repetidas podem bloquear uma conta. Use uma OAUTH_STATE_SIGNING_KEY aleatória e longa, além de HTTPS, antes de expor este modo além de localhost.",
    "Built-in OIDC": "OIDC integrado",
    "OIDC is implemented today. Backplane discovers the issuer, uses the authorization-code flow with PKCE, validates the response, and mints its signed HTTP-only session cookie. A separate authentication proxy is not required for this mode.":
      "O OIDC está implementado hoje. O Backplane descobre o emissor, usa o fluxo de código de autorização com PKCE, valida a resposta e emite sua cookie de sessão assinada e somente HTTP. Este modo não exige um proxy de autenticação separado.",
    "Minimum built-in OIDC settings": "Configurações mínimas do OIDC integrado",
    "The callback is built from API_URL and ends in /api/auth/oidc/callback. In the production Compose file, BACKPLANE_URL supplies API_URL, so the public URL and the provider's registered redirect must agree exactly.":
      "O callback é construído a partir de API_URL e termina em /api/auth/oidc/callback. No arquivo de produção do Compose, BACKPLANE_URL fornece API_URL; portanto, a URL pública e o redirecionamento registrado no provedor precisam coincidir exatamente.",
    "Google IAP and trusted proxy": "Google IAP e proxy confiável",
    "IAP_AUDIENCE enables verification of the signed X-Goog-IAP-JWT-Assertion and its email claim.":
      "IAP_AUDIENCE habilita a verificação de X-Goog-IAP-JWT-Assertion assinado e de sua claim de e-mail.",
    "TRUSTED_PROXY_AUTH=true trusts the header named by TRUSTED_PROXY_AUTH_HEADER. The default header is X-Goog-Authenticated-User-Email and has no application-level signature, so network isolation and header replacement are required.":
      "TRUSTED_PROXY_AUTH=true confia no cabeçalho indicado por TRUSTED_PROXY_AUTH_HEADER. O cabeçalho padrão é X-Goog-Authenticated-User-Email e não tem assinatura no nível da aplicação; por isso, isolamento de rede e substituição do cabeçalho são obrigatórios.",
    "TRUSTED_PROXY_SECRET adds X-Backplane-Proxy-Secret as a shared defense, and AUTH_ALLOWED_EMAIL_DOMAINS narrows accepted identities.":
      "TRUSTED_PROXY_SECRET adiciona X-Backplane-Proxy-Secret como defesa compartilhada, e AUTH_ALLOWED_EMAIL_DOMAINS restringe as identidades aceitas.",
    "AUTH_AUTO_PROVISION controls whether a verified new email becomes a user. When false, unknown identities receive 403 user_not_provisioned instead of an account.":
      "AUTH_AUTO_PROVISION controla se um novo e-mail verificado se torna usuário. Quando é false, identidades desconhecidas recebem 403 user_not_provisioned em vez de uma conta.",
    "A trusted header is safe only behind an enforced proxy":
      "Um cabeçalho confiável só é seguro atrás de um proxy obrigatório",
    "When AUTH_AUTO_PROVISION=true, a verified IAP or trusted-proxy email can create its user on first request. If clients can reach the backend around that verifier, or can preserve their own identity header, the security boundary is broken. Publish only the intended frontend or proxy entry point and strip incoming identity headers before setting the trusted value.":
      "Quando AUTH_AUTO_PROVISION=true, um e-mail verificado pelo IAP ou por um proxy confiável pode criar seu usuário na primeira solicitação. Se os clientes conseguirem alcançar o backend contornando esse verificador ou preservar o próprio cabeçalho de identidade, o limite de segurança estará rompido. Publique apenas o ponto de entrada previsto do frontend ou proxy e remova os cabeçalhos de identidade recebidos antes de definir o valor confiável.",
    "An external OIDC proxy remains an alternative": "Um proxy OIDC externo continua sendo uma alternativa",
    "oauth2-proxy, Authelia, or a similar gateway can own browser login and forward a verified email to Backplane. This is useful when one gateway already protects several applications, but it is not required merely to obtain OIDC support.":
      "oauth2-proxy, Authelia ou um gateway semelhante podem controlar o login do navegador e encaminhar um e-mail verificado ao Backplane. Isso é útil quando um único gateway já protege várias aplicações, mas não é necessário apenas para obter suporte a OIDC.",
    "Trust an oauth2-proxy email header": "Confie no cabeçalho de e-mail do oauth2-proxy",
    "If you switch on the remote MCP, agents call some of its paths without a browser session, so the proxy must let those paths through. They are listed in":
      "Se você ativar o MCP remoto, os agentes chamam alguns caminhos dele sem uma sessão de navegador, então o proxy precisa deixar esses caminhos passarem. Eles estão listados em",
    "Enable the Remote MCP": "Ativação do MCP remoto",
    "Protect and restore secrets": "Proteja e restaure os segredos",
    "OAUTH_STATE_SIGNING_KEY signs login sessions and OAuth or OIDC state. INTEGRATIONS_TOKEN_KEY encrypts stored git-provider tokens. Provider credentials and forge tokens can authorize external actions. Keep .env out of git, restrict access, back it up encrypted, and rotate exposed values deliberately.":
      "OAUTH_STATE_SIGNING_KEY assina as sessões de login e o estado do OAuth ou OIDC. INTEGRATIONS_TOKEN_KEY criptografa os tokens armazenados de provedores git. Credenciais de provedores e tokens do forge podem autorizar ações externas. Mantenha o .env fora do git, restrinja o acesso, faça backup criptografado e rotacione deliberadamente os valores expostos.",
    "Test both the login path and the bypass path": "Teste tanto o caminho de login quanto o caminho de contorno",
    "Confirm a permitted identity can log in and a disallowed identity is rejected. Then try to reach backend and frontend ports outside the intended proxy path from another host. A working login page does not compensate for a direct unauthenticated route.":
      "Confirme que uma identidade permitida consegue entrar e que uma identidade não permitida é rejeitada. Depois, tente alcançar de outro host as portas do backend e do frontend fora do caminho previsto do proxy. Uma página de login funcional não compensa uma rota direta sem autenticação.",
  },
  "enable-the-remote-mcp": {
    "The remote MCP lets people connect their own AI agent, such as Codex, Claude or Claude Code, to this instance over HTTPS. Each person signs in as themselves in the browser and chooses which workspaces and boards the agent may reach, and what it may change. It is off by default, and one Compose overlay, docker-compose.remote-mcp.yml, switches it on.":
      "O MCP remoto permite que cada pessoa conecte o próprio agente de IA, como Codex, Claude ou Claude Code, a esta instância por HTTPS. Cada pessoa faz login com a própria conta no navegador e escolhe quais espaços de trabalho e quadros o agente pode acessar, e o que ele pode alterar. Ele vem desativado por padrão, e um único overlay do Compose, docker-compose.remote-mcp.yml, o ativa.",
    "Off until you add the overlay": "Desativado até você adicionar o overlay",
    "The base stack has no MCP service. With docker-compose.prod.yml alone, /mcp and the OAuth discovery paths answer 404 and the backend serves none of the authorization routes. If you do not want the remote MCP, there is nothing to configure.":
      "A stack base não tem nenhum serviço MCP. Só com docker-compose.prod.yml, /mcp e os caminhos de descoberta do OAuth respondem 404, e o backend não serve nenhuma das rotas de autorização. Se você não quiser o MCP remoto, não há nada a configurar.",
    "What it adds at your public origin": "O que ele adiciona na sua origem pública",
    "/mcp is the MCP resource, served over Streamable HTTP. The bundled nginx routes it to the mcp-remote service, which publishes no port of its own.":
      "/mcp é o recurso MCP, servido por Streamable HTTP. O nginx incluído o encaminha ao serviço mcp-remote, que não publica nenhuma porta própria.",
    "/.well-known/oauth-authorization-server and /.well-known/oauth-protected-resource/mcp are the discovery documents an agent reads before it has a credential.":
      "/.well-known/oauth-authorization-server e /.well-known/oauth-protected-resource/mcp são os documentos de descoberta que um agente lê antes de ter uma credencial.",
    "/api/mcp/oauth/authorize, /api/mcp/oauth/token and /api/mcp/oauth/revoke are where an agent obtains, renews and ends its connection.":
      "/api/mcp/oauth/authorize, /api/mcp/oauth/token e /api/mcp/oauth/revoke são os caminhos em que um agente obtém, renova e encerra a conexão.",
    "/-/connect is the consent page: a normal app page, behind the person's sign-in, where they choose the workspaces and boards the agent may reach and what it may change. It saves their choice through /api/mcp/oauth/consent.":
      "/-/connect é a página de consentimento: uma página normal da aplicação, protegida pelo login da pessoa, onde ela escolhe os espaços de trabalho e quadros que o agente pode acessar e o que ele pode alterar. A página salva a escolha por meio de /api/mcp/oauth/consent.",
    "The service's private channel to the backend, /api/internal/ and /api/delegated/, is never offered at the public edge. The bundled nginx answers 404 there, and the service reaches the backend directly on the Compose network.":
      "O canal privado do serviço com o backend, /api/internal/ e /api/delegated/, nunca é oferecido na borda pública. O nginx incluído responde 404 nesses caminhos, e o serviço acessa o backend diretamente pela rede do Compose.",
    "Before you switch it on": "Antes de ativar",
    "BACKPLANE_URL must be the instance's public https:// origin with no path, for example https://backplane.example.com. Agents reach the remote MCP at that origin's /mcp. The OAuth issuer and the MCP resource are both derived from it; nothing is taken from request headers.":
      "BACKPLANE_URL deve ser a origem pública https:// da instância, sem caminho, por exemplo https://backplane.example.com. Os agentes acessam o MCP remoto em /mcp dessa origem. O emissor do OAuth e o recurso MCP derivam dela; nada é obtido dos cabeçalhos da solicitação.",
    "REMOTE_MCP_SERVICE_SECRET must have at least 32 characters. It proves the MCP service to the backend, never a person.":
      "REMOTE_MCP_SERVICE_SECRET deve ter pelo menos 32 caracteres. Ele comprova a identidade do serviço MCP perante o backend, nunca a de uma pessoa.",
    "OAUTH_STATE_SIGNING_KEY, already required by the base stack, also signs consent requests.":
      "OAUTH_STATE_SIGNING_KEY, já exigida pela stack base, também assina as solicitações de consentimento.",
    "People sign in through the instance's existing login, such as local password or OIDC. There is no separate identity provider to set up and no client secret to hand out.":
      "As pessoas fazem login pelo acesso que a instância já usa, como login local com senha ou OIDC. Não há um provedor de identidade separado para configurar nem um segredo de cliente para distribuir.",
    "Generate the service secret": "Gere o segredo do serviço",
    "Set both values in .env": "Defina os dois valores no .env",
    "Change the existing lines rather than adding duplicates. An .env created before this release has no REMOTE_MCP_SERVICE_SECRET line; add it once, as shown in the upgrade steps below.":
      "Altere as linhas existentes em vez de adicionar duplicatas. Um .env criado antes desta versão não tem a linha REMOTE_MCP_SERVICE_SECRET; adicione-a uma vez, como mostrado nos passos de atualização abaixo.",
    "Hosted agents, such as Claude on the web, desktop and phone, connect from the internet and only to port 443. For them the origin must be publicly reachable over HTTPS on port 443 with a valid certificate. Codex CLI and Claude Code connect from the person's own machine, so an https origin that machine can reach is enough.":
      "Agentes hospedados, como o Claude na web, no desktop e no celular, conectam-se pela internet e somente à porta 443. Para eles, a origem precisa estar acessível publicamente por HTTPS na porta 443, com um certificado válido. O Codex CLI e o Claude Code conectam-se a partir da máquina da própria pessoa, então basta uma origem https que essa máquina consiga acessar.",
    "Compose and the backend refuse an incomplete configuration":
      "O Compose e o backend recusam uma configuração incompleta",
    "Compose stops before starting anything when BACKPLANE_URL or REMOTE_MCP_SERVICE_SECRET is empty, with a message that names the variable. With the switch on, the backend then refuses to start unless the origin is a bare https:// origin, the secret has at least 32 characters and OAUTH_STATE_SIGNING_KEY is set.":
      "O Compose para antes de iniciar qualquer coisa quando BACKPLANE_URL ou REMOTE_MCP_SERVICE_SECRET está vazia, com uma mensagem que nomeia a variável. Com o interruptor ativado, o backend também se recusa a iniciar, a menos que a origem seja uma origem https:// sem caminho, o segredo tenha pelo menos 32 caracteres e OAUTH_STATE_SIGNING_KEY esteja definida.",
    "The variables, their defaults and the token lifetimes are described in":
      "As variáveis, seus valores padrão e a duração dos tokens estão descritos em",
    "Environment Variables": "Variáveis de ambiente",
    "Switch it on": "Ative",
    "Start the stack with the remote MCP overlay": "Inicie a stack com o overlay do MCP remoto",
    "This one command turns on the backend switch, REMOTE_MCP_ENABLED, builds and starts the mcp-remote service from mcp-server/, and points the frontend's /mcp route at it. The three change together: mcp-remote waits for a healthy backend, and the frontend waits for a healthy mcp-remote.":
      "Este único comando ativa o interruptor do backend, REMOTE_MCP_ENABLED, compila e inicia o serviço mcp-remote a partir de mcp-server/ e aponta para ele a rota /mcp do frontend. Os três mudam juntos: o mcp-remote aguarda um backend saudável, e o frontend aguarda um mcp-remote saudável.",
    "Keep the overlay in every Compose command": "Mantenha o overlay em todo comando do Compose",
    "From now on, pass both files to every docker compose command for this deployment, including ps, logs and build. Running up with docker-compose.prod.yml alone recreates the backend and frontend with the remote MCP off.":
      "A partir de agora, passe os dois arquivos a todo comando docker compose desta implantação, incluindo ps, logs e build. Executar up só com docker-compose.prod.yml recria o backend e o frontend com o MCP remoto desativado.",
    "Verify it": "Verifique",
    "Replace backplane.example.com with the host of your BACKPLANE_URL.":
      "Substitua backplane.example.com pelo host da sua BACKPLANE_URL.",
    "Check discovery, the resource and the service": "Confira a descoberta, o recurso e o serviço",
    "The discovery request returns JSON whose resource is https://backplane.example.com/mcp.":
      "A solicitação de descoberta retorna um JSON cujo resource é https://backplane.example.com/mcp.",
    "The POST returns 401 with a WWW-Authenticate header that contains resource_metadata=. The service is up and refuses callers without a token.":
      "O POST retorna 401 com um cabeçalho WWW-Authenticate que contém resource_metadata=. O serviço está no ar e recusa chamadas sem token.",
    "ps shows mcp-remote as healthy. Its healthcheck passes only while /mcp refuses anonymous callers.":
      "O ps mostra o mcp-remote como healthy. O healthcheck dele só passa enquanto /mcp recusa chamadas anônimas.",
    "Then each person connects their own agent from the app. Connect your agent, on the workspace dashboard, shows the exact URL and the steps for each agent. The person signs in, chooses the workspaces and boards the agent may reach, and approves.":
      "Depois, cada pessoa conecta o próprio agente pela aplicação. Conecte seu agente, no dashboard do espaço de trabalho, mostra a URL exata e os passos para cada agente. A pessoa faz login, escolhe os espaços de trabalho e quadros que o agente pode acessar, e aprova.",
    "What a connection can do":
      "O que uma conexão pode fazer",
    "One connection can reach several workspaces. In each one the person chooses some boards, or All boards. All boards also covers boards created there later, without asking the person again. They can change all of this at any time under Connected agents in the account menu: add or remove workspaces, turn All boards off, and allow or stop changes.":
      "Uma conexão pode acessar vários espaços de trabalho. Em cada um, a pessoa escolhe alguns quadros ou Todos os quadros. Todos os quadros também inclui os quadros criados ali no futuro, sem perguntar de novo à pessoa. Ela pode mudar tudo isso a qualquer momento em Agentes conectados, no menu da conta: adicionar ou remover espaços de trabalho, desativar Todos os quadros e permitir ou interromper alterações.",
    "Permission":
      "Permissão",
    "Scope":
      "Escopo",
    "Remote tools":
      "Ferramentas remotas",
    "Read the chosen boards and their cards and notes":
      "Ler os quadros escolhidos e seus cartões e notas",
    "Leave notes on cards":
      "Deixar notas nos cartões",
    "Create, edit and move cards, and add the person to cards":
      "Criar, editar e mover cartões, e adicionar a pessoa a cartões",
    "Read the person's resolution center in the chosen workspaces and boards: the asks they track and the approvals waiting for them":
      "Ler a central de resolução da pessoa nos espaços de trabalho e quadros escolhidos: os pedidos que ela acompanha e as aprovações que esperam por ela",
    "Reading the chosen boards is part of every connection. Everything else starts off: the agent has to ask for it and the person has to tick it.":
      "A leitura dos quadros escolhidos faz parte de toda conexão. Todo o resto começa desativado: o agente precisa pedir e a pessoa precisa marcar.",
    "Changes work only in the workspaces where the person's role allows them. Where they can only read, the agent can only read too, and the consent page and Connected agents mark that workspace Read only here. Backplane records every change as made by the person, through the agent.":
      "As alterações só funcionam nos espaços de trabalho em que a função da pessoa as permite. Onde ela só pode ler, o agente também só pode ler, e a página de consentimento e Agentes conectados marcam esse espaço de trabalho com Somente leitura aqui. O Backplane registra cada alteração como feita pela pessoa, por meio do agente.",
    "The resolution center is read only, and reading it works whatever the person's role. The agent sees the asks the person tracks from mentions and the approvals waiting for them, only in the connection's workspaces and boards. Where the person chose some boards, items that belong to no board, such as workspace notes and workspace approvals, are left out; with All boards, everything in the workspace counts. Tracking an ask, closing it and deciding an approval stay in Backplane.":
      "A central de resolução é somente leitura, e lê-la funciona qualquer que seja a função da pessoa. O agente vê os pedidos que a pessoa acompanha a partir de menções e as aprovações que esperam por ela, somente nos espaços de trabalho e quadros da conexão. Onde a pessoa escolheu alguns quadros, ficam de fora os itens que não pertencem a nenhum quadro, como as notas e as aprovações do espaço de trabalho; com Todos os quadros, conta tudo o que está no espaço de trabalho. Acompanhar um pedido, encerrá-lo e decidir uma aprovação ficam no Backplane.",
    "Ask a workspace member for a decision as the person, and read the decision requests they sent or received":
      "Pedir uma decisão a um membro do espaço de trabalho em nome da pessoa, e ler as solicitações de decisão que ela enviou ou recebeu",
    "The permission Ask for decisions as you lets the agent send a decision request as the person, in one call and with no confirmation in Backplane. Backplane records that the person's agent sent it and through which connection, and the person asked sees that too: the request shows that the person's agent asked and the name of the connection it used. A person's own agent may also ask that same person. Only the person asked can answer, signed in to Backplane: no connection or API key answers, declines or closes a request. Sending a request approves nothing and starts no work. Every request over a connection carries a request id, ":
      "A permissão Pedir decisões em seu nome permite que o agente envie uma solicitação de decisão em nome da pessoa, em uma única chamada e sem confirmação no Backplane. O Backplane registra que o agente da pessoa a enviou e por qual conexão, e a pessoa consultada também vê isso: a solicitação mostra que o agente da pessoa perguntou e o nome da conexão que ele usou. O próprio agente de uma pessoa também pode perguntar a essa mesma pessoa. Só a pessoa consultada pode responder, com a sessão iniciada no Backplane: nenhuma conexão ou chave de API responde, recusa ou encerra uma solicitação. Enviar uma solicitação não aprova nada nem inicia nenhum trabalho. Toda solicitação enviada por uma conexão leva um identificador de solicitação, ",
    ", so a retry returns the same request and the person is notified once.":
      ", então uma nova tentativa devolve a mesma solicitação e a pessoa é notificada uma única vez.",
    "Every role may grant it. The agent sends and reads decision requests only on cards, and on notes that are on a card, of the boards the connection reaches; it sends only where the person's role allows changes. Requests about a board note that is on no card, or about a workspace note, stay in the app and with a personal API key. With":
      "Todas as funções podem concedê-la. O agente envia e lê solicitações de decisão somente em cartões, e em notas vinculadas a um cartão, dos quadros que a conexão alcança; só envia onde a função da pessoa permite alterações. As solicitações sobre uma nota de quadro que não está em nenhum cartão, ou sobre uma nota do espaço de trabalho, são feitas pela aplicação ou com uma chave de API pessoal. Se a conexão também tiver",
    " as well,":
      ",",
    " also lists those requests. A connection that has ":
      " também inclui essas solicitações. Uma conexão que tem ",
    " without it stays read only and shows no decision requests. To add it to a connection made earlier, the person opens Connected agents in the account menu, chooses Edit access and ticks Ask for decisions as you.":
      " sem esta permissão continua somente leitura e não mostra solicitações de decisão. Para adicioná-la a uma conexão criada antes, a pessoa abre Agentes conectados no menu da conta, escolhe Editar acesso e marca Pedir decisões em seu nome.",
    "Some work stays with people and with local connections that use an API key: deleting anything, changing columns and boards, runs and approvals. Moving accepted work to Done stays with people: a remote agent cannot do it on its own. For the rest, connect the local MCP server as described in":
      "Parte do trabalho fica com as pessoas e com as conexões locais que usam uma chave de API: excluir qualquer coisa, alterar colunas e quadros, execuções e aprovações. Mover para Done o trabalho aceito fica com as pessoas: um agente remoto não pode fazer isso sozinho. Para o resto, conecte o servidor MCP local como descrito em",
    "Installing the MCP Server in Your Agent Client":
      "Instalação do servidor MCP no seu cliente de agentes",
    "Nothing to register in advance": "Nada a registrar com antecedência",
    "Agents identify themselves with a Client ID Metadata Document: their client id is an https URL that the backend reads when a person authorizes the connection. There is no client to pre-register, and dynamic client registration is not offered. A client that requires a pre-registered client id is not supported in this release.":
      "Os agentes se identificam com um Client ID Metadata Document: o client id deles é uma URL https que o backend lê quando uma pessoa autoriza a conexão. Não há cliente a registrar com antecedência, e o registro dinâmico de clientes não é oferecido. Um cliente que exige um client id registrado com antecedência não é compatível nesta versão.",
    "Because the backend reads that document itself, it needs outbound HTTPS to the internet. It reads only public addresses and does not follow redirects.":
      "Como o próprio backend lê esse documento, ele precisa de HTTPS de saída para a internet. Ele lê apenas endereços públicos e não segue redirecionamentos.",
    "Upgrade with the overlay": "Atualize com o overlay",
    "Follow": "Siga",
    "Upgrading Backplane": "Atualização do Backplane",
    "and add the overlay to each command, so mcp-remote is rebuilt from the same checkout as the backend and frontend. Volumes and connections are kept. The remote MCP's migrations are additive: they create its own tables and change no existing ones.":
      "e adicione o overlay a cada comando, para que o mcp-remote seja recompilado a partir do mesmo checkout do backend e do frontend. Os volumes e as conexões são preservados. As migrações do MCP remoto são aditivas: criam tabelas próprias e não alteram nenhuma existente.",
    "An instance installed before this release has an .env copied from the older .env.example, which has no REMOTE_MCP_SERVICE_SECRET line. Upgrading with the base command works unchanged and the remote MCP stays off. Running the overlay without that line stops with Compose's message required variable REMOTE_MCP_SERVICE_SECRET is missing a value. Add the line once, then run the overlay commands below.":
      "Uma instância instalada antes desta versão tem um .env copiado do .env.example anterior, que não tem a linha REMOTE_MCP_SERVICE_SECRET. A atualização com o comando base funciona sem mudanças e o MCP remoto continua desativado. Executar o overlay sem essa linha para com a mensagem do Compose required variable REMOTE_MCP_SERVICE_SECRET is missing a value. Adicione a linha uma vez e depois execute os comandos com o overlay abaixo.",
    "Add the secret line if .env has none": "Adicione a linha do segredo se o .env não a tiver",
    "If the line is already there but empty, paste the output of openssl rand -hex 32 into it instead.":
      "Se a linha já existir mas estiver vazia, cole nela a saída de openssl rand -hex 32.",
    "Rebuild and recreate with the overlay": "Recompile e recrie com o overlay",
    "Switch it off": "Desative",
    "Return to the base stack": "Volte à stack base",
    "This recreates the backend with the switch off and the frontend with /mcp pointing back at the backend. --remove-orphans removes the old mcp-remote container. Even if one were left running, nothing could reach it: /mcp goes to the backend, which answers 404, and the backend no longer resolves tokens.":
      "Isso recria o backend com o interruptor desativado e o frontend com /mcp apontando de volta para o backend. --remove-orphans remove o contêiner mcp-remote antigo. Mesmo que algum continuasse em execução, nada conseguiria alcançá-lo: /mcp vai para o backend, que responde 404, e o backend deixa de resolver tokens.",
    "Connections stay in the database. While the remote MCP is off, people can still see and revoke theirs under Connected agents in the account menu. When you switch it on again, connections that were not revoked and have not expired work again.":
      "As conexões permanecem no banco de dados. Enquanto o MCP remoto está desativado, as pessoas ainda podem ver e revogar as suas em Agentes conectados, no menu da conta. Quando você o ativar de novo, as conexões que não foram revogadas e não expiraram voltam a funcionar.",
    "Going back to an older release": "Voltar para uma versão anterior",
    "Switching the remote MCP off needs no rollback. Returning to a release that predates it is an ordinary rollback: switch it off first, then restore the complete pre-upgrade backup as described in":
      "Desativar o MCP remoto não exige reversão. Voltar para uma versão anterior a ele é uma reversão comum: desative-o primeiro e depois restaure o backup completo anterior à atualização, como descrito em",
    ". An older backend does not recognize the newer migration revisions, so its startup migration fails and it does not start against the upgraded database.":
      ". Um backend anterior não reconhece as revisões de migração mais novas, então a migração de inicialização falha e ele não inicia com o banco de dados atualizado.",
    "Behind an identity-aware proxy": "Atrás de um proxy com reconhecimento de identidade",
    "With Google IAP, oauth2-proxy, Cloudflare Access or a similar gateway in front of Backplane, agents cannot pass the proxy's login: they call some paths machine to machine, without a browser session. Let these paths through to Backplane without the proxy's login. Backplane authenticates them itself with OAuth.":
      "Com Google IAP, oauth2-proxy, Cloudflare Access ou um gateway semelhante na frente do Backplane, os agentes não conseguem passar pelo login do proxy: eles chamam alguns caminhos de máquina para máquina, sem sessão de navegador. Deixe esses caminhos chegarem ao Backplane sem o login do proxy. O próprio Backplane os autentica com OAuth.",
    "Paths agents call without a browser session": "Caminhos que os agentes chamam sem sessão de navegador",
    "Keep the proxy in front of the pages a person uses, including /api/mcp/oauth/authorize, /-/connect and /api/mcp/oauth/consent. Those are browser steps the person takes while signed in. Responses from /mcp may stream, so turn off response buffering on that path and allow long reads; the bundled nginx allows 300 seconds.":
      "Mantenha o proxy na frente das páginas que uma pessoa usa, incluindo /api/mcp/oauth/authorize, /-/connect e /api/mcp/oauth/consent. São etapas que a pessoa realiza no navegador com a sessão iniciada. As respostas de /mcp podem chegar em partes, então desative o buffering de respostas nesse caminho e permita leituras longas; o nginx incluído permite 300 segundos.",
    "Wiring it without Compose": "Configuração sem Compose",
    "If you run the services yourself, reproduce what the overlay does:":
      "Se você executa os serviços por conta própria, reproduza o que o overlay faz:",
    "On the backend, set REMOTE_MCP_ENABLED=true, REMOTE_MCP_SERVICE_SECRET and FRONTEND_URL, the public https:// origin.":
      "No backend, defina REMOTE_MCP_ENABLED=true, REMOTE_MCP_SERVICE_SECRET e FRONTEND_URL, a origem pública https://.",
    "Run backplane-mcp-remote from the mcp-server package of the same checkout; mcp-server/Dockerfile builds an image that runs it. Give it BACKPLANE_URL (the public origin), VALARIS_API_URL (where it reaches the backend privately) and the same REMOTE_MCP_SERVICE_SECRET. It listens on MCP_HOST and MCP_PORT, port 8001 by default.":
      "Execute backplane-mcp-remote a partir do pacote mcp-server do mesmo checkout; mcp-server/Dockerfile compila uma imagem que o executa. Forneça BACKPLANE_URL (a origem pública), VALARIS_API_URL (onde ele acessa o backend de forma privada) e o mesmo REMOTE_MCP_SERVICE_SECRET. Ele escuta em MCP_HOST e MCP_PORT, na porta 8001 por padrão.",
    "On the same public origin, route /mcp to the service, and the two discovery paths and /api/mcp/oauth/ to the backend. The bundled frontend image does this when MCP_UPSTREAM_URL points at the service.":
      "Na mesma origem pública, encaminhe /mcp para o serviço, e os dois caminhos de descoberta e /api/mcp/oauth/ para o backend. A imagem incluída do frontend faz isso quando MCP_UPSTREAM_URL aponta para o serviço.",
    "Environment for each process": "Ambiente de cada processo",
    "Never route the service channel publicly": "Nunca exponha publicamente o canal do serviço",
    "Do not expose /api/internal/ or /api/delegated/ at the public origin. Only the MCP service calls them, directly over your private network.":
      "Não exponha /api/internal/ nem /api/delegated/ na origem pública. Somente o serviço MCP os chama, diretamente pela sua rede privada.",
    "Troubleshooting": "Solução de problemas",
    "Compose stops with required variable REMOTE_MCP_SERVICE_SECRET is missing a value, or the same for BACKPLANE_URL: the variable is empty or absent in .env. An .env created before this release has no REMOTE_MCP_SERVICE_SECRET line at all; add it as shown in the upgrade steps, then run the overlay command again.":
      "O Compose para com required variable REMOTE_MCP_SERVICE_SECRET is missing a value, ou com a mesma mensagem para BACKPLANE_URL: a variável está vazia ou ausente no .env. Um .env criado antes desta versão não tem nenhuma linha REMOTE_MCP_SERVICE_SECRET; adicione-a como mostrado nos passos de atualização e execute de novo o comando com o overlay.",
    "The backend log says Refusing to start: REMOTE_MCP_ENABLED is on, followed by the reason. FRONTEND_URL (BACKPLANE_URL in Compose) must be a bare https:// origin with no path, and REMOTE_MCP_SERVICE_SECRET must have at least 32 characters.":
      "O log do backend diz Refusing to start: REMOTE_MCP_ENABLED is on, seguido do motivo. FRONTEND_URL (BACKPLANE_URL no Compose) deve ser uma origem https:// sem caminho, e REMOTE_MCP_SERVICE_SECRET deve ter pelo menos 32 caracteres.",
    "mcp-remote keeps restarting and its log starts with backplane-mcp-remote: followed by the variable at fault. Check BACKPLANE_URL, VALARIS_API_URL and REMOTE_MCP_SERVICE_SECRET on the service.":
      "O mcp-remote reinicia sem parar e o log dele começa com backplane-mcp-remote: seguido da variável com problema. Confira BACKPLANE_URL, VALARIS_API_URL e REMOTE_MCP_SERVICE_SECRET no serviço.",
    "Agents get 503 with the error temporarily_unavailable and a Retry-After header: mcp-remote could not get a verdict on their tokens from the backend. Agents keep their tokens and retry, so nobody has to connect again, but nothing works until the cause is fixed. The mcp-remote log names the cause, as in the next three entries.":
      "Os agentes recebem 503 com o erro temporarily_unavailable e um cabeçalho Retry-After: o mcp-remote não conseguiu obter do backend um veredito sobre os tokens deles. Os agentes mantêm os tokens e tentam de novo, então ninguém precisa se conectar outra vez, mas nada funciona até a causa ser corrigida. O log do mcp-remote indica a causa, como nas três entradas seguintes.",
    "mcp-remote logs remote mcp: backend unreachable, followed by an error name: the backend is down, or VALARIS_API_URL does not reach it.":
      "O mcp-remote registra remote mcp: backend unreachable, seguido do nome de um erro: o backend está fora do ar ou VALARIS_API_URL não chega até ele.",
    "mcp-remote logs remote mcp: backend answered HTTP 401: the service and the backend hold different REMOTE_MCP_SERVICE_SECRET values. Compose passes the same value to both, so this happens only when you wire them yourself.":
      "O mcp-remote registra remote mcp: backend answered HTTP 401: o serviço e o backend têm valores diferentes de REMOTE_MCP_SERVICE_SECRET. O Compose passa o mesmo valor aos dois, então isso só acontece quando você os configura por conta própria.",
    "mcp-remote logs remote mcp: backend answered HTTP 404: the backend has the remote MCP switched off, or VALARIS_API_URL goes through the public edge, which refuses /api/internal/. Point VALARIS_API_URL at the backend directly.":
      "O mcp-remote registra remote mcp: backend answered HTTP 404: o backend está com o MCP remoto desativado, ou VALARIS_API_URL passa pela borda pública, que recusa /api/internal/. Aponte VALARIS_API_URL diretamente para o backend.",
    "Agents get 429 with the error rate_limited and a Retry-After header, and mcp-remote logs remote mcp: backend rate-limited token checks: the backend is limiting how often the service may check tokens. Agents wait for the Retry-After interval and retry with the same token.":
      "Os agentes recebem 429 com o erro rate_limited e um cabeçalho Retry-After, e o mcp-remote registra remote mcp: backend rate-limited token checks: o backend está limitando a frequência com que o serviço pode verificar tokens. Os agentes aguardam o intervalo do Retry-After e tentam de novo com o mesmo token.",
    "/mcp answers 404: the overlay is missing from the command, or the frontend was not recreated with it. Run the switch-on command again.":
      "/mcp responde 404: falta o overlay no comando, ou o frontend não foi recriado com ele. Execute de novo o comando de ativação.",
    "The consent page shows an error instead of the workspace choice: the agent could not be verified. If the backend logs mcp oauth client metadata rejected, it could not read the agent's metadata document; check its outbound HTTPS.":
      "A página de consentimento mostra um erro em vez da escolha do espaço de trabalho: não foi possível verificar o agente. Se o backend registrar mcp oauth client metadata rejected, ele não conseguiu ler o documento de metadados do agente; confira o HTTPS de saída dele.",
    "An agent gets 401 invalid_token and then says its connection is no longer authorized: the person revoked it, lost access to every workspace it reached, or left it unused for longer than the refresh token lifetime. They connect again from the agent. Only a token the backend refuses gets 401; a backend that cannot answer gives 503 or 429 instead.":
      "Um agente recebe 401 invalid_token e depois informa que a conexão não está mais autorizada: a pessoa a revogou, perdeu o acesso a todos os espaços de trabalho que ela alcançava ou a deixou sem uso por mais tempo que a duração do refresh token. Ela se conecta de novo pelo agente. Só um token que o backend recusa recebe 401; um backend que não consegue responder devolve 503 ou 429.",
    "Claude on the web, desktop or phone cannot connect: the origin is not reachable from the internet on port 443 with a valid certificate.":
      "O Claude na web, no desktop ou no celular não consegue se conectar: a origem não está acessível pela internet na porta 443 com um certificado válido.",
  },
  "upgrading-backplane": {
    "Upgrading the production Compose deployment means choosing a reviewed source revision, rebuilding backend and frontend from that checkout, and recreating the services. Those application services are not currently upgraded by pulling published Backplane image tags.":
      "Atualizar a implantação de produção com Compose significa escolher uma revisão de código analisada, recompilar o backend e o frontend a partir desse checkout e recriar os serviços. Atualmente, esses serviços da aplicação não são atualizados baixando tags de imagens publicadas do Backplane.",
    "Take a complete backup before changing the checkout": "Faça um backup completo antes de mudar o checkout",
    "Follow Backup and Restore for the Postgres dump, uploaded files or GCS bucket, and .env secrets. A database dump alone is not a complete rollback point.":
      "Siga Backup e restauração para o dump do Postgres, os arquivos enviados ou o bucket do GCS e os segredos do .env. Um dump do banco de dados, sozinho, não é um ponto completo de reversão.",
    "Build the reviewed revision": "Compile a revisão analisada",
    "Start from a clean deployment checkout. Fetch the repository, inspect the target commit or release, and check out that exact revision. Do not use an unreviewed moving branch as a production version.":
      "Comece com um checkout de implantação limpo. Busque o repositório, inspecione o commit ou release de destino e selecione essa revisão exata. Não use uma branch móvel não analisada como versão de produção.",
    "Rebuild and recreate": "Recompile e recrie",
    "backend/start-prod.sh runs python -m alembic upgrade head before gunicorn. It tries the migration up to five times with a five-second pause. A backend that never reaches Starting production server... has not completed the upgrade.":
      "backend/start-prod.sh executa python -m alembic upgrade head antes do gunicorn. Ele tenta a migração até cinco vezes, com uma pausa de cinco segundos. Um backend que nunca alcança Starting production server... não concluiu a atualização.",
    "If the remote MCP is switched on, add its overlay to each of these commands, as shown in":
      "Se o MCP remoto estiver ativado, adicione o overlay dele a cada um destes comandos, como mostrado em",
    "Enable the Remote MCP": "Ativação do MCP remoto",
    ". A command without the overlay switches the remote MCP off.": ". Um comando sem o overlay desativa o MCP remoto.",
    "Compose recreation can interrupt requests": "A recriação com Compose pode interromper solicitações",
    "This deployment is not documented as zero-downtime. Recreating the backend or frontend can cause a brief interruption, and a long migration can extend it. Schedule a maintenance window when downtime matters, especially for an old database or an untested migration gap.":
      "Esta implantação não é documentada como sem indisponibilidade. Recriar o backend ou o frontend pode causar uma breve interrupção, e uma migração longa pode prolongá-la. Programe uma janela de manutenção quando a indisponibilidade importar, especialmente para um banco antigo ou um salto de migrações não testado.",
    "Alembic handles missing revisions in order": "O Alembic aplica em ordem as revisões ausentes",
    "Alembic upgrades from the database's current revision to head through every missing migration. You do not need to boot every intervening application release. For a large version gap, rehearse the exact upgrade against a restored copy first so duration and data-dependent failures are known before production.":
      "O Alembic atualiza da revisão atual do banco até head, passando por todas as migrações ausentes. Não é preciso iniciar cada release intermediário da aplicação. Para um salto grande de versões, ensaie primeiro a atualização exata em uma cópia restaurada, para conhecer a duração e as falhas dependentes dos dados antes da produção.",
    "Verify the result": "Verifique o resultado",
    "Check services, readiness, and schema": "Verifique serviços, prontidão e esquema",
    "Confirm the Alembic output marks the current revision as head. Then log in, open an existing board, reload it, and inspect backend logs for migration, startup, authentication, or WebSocket errors. If you operate a separately configured runner, verify it independently after the platform is healthy.":
      "Confirme que a saída do Alembic marca a revisão atual como head. Depois, entre, abra um quadro existente, recarregue-o e inspecione os logs do backend em busca de erros de migração, inicialização, autenticação ou WebSocket. Se você opera um runner configurado separadamente, verifique-o de forma independente quando a plataforma estiver saudável.",
    "A forward migration is not undone by old source": "O código antigo não desfaz uma migração para a frente",
    "Checking out an older commit does not reverse a schema migration and may start incompatible code against the newer schema. Recover by restoring the complete pre-upgrade backup into a controlled stack, or by applying a reviewed forward fix. Do not edit an applied migration or assume alembic downgrade is a safe production rollback.":
      "Selecionar um commit anterior não reverte uma migração do esquema e pode iniciar código incompatível contra o esquema mais novo. Recupere restaurando o backup completo anterior à atualização em uma stack controlada ou aplicando uma correção para a frente analisada. Não edite uma migração já aplicada nem suponha que alembic downgrade seja uma reversão segura em produção.",
    "Record the source SHA beside every backup": "Registre o SHA do código junto de cada backup",
    "Store the exact git commit, Compose project name, and backup timestamp together. A restore is reproducible only when the database, files, secrets, and source revision can be matched.":
      "Armazene juntos o commit exato do git, o nome do projeto do Compose e o horário do backup. Uma restauração só é reproduzível quando o banco de dados, os arquivos, os segredos e a revisão do código podem ser associados.",
  },
  "backup-and-restore": {
    "A recoverable self-hosted backup includes the Postgres database, every uploaded resource, and the complete .env file. Record the source commit and Compose project name with those artifacts.":
      "Um backup recuperável de uma instalação própria inclui o banco de dados Postgres, todos os recursos enviados e o arquivo .env completo. Registre com esses artefatos o commit do código e o nome do projeto do Compose.",
    "Dump Postgres": "Faça o dump do Postgres",
    "Create a custom-format dump": "Crie um dump em formato personalizado",
    "The custom format is compressed and can be restored selectively. Running pg_dump against the live database is transactionally consistent; -T prevents a TTY from corrupting the binary stream.":
      "O formato personalizado é compactado e pode ser restaurado seletivamente. Executar pg_dump contra o banco ativo é transacionalmente consistente; -T impede que uma TTY corrompa o fluxo binário.",
    "Back up the active resource store": "Faça backup do armazenamento de recursos ativo",
    "When GCS_BUCKET is empty, uploads live in the backplane-storage named volume at /data/resources. Docker prefixes the volume with the Compose project name. Confirm the real name with docker volume ls before using it; do not copy the example prefix blindly.":
      "Quando GCS_BUCKET está vazio, os arquivos enviados ficam no volume nomeado backplane-storage, em /data/resources. O Docker prefixa o volume com o nome do projeto do Compose. Confirme o nome real com docker volume ls antes de usá-lo; não copie o prefixo do exemplo sem verificar.",
    "Archive local uploaded resources": "Arquive os recursos locais enviados",
    "GCS deployments need a bucket backup instead": "Implantações com GCS precisam de backup do bucket",
    "When GCS_BUCKET is set, the bucket is the authoritative upload store; archiving the local named volume does not protect those objects. Use your cloud provider's versioning or backup procedure and verify that the bucket recovery point matches the database dump.":
      "Quando GCS_BUCKET está definido, o bucket é o armazenamento autoritativo dos arquivos enviados; arquivar o volume local não protege esses objetos. Use o versionamento ou procedimento de backup do provedor de nuvem e verifique se o ponto de recuperação do bucket corresponde ao dump do banco.",
    "Protect .env as a credential backup": "Proteja o .env como backup de credenciais",
    "Store .env in an encrypted secrets system away from the deployment disk. It contains database credentials, OAUTH_STATE_SIGNING_KEY, INTEGRATIONS_TOKEN_KEY, and any configured provider secrets.":
      "Armazene o .env em um sistema de segredos criptografado e separado do disco da implantação. Ele contém credenciais do banco, OAUTH_STATE_SIGNING_KEY, INTEGRATIONS_TOKEN_KEY e todos os segredos de provedores configurados.",
    "Lost encryption and signing keys cannot be reconstructed": "Chaves de criptografia e assinatura perdidas não podem ser reconstruídas",
    "INTEGRATIONS_TOKEN_KEY decrypts stored git-connection OAuth tokens; without it those database values are unusable. Changing OAUTH_STATE_SIGNING_KEY invalidates signed login sessions and OAuth or OIDC state. Restore the original keys deliberately instead of generating replacements during recovery.":
      "INTEGRATIONS_TOKEN_KEY descriptografa os tokens OAuth armazenados das conexões git; sem ela, esses valores do banco são inutilizáveis. Alterar OAUTH_STATE_SIGNING_KEY invalida sessões de login assinadas e o estado do OAuth ou OIDC. Restaure deliberadamente as chaves originais em vez de gerar substitutas durante a recuperação.",
    "Restore into a controlled stack": "Restaure em uma stack controlada",
    "Put the backed-up .env and the intended source revision in place first. Keep backend and frontend stopped while replacing the database and files. The example below assumes local volume storage.":
      "Coloque primeiro o .env do backup e a revisão de código pretendida. Mantenha backend e frontend parados enquanto substitui o banco e os arquivos. O exemplo abaixo pressupõe armazenamento em volume local.",
    "Run the whole block as a Bash script. It stops on the first error. This example uses a separate project and localhost port; choose an unused port. Preserve archive ownership so the backend can write restored files.":
      "Execute o bloco inteiro como um script Bash. Ele para no primeiro erro. Este exemplo usa um projeto separado e uma porta de localhost; escolha uma porta livre. Preserve a propriedade dos arquivos no backup para que o backend possa gravar nos arquivos restaurados.",
    "Restore database and local resources": "Restaure o banco de dados e os recursos locais",
    "Logical restores must reset timeline visibility metadata from the source PostgreSQL cluster. The normalization step preserves activity records and clears derived history caches before the application starts.": "Restaurações lógicas devem redefinir os metadados de visibilidade da linha do tempo do cluster PostgreSQL de origem. A etapa de normalização preserva os registros de atividade e limpa os caches de histórico derivados antes de iniciar a aplicação.",
    "Newer source automatically upgrades an older dump": "Código mais novo atualiza automaticamente um dump antigo",
    "If you intentionally start a newer checkout, backend startup applies every missing Alembic revision before serving requests. To inspect the old schema unchanged, use the recorded source commit in an isolated environment and do not start a newer backend against it.":
      "Se você iniciar intencionalmente um checkout mais novo, o backend aplicará durante a inicialização todas as revisões ausentes do Alembic antes de servir solicitações. Para inspecionar o esquema antigo sem alterações, use o commit registrado em um ambiente isolado e não inicie contra ele um backend mais novo.",
    "Test recovery regularly": "Teste a recuperação regularmente",
    "Restore into a separate Compose project and port. Verify readiness, login, an existing board and card, and at least one uploaded resource. For GCS, verify an object restored from the matching bucket recovery point. A backup is not proven until this drill succeeds.":
      "Restaure em um projeto do Compose e uma porta separados. Verifique a prontidão, o login, um quadro e um cartão existentes e pelo menos um recurso enviado. Para GCS, verifique um objeto restaurado do ponto de recuperação correspondente do bucket. Um backup não está comprovado até que esse exercício funcione.",
    "Verify artifacts, retention, and source identity": "Verifique artefatos, retenção e identidade do código",
    "Automate size and checksum checks, retain more than one recovery point, and record git rev-parse HEAD. A fresh zero-byte dump or an unlabeled archive is not a usable backup.":
      "Automatize verificações de tamanho e checksum, mantenha mais de um ponto de recuperação e registre git rev-parse HEAD. Um dump recente de zero byte ou um arquivo sem identificação não é um backup utilizável.",
  },
} as const;
