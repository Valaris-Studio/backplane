// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export const PT_BR_CORE_CONCEPTS = {
  "workspaces-boards-columns-cards": {
    "Backplane nests four containers: a ":
      "O Backplane organiza quatro contêineres em níveis: um ",
    workspace: "espaço de trabalho",
    " holds": " contém ",
    boards: "quadros",
    ", each board holds ": ", cada quadro contém ",
    columns: "colunas",
    ", and each column holds ": " e cada coluna contém ",
    cards: "cartões",
    ". Workspace paths start with ":
      ". As rotas de um espaço começam com ",
    ". Your membership determines what you can access there. You can open the directory and the Resolution center before choosing a workspace.":
      ". Sua participação no espaço determina o que você pode acessar. Você pode abrir o diretório e a Central de resolução antes de escolher um espaço.",
    Workspace: "Espaço de trabalho",
    "The workspace is the top-level tenancy unit. It owns boards, members, channels, teams, pipeline config, budgets, API keys, approvals, and activity history. Membership carries one of four roles —":
      "O espaço de trabalho é a unidade de tenancy de nível superior. Ele contém quadros, membros, canais, equipes, configuração de pipeline, orçamentos, chaves de API, aprovações e histórico de atividades. Cada vínculo de membro tem um de quatro níveis de acesso: ",
    " — and access to every feature endpoint resolves through a single dependency that checks the slug against the caller's membership.":
      ". O acesso a todos os endpoints de funcionalidades passa por uma única dependência que verifica o slug em relação ao vínculo de membro da pessoa que fez a chamada.",
    "With ": "Com ",
    ", verified IAP, trusted-proxy, and OIDC callback identities can be provisioned automatically. Local authentication instead uses first-run or administrator-created accounts and does not provide public self-registration. Workspaces themselves are created on demand from the landing page by an authenticated user.":
      ", identidades verificadas por IAP, proxy confiável e callback OIDC podem ser provisionadas automaticamente. A autenticação local usa contas da primeira execução ou criadas por administradores e não oferece cadastro público. Workspaces são criados sob demanda pela página inicial por um usuário autenticado.",
    Board: "Quadro",
    "A board is a kanban project. It owns an ordered list of columns and, transitively, every card in those columns. Eight tabs hang off a board: kanban, definitions, resources, notes, history, timeline, git, and alerts. The kanban tab is where drag-and-drop happens; definitions, files, and notes preserve project context; History is the durable event feed; Timeline replays board state; Git binds repositories; and Alerts holds board-scoped rules.":
      "Um quadro é um projeto kanban. Ele contém uma lista ordenada de colunas e, por consequência, todos os cartões dessas colunas. Há oito abas associadas ao quadro: kanban, definições, recursos, notas, histórico, linha do tempo, git e alertas. A movimentação por arrastar e soltar acontece em kanban; definições, arquivos e notas preservam o contexto do projeto; Histórico é o feed durável de eventos; Linha do tempo reproduz o estado do quadro; Git vincula repositórios; e Alertas contém regras do quadro.",
    "Cards carry a denormalized ": "Os cartões contêm um ",
    " alongside their": " desnormalizado, além do ",
    ". It's redundant — you could walk from card to column to board — but it lets board-level queries skip the join.":
      ". É uma informação redundante, pois seria possível percorrer o caminho do cartão até a coluna e o quadro, mas ela permite que consultas no nível do quadro evitem esse join.",
    "Resources have two navigation scopes. The sidebar's Resources page opens the workspace collection; the board's Resources tab passes that board ID to the same file browser. A frozen board makes its scoped resource view read-only without freezing workspace-wide resources.":
      "Os recursos têm dois escopos de navegação. A página Recursos da barra lateral abre a coleção do workspace; a aba Recursos do quadro passa o ID daquele quadro ao mesmo navegador de arquivos. Um quadro congelado deixa sua visualização de recursos somente leitura sem congelar os recursos de todo o workspace.",
    Column: "Coluna",
    "Columns have a human-facing ": "As colunas têm um ",
    name: "nome",
    " and a semantic": " visível para as pessoas e um ",
    column_type: "column_type",
    ". The types are": ". Os tipos são ",
    ", and ": " e ",
    ". Pipeline stages reference the type, never the name — so a column named \"Review\" and a column named \"Peer Review\" behave identically if they share the":
      ". As etapas do pipeline referenciam o tipo, nunca o nome. Portanto, uma coluna chamada \"Review\" e outra chamada \"Peer Review\" se comportam da mesma forma se compartilharem o tipo ",
    " type. The type is what runners match against when discovering work; the name is what humans read on the board.":
      ". O tipo é o que os runners usam para encontrar trabalho; o nome é o que as pessoas leem no quadro.",
    "Renaming a column is cosmetic. Retyping it changes behavior.":
      "Renomear uma coluna é uma mudança cosmética. Alterar seu tipo muda o comportamento.",
    "Operators sometimes rename \"Backlog\" to \"Intake\" or \"Triage\" expecting the pipeline to notice. It won't. Runners find cards by column type. If you want the backlog-discovery stage to stop matching that column, change the type — not the name. Ask us how we know.":
      "Às vezes, operadores renomeiam \"Backlog\" para \"Intake\" ou \"Triage\" esperando que o pipeline perceba a mudança. Isso não acontece. Os runners encontram cartões pelo tipo da coluna. Se você quiser que a etapa de descoberta do backlog deixe de corresponder àquela coluna, altere o tipo, não o nome. Pergunte como sabemos.",
    Card: "Cartão",
    "Cards are the unit of work. Each has a title, a rich-text description, a ":
      "Os cartões são a unidade de trabalho. Cada um tem título, descrição em texto rico, um ",
    "), a priority, string labels, a status, an optional due date, and a list of":
      "), prioridade, rótulos de texto, status, data de entrega opcional e uma lista de ",
    participants: "participantes",
    ". A participant is a user or runner attached to the card in one of four roles: ":
      ". Um participante é um usuário ou runner vinculado ao cartão em uma de quatro funções: ",
    " (the primary executor), ": " (o responsável principal), ",
    ", or": " ou ",
    ". The one-hero-per-card rule lives in the claim service, not as a database constraint — the hero is how runners coordinate \"I've got this one.\"":
      ". A regra de um único hero por cartão fica no serviço de assunção, e não como uma restrição do banco de dados. É por meio do hero que os runners coordenam a mensagem \"este cartão está comigo\".",
    "Fractional positions": "Posições fracionárias",
    "Columns and cards use ": "Colunas e cartões usam posições ",
    " positions instead of integer ordering. A new item gets ":
      " em vez de ordenação por números inteiros. Um novo item recebe ",
    "; a move computes the midpoint between its new neighbors. No O(N) reorder updates, no index rebuilds, no races when two users drag at the same time. The frontend computes positions; the backend just stores the number. See":
      "; uma movimentação calcula o ponto médio entre os novos vizinhos. Não há atualizações de reordenação O(N), reconstruções de índice nem condições de corrida quando duas pessoas arrastam itens ao mesmo tempo. O frontend calcula as posições; o backend apenas armazena o número. Consulte ",
    "Fractional Indexing": "Indexação fracionária",
    "under Under the Hood for the full story.":
      " em Por dentro da plataforma para ver a explicação completa.",
  },
  runners: {
    "A ": "Um ",
    Runner: "Runner",
    " is the credentialed Go process an operator starts on a laptop, VM, container, or Kubernetes pod. It authenticates with one runner API key, resolves its workspace identity, sends heartbeats, and asks the platform for authoritative configuration. Git, provider CLI, and MCP execution stay on the runner host; the Backplane backend coordinates state and records the audit trail.":
      " é o processo Go com credenciais que um operador inicia em um notebook, VM, contêiner ou pod do Kubernetes. Ele se autentica com uma chave de API de runner, resolve sua identidade e workspace, envia heartbeats e solicita a configuração autoritativa da plataforma. Git, CLI do provedor e execução de MCP permanecem no host do runner; o backend do Backplane coordena o estado e registra a trilha de auditoria.",
    "Executable modes": "Modos executáveis",
    "A bare interactive launch opens the setup wizard. Automation should pass ":
      "Uma inicialização interativa sem argumentos abre o assistente de configuração. A automação deve passar ",
    " and choose one of these explicit modes:":
      " e escolher um destes modos explícitos:",
    "Pipeline mode.": "Modo pipeline.",
    " The default when neither": " É o modo padrão quando não está presente",
    " nor ": " nem ",
    " is present. It polls for claimable cards and executes the platform-authored pipeline.":
      ". Ele consulta cartões disponíveis para assumir e executa o pipeline criado na plataforma.",
    "Doctor.": "Diagnóstico.",
    " performs read-only diagnostics and never starts an agent session or spends model budget. Add ":
      " executa diagnósticos somente leitura e nunca inicia uma sessão de agente nem consome o orçamento do modelo. Adicione ",
    " only when you explicitly want supported local repairs.":
      " somente quando quiser aplicar explicitamente correções locais compatíveis.",
    "Discovery.": "Descoberta.",
    " runs one MCP capability discovery pass and exits.":
      " executa uma passagem de descoberta de capacidades MCP e termina.",
    "Loop mode.": "Modo Loop.",
    " works one board continuously. ": " trabalha continuamente em um quadro. ",
    " selects that board explicitly; otherwise the runner requires one unambiguous configured or platform-bound board.":
      " seleciona esse quadro explicitamente; caso contrário, o runner exige um único quadro inequívoco configurado ou vinculado pela plataforma.",
    " is a loop-only runtime override. When present, it takes precedence over ":
      " é um override de execução exclusivo do Loop. Quando presente, tem precedência sobre ",
    " in YAML. The remaining operational flags include ":
      " no YAML. Os outros flags operacionais incluem ",
    ", and": " e",
    "What every working mode validates": "O que cada modo operacional valida",
    "Load and validate the local YAML file and environment overrides.":
      "Carregar e validar o arquivo YAML local e os overrides do ambiente.",
    "Authenticate, resolve the workspace and runner identity, and start heartbeat reporting.":
      "Autenticar, resolver o workspace e a identidade do runner e iniciar o envio de heartbeats.",
    "Validate the selected provider CLI and the MCP configuration before accepting work.":
      "Validar o CLI do provedor selecionado e a configuração MCP antes de aceitar trabalho.",
    "Fetch platform-authored pipeline or board-loop configuration for the selected mode. Missing or ambiguous authority is a startup error, not a signal to invent a local fallback.":
      "Obter a configuração do pipeline ou do Loop do quadro criada na plataforma para o modo selecionado. Autoridade ausente ou ambígua é um erro de inicialização, não um sinal para inventar um fallback local.",
    "Validated host configuration": "Configuração validada do host",
    "The host file contains connectivity, provider, MCP, and filesystem concerns. Pipeline stages, prompts, and board-loop policy remain platform-owned. At minimum, set an API key, a workspace slug, the MCP config path, and a safe git base directory.":
      "O arquivo do host contém aspectos de conectividade, provedor, MCP e sistema de arquivos. Etapas do pipeline, prompts e a política do Loop do quadro continuam pertencendo à plataforma. No mínimo, defina uma chave de API, o slug do workspace, o caminho da configuração MCP e um diretório-base seguro para git.",
    "runner.yaml — required foundations":
      "runner.yaml: fundamentos obrigatórios",
    "git.base_dir must be outside every Git worktree":
      "git.base_dir deve ficar fora de qualquer worktree do Git",
    "The runner resolves relative paths and ":
      "O runner resolve caminhos relativos e ",
    ", converts the result to an absolute path, and refuses a directory nested inside an existing worktree. Give each runner a dedicated parent directory for the repositories and worktrees it creates.":
      ", converte o resultado em caminho absoluto e recusa um diretório contido em um worktree existente. Dê a cada runner um diretório pai exclusivo para os repositórios e worktrees que ele cria.",
    " and ": " e ",
    " are built-in provider names. Additional providers can be declared under":
      " são nomes de provedores integrados. Provedores adicionais podem ser declarados em",
    ", and model tiers can route work without hard-coding a model into every stage. Use the bundled":
      ", e tiers de modelos podem rotear trabalho sem fixar um modelo em cada etapa. Use o arquivo incluído ",
    " as the complete field reference rather than copying an abbreviated example forward.":
      " como referência completa dos campos, em vez de continuar copiando um exemplo abreviado.",
    "The API still calls runners agents": "A API ainda chama runners de agents",
    "The product term is ": "O termo do produto é ",
    ", while database models, API routes, and MCP tools retain the older ":
      ", enquanto modelos do banco, rotas de API e ferramentas MCP mantêm o vocabulário anterior ",
    " vocabulary. For example, ": ". Por exemplo, ",
    " resolves the runner identity. This is deliberate compatibility, not a second kind of executor.":
      " resolve a identidade do runner. Trata-se de compatibilidade deliberada, não de um segundo tipo de executor.",
  },
  "agent-teams": {
    "An ": "Uma ",
    "agent team": "equipe de agentes",
    " is the membership graph that pairs runners with roles inside a workspace. A runner on its own is just a credential. A role on its own is just a string in a pipeline config. The team is the thing that says \"this runner plays these roles on this board.\" Without it, the runner has no mandate to pick up work.":
      " é o grafo de participação que associa runners a funções dentro de um espaço de trabalho. Isoladamente, um runner é apenas uma credencial. Isoladamente, uma função é apenas uma string na configuração de um pipeline. A equipe é o que determina que \"este runner executa estas funções neste quadro\". Sem ela, o runner não tem autorização para assumir trabalho.",
    Shape: "Estrutura",
    "A team lives in a workspace and is optionally scoped to a single board. It has a slug (unique within the workspace), an":
      "Uma equipe pertence a um espaço de trabalho e pode, opcionalmente, ter seu escopo limitado a um único quadro. Ela tem um slug, único dentro do espaço de trabalho, um campo ",
    " flag, and zero or more ": " e zero ou mais ",
    members: "membros",
    ". Each member is a ": ". Cada membro é um par ",
    " pair carrying a list of role strings — the pipeline personas this runner is authorized to execute for this team.":
      " que contém uma lista de strings de função, ou seja, as personas do pipeline que esse runner está autorizado a executar para a equipe.",
    "Team slugs are unique per workspace and creation is idempotent: a repeat create returns the existing team instead of a 409. Adding a member is idempotent too — if the runner is already on the team, its role list is overwritten, not conflicted.":
      "Os slugs de equipe são únicos por espaço de trabalho, e a criação é idempotente: repetir a criação retorna a equipe existente em vez de um 409. Adicionar um membro também é idempotente: se o runner já estiver na equipe, sua lista de funções será substituída, sem gerar conflito.",
    "Unique roles": "Funções exclusivas",
    "A role declared ": "Uma função declarada como ",
    " in ": " em ",
    "may only be staffed by one member on a team. The three legacy roles —":
      "só pode ser ocupada por um membro da equipe. As três funções legadas, ",
    " — are grandfathered into uniqueness by the backend canonicalization pass. Custom roles default to non-unique unless the operator sets the flag. This prevents two runners racing to claim the same card under the same role; it does not prevent two runners playing different roles on the same card.":
      ", são preservadas como exclusivas pela etapa de canonicalização do backend. Funções personalizadas não são exclusivas por padrão, a menos que o operador ative o campo. Isso impede que dois runners disputem o mesmo cartão com a mesma função; não impede que dois runners executem funções diferentes no mesmo cartão.",
    "Creating a team over MCP": "Criação de uma equipe via MCP",
    "Most operators create teams through the Teams section of the Runners tab, but MCP is the cleaner path when scripting a bootstrap. The call is idempotent on ":
      "A maioria dos operadores cria equipes pela seção Equipes da aba Runners, mas o MCP é o caminho mais direto ao automatizar uma inicialização. A chamada é idempotente em ",
    ", so a repeat returns the existing team.":
      "; portanto, uma repetição retorna a equipe existente.",
    "Create a team, then add a runner to it":
      "Crie uma equipe e depois adicione um runner a ela",
    "Runner vs team": "Runner e equipe",
    "A runner is a credential and a process identity; it exists workspace-independently at the platform level (with an":
      "Um runner é uma credencial e uma identidade de processo; ele existe no nível da plataforma, independentemente de um espaço de trabalho, com uma lista ",
    " list gating where it may work). A team is per-workspace and scopes which roles that runner is allowed to play there. The runner's effective roles on a given workspace come from the intersection of team membership and the pipeline's stage roles — so adding a role to ":
      " que limita onde ele pode trabalhar. Uma equipe pertence a cada espaço de trabalho e define quais funções o runner pode executar ali. As funções efetivas do runner em determinado espaço de trabalho resultam da interseção entre sua participação na equipe e as funções das etapas do pipeline. Portanto, adicionar uma função a ",
    " does nothing until a team member carries that role string.":
      " não tem efeito até que um membro da equipe tenha essa string de função.",
    "Multi-team runners exist in the schema, not in the UI":
      "Runners em várias equipes existem no schema, mas não na interface",
    "The data model supports one runner belonging to multiple teams. The backend helper ":
      "O modelo de dados permite que um runner pertença a várias equipes. O helper do backend ",
    " returns the": " retorna a ",
    first: "primeira",
    " active team an agent is in, and the UI treats the relationship as 1:1. A runner that's a member of two teams will only ever pick up work from the first one today. The simplification will lift when multi-team runners become a real use case. Don't plan around it until it does.":
      " equipe ativa da qual um agente participa, e a interface trata a relação como 1:1. Atualmente, um runner que seja membro de duas equipes só assumirá trabalho da primeira. Essa simplificação será removida quando runners em várias equipes se tornarem um caso de uso real. Não baseie seus planos nisso até lá.",
    "Team membership vs card participant":
      "Participação na equipe e participação no cartão",
    "These sound similar and are not the same. ":
      "Os conceitos parecem semelhantes, mas não são iguais. ",
    "Team membership": "Participação na equipe",
    "is a long-lived authorization — \"this runner may play role X here.\"":
      "é uma autorização duradoura: \"este runner pode executar a função X aqui\". ",
    Participant: "Participante",
    " is per-card — \"this runner is the hero on card 42.\" Runners claim cards by adding themselves as a hero participant at execution time; team membership is what let them even consider claiming.":
      " é específico de cada cartão: \"este runner é o hero do cartão 42\". Os runners assumem cartões adicionando a si mesmos como participante hero no momento da execução; é a participação na equipe que permite que sequer considerem assumir o cartão.",
  },
  "roles-and-pipelines": {
    "A ": "Uma ",
    role: "função",
    " is a pipeline persona — a free-form string like ":
      " é uma persona do pipeline, representada por uma string livre como ",
    " or ": " ou ",
    " or": " ou ",
    ". A ": ". Um ",
    pipeline: "pipeline",
    " is the ordered shape of work: which roles run, in what order, against what columns, under what conditions. Both live in ":
      " é a estrutura ordenada do trabalho: quais funções são executadas, em que ordem, sobre quais colunas e sob quais condições. Ambos ficam em ",
    " on the workspace. This is where a platform stops being a kanban app and starts being an agentic system.":
      " no espaço de trabalho. É aqui que uma plataforma deixa de ser um aplicativo kanban e passa a ser um sistema de agentes.",
    Roles: "Funções",
    "Backplane ships with five default roles, each with hand-written prompt templates in the registry:":
      "O Backplane inclui cinco funções padrão, cada uma com templates de prompt escritos manualmente no registro:",
    " — claims unassigned or rework cards, implements code, requests approval for destructive operations.":
      " — assume cartões sem responsável ou que exigem retrabalho, implementa código e solicita aprovação para operações destrutivas.",
    " — checks out the PR branch, emits structured approve / request-changes decisions.":
      " — faz checkout da branch do PR e emite decisões estruturadas de aprovação ou solicitação de alterações.",
    " — updates docs after merge, adds the":
      " — atualiza a documentação após o merge e adiciona o rótulo ",
    " label.": ".",
    " — investigates a card topic and produces a board note.":
      " — investiga o tema de um cartão e produz uma nota no quadro.",
    " — writes a single plan note for the existing card; the lifecycle saves its findings.":
      " — escreve uma única nota de plano para o cartão existente; o ciclo de vida salva suas conclusões.",
    "These are not an enum. ": "Essas funções não são um enum. ",
    " is a string — operators declare any role they want and the platform picks it up end-to-end. The 2026-04-18 walkthrough defined a custom":
      " é uma string: os operadores declaram qualquer função que quiserem, e a plataforma a incorpora de ponta a ponta. O passo a passo de 18/04/2026 definiu uma função personalizada ",
    " role and ran it to completion without a single line of platform code changing. The scheduler, the prompt synthesis layer, and the runner's generic strategy all handle arbitrary role names natively.":
      " e a executou até o fim sem alterar uma única linha de código da plataforma. O agendador, a camada de síntese de prompts e a estratégia genérica do runner lidam nativamente com nomes de função arbitrários.",
    "Pipeline shape": "Estrutura do pipeline",
    "A pipeline is a version number, an array of stages, and a scheduling block. Each stage declares who runs it, how it finds cards, how it claims, what git it sets up, what LLM config it uses, what sensors gate it, and what to do on success or failure.":
      "Um pipeline é composto por um número de versão, um array de etapas e um bloco de agendamento. Cada etapa declara quem a executa, como encontra cartões, como os assume, qual configuração git prepara, qual configuração de LLM usa, quais sensores condicionam seu avanço e o que fazer em caso de sucesso ou falha.",
    "pipeline_config shape — the full DSL":
      "Estrutura de pipeline_config: a DSL completa",
    "Multiple stages per role": "Várias etapas por função",
    "One role commonly owns several stages. The default orchestrator is wired across four: ":
      "É comum que uma função tenha várias etapas. O orquestrador padrão está configurado em quatro: ",
    " for fresh cards,": " para cartões novos, ",
    " for cards that just cleared an approval gate, ":
      " para cartões que acabaram de passar por um ponto de aprovação, ",
    " for turning reviewer feedback into an action plan, and ":
      " para transformar o feedback do revisor em um plano de ação e ",
    " for applying that plan. The scheduler picks one stage per tick; which one depends on the discover strategy's filter matching an available card.":
      " para aplicar esse plano. O agendador escolhe uma etapa por ciclo; a escolha depende de o filtro da estratégia de descoberta corresponder a um cartão disponível.",
    "Stages are cheap. Reach for a new stage before a new role.":
      "Etapas têm baixo custo. Prefira criar uma nova etapa antes de uma nova função.",
    "If the same runner needs to behave differently in two situations — first pass versus rework, pre-approval versus post-approval — author a second stage under the same role rather than inventing a new role. The scheduler handles the fanout; prompts are keyed on":
      "Se o mesmo runner precisar se comportar de forma diferente em duas situações, como primeira execução e retrabalho ou antes e depois da aprovação, crie uma segunda etapa sob a mesma função em vez de inventar uma nova função. O agendador cuida da distribuição; os prompts são identificados por ",
    "; the runner's identity stays clean. Four stages under ":
      "; a identidade do runner permanece clara. Quatro etapas em ",
    " is the shipped default, not an anti-pattern.":
      " são o padrão fornecido, não um antipadrão.",
    Scheduling: "Agendamento",
    "The ": "O campo ",
    " is either ": " pode ser ",
    ". In ": ". No modo ",
    " mode the runner walks ": ", o runner percorre ",
    " left-to-right and picks the first stage with work; idle stages go on a 4-minute cooldown so they don't get polled every tick. In ":
      " da esquerda para a direita e escolhe a primeira etapa com trabalho; etapas ociosas entram em um período de espera de 4 minutos para não serem consultadas a cada ciclo. No modo ",
    " mode it rotates through the list, skipping any stage currently cooling. Scheduling is re-evaluated every tick against live platform config — add a role via the UI and the runner picks it up on the next poll, no restart.":
      ", ele alterna pela lista, ignorando qualquer etapa que esteja no período de espera. O agendamento é reavaliado a cada ciclo em relação à configuração ativa da plataforma: adicione uma função pela interface, e o runner a reconhecerá na próxima consulta, sem reinicialização.",
  },
  prompts: {
    "A ": "Um ",
    prompt: "prompt",
    " is the LLM instruction for a specific":
      " é a instrução para o LLM associada a um par específico ",
    " pair, optionally scoped to a team. It's the text the runner renders and passes to ":
      ", com escopo opcional para uma equipe. É o texto que o runner renderiza e passa para ",
    " each time it executes that stage. Prompts are where the platform's opinion about how each role should think actually lives.":
      " sempre que executa essa etapa. É nos prompts que reside, de fato, a visão da plataforma sobre como cada função deve pensar.",
    "Three layers": "Três camadas",
    "Prompts resolve through three cooperating layers on the backend:":
      "Os prompts são resolvidos por três camadas que trabalham em conjunto no backend:",
    "Registry.": "Registro.",
    " Hand-written platform defaults for the 21 known ":
      " Padrões da plataforma escritos manualmente para os 21 pares conhecidos ",
    " pairs covering the five shipped roles. These ship with the backend.":
      ", que abrangem as cinco funções fornecidas. Esses padrões são distribuídos com o backend.",
    "Synthesis.": "Síntese.",
    " For any ": " Para qualquer par ",
    " that appears in the live pipeline but isn't in the registry, a minimal placeholder is generated from a shared template. Custom roles are never second-class — the UI always has something to author against.":
      " que apareça no pipeline ativo, mas não esteja no registro, um conteúdo mínimo é gerado a partir de um template compartilhado. Funções personalizadas nunca são tratadas como secundárias: a interface sempre oferece uma base para edição.",
    "Overrides.": "Substituições.",
    " Operator-authored": " Registros ",
    " rows, scoped to": " criados pelo operador, com escopo em ",
    ". An override replaces the body from layer 1 or 2 for that scope.":
      ". Uma substituição troca o corpo proveniente da camada 1 ou 2 para esse escopo.",
    "Runners pull their prompt cache at startup and refresh it every tick. Edit a prompt in the UI and the change takes effect on the next refresh without a runner restart.":
      "Os runners carregam o cache de prompts na inicialização e o atualizam a cada ciclo. Edite um prompt na interface, e a alteração entrará em vigor na próxima atualização, sem reiniciar o runner.",
    "The post-process imperative (the load-bearing idea)":
      "A instrução obrigatória de pós-processamento, uma ideia essencial",
    "This is the single most operator-valuable design choice in the platform. Every stage declares a ":
      "Esta é a escolha de design mais valiosa da plataforma para o operador. Cada etapa declara um ",
    " from a dropdown: ": " em uma lista suspensa: ",
    ", or ": " ou ",
    ". The backend splices the correct tool-call instruction into the prompt body automatically — the operator never has to remember to write \"Step N: call ":
      ". O backend insere automaticamente no corpo do prompt a instrução correta de chamada da ferramenta; o operador nunca precisa se lembrar de escrever \"Etapa N: chame ",
    "\" by hand.": "\" manualmente.",
    "The runner prefers the backend-assembled ":
      "O runner dá preferência ao ",
    "over the raw ": " montado pelo backend, em vez do ",
    ", so edits on a synthesized prompt body retain the imperative. A custom ":
      " bruto; assim, edições no corpo de um prompt sintetizado preservam a instrução obrigatória. Uma função personalizada ",
    " role that the operator authored in the UI will call":
      " criada pelo operador na interface chamará ",
    " correctly, because the imperative was spliced in, not typed.":
      " corretamente, porque a instrução obrigatória foi inserida, e não digitada.",
    "Template variables": "Variáveis de template",
    "Prompt bodies are Go ": "Os corpos dos prompts usam a sintaxe Go ",
    " source. The runner renders them with a context object carrying workspace and card identifiers plus stage-specific fields like review history and the project directives pulled from the board definition.":
      ". O runner os renderiza com um objeto de contexto que contém identificadores do espaço de trabalho e do cartão, além de campos específicos da etapa, como o histórico de revisão e as diretrizes do projeto obtidas da definição do quadro.",
    "Minimal prompt template for a custom researcher role":
      "Template mínimo de prompt para uma função personalizada de pesquisador",
    "The ": "A estrutura ",
    " framing is not decoration. Sonnet-class models treat tool-call results as optional reference and will skip directives they read as background prose. Code-fetched context fetched by the runner and injected into a clearly-labeled mandatory section has measurably better compliance than \"please consider the following\" framings.":
      " não é decorativa. Modelos da classe Sonnet tratam os resultados de chamadas de ferramentas como referências opcionais e ignoram diretrizes que interpretam como texto contextual. O contexto obtido pelo runner por código e inserido em uma seção obrigatória claramente identificada produz uma adesão comprovadamente melhor do que formulações como \"considere o seguinte\".",
    "The prompt editor is a textarea today":
      "Hoje, o editor de prompts é uma área de texto",
    "No syntax highlighting, no variable lint, no live preview, no template-inheritance visualization. It's a text box and a Save button. Operators have flagged this often — the MCP server is the path of least resistance for authoring real prompts today, not the UI. An upgrade is on the backlog. Meanwhile, ":
      "Não há destaque de sintaxe, validação de variáveis, visualização ao vivo nem exibição da herança de templates. Há apenas uma caixa de texto e um botão Salvar. Os operadores apontam essa limitação com frequência; atualmente, o servidor MCP é o caminho mais direto para criar prompts reais, e não a interface. Uma melhoria está no backlog. Enquanto isso, ",
    "typo'd as ": " digitado incorretamente como ",
    " renders as empty string, not an error, so proofread.":
      " é renderizado como uma string vazia, não como um erro. Portanto, revise com atenção.",
  },
  approvals: {
    ", and ": " e ",
    "One category exists specifically for the skills flywheel:":
      "Uma categoria existe especificamente para o volante das habilidades:",
    " starts at a base score of 60, so an agent-proposed ":
      " parte de uma pontuação base de 60, de modo que uma ",
    "skill":
      "habilidade",
    " can never auto-approve. Publishing what future agent sessions are taught is always a human decision, made by someone who can manage skills under the workspace's setting. Approvals offers Decide on these requests only to them; everyone else sees that the request needs someone who can manage skills.":
      " proposta por um agente nunca pode ser aprovada automaticamente. Publicar o que as sessões de agente futuras aprendem é sempre uma decisão humana, tomada por alguém que pode gerenciar habilidades segundo a configuração do espaço de trabalho. Aprovações oferece Decidir nessas solicitações apenas a essas pessoas; os demais veem que a solicitação precisa de alguém que possa gerenciar habilidades.",
    "An ": "Uma ",
    approval: "aprovação",
    " gates a destructive or high-risk operation. An agent describes the intended action and payload, the backend records a scored request, and either policy or a human decides whether execution may continue. The durable approval record is part of the audit trail.":
      " controla uma operação destrutiva ou de alto risco. Um agente descreve a ação e o payload pretendidos, o backend registra uma solicitação pontuada e uma política ou pessoa decide se a execução pode continuar. O registro durável da aprovação faz parte da trilha de auditoria.",
    "Categories and scoring": "Categorias e pontuação",
    "The supported categories are ": "As categorias compatíveis são ",
    ", and": " e",
    ". Each starts from a category base score; payload details such as item count, target environment, destructive schema work, privileged roles, or protected branches can raise or lower the result.":
      ". Cada uma parte de uma pontuação-base por categoria; detalhes do payload, como quantidade de itens, ambiente-alvo, mudanças destrutivas de schema, funções privilegiadas ou branches protegidas, podem aumentar ou reduzir o resultado.",
    "A risk score less than or equal to ": "Uma pontuação de risco menor ou igual a ",
    " is auto-approved. Higher scores create a ":
      " é aprovada automaticamente. Pontuações superiores criam uma decisão ",
    " decision for a human. The current ": " para uma pessoa. O valor atual de ",
    " is a backend constant, not a workspace setting.":
      " é uma constante do backend, não uma configuração do workspace.",
    "Park, continue, and resume": "Estacionar, continuar e retomar",
    "A pending approval does not make the runner wait inside an expensive agent session. The runner checkpoints the work in progress, adds the durable ":
      "Uma aprovação pendente não obriga o runner a esperar dentro de uma sessão de agente cara. O runner cria um checkpoint do trabalho em andamento, adiciona o rótulo durável ",
    " label, parks that card, and continues with other cards. The label survives a runner restart even though the in-memory provider resume token does not.":
      ", estaciona o cartão e continua com outros cartões. O rótulo sobrevive a uma reinicialização do runner, embora o token de retomada do provedor mantido em memória não sobreviva.",
    "Approval WebSocket events wake the runner for a near-immediate check; HTTP reads remain the canonical state check and fallback on every poll cycle. An approved request resumes the parked work when its session token is still available. A pending request or a temporary fetch error stays parked instead of being treated as failure.":
      "Eventos WebSocket de aprovação acordam o runner para uma verificação quase imediata; leituras HTTP continuam sendo a verificação canônica do estado e o fallback em cada ciclo de consulta. Uma solicitação aprovada retoma o trabalho estacionado quando seu token de sessão ainda está disponível. Uma solicitação pendente ou um erro temporário de leitura permanece estacionado em vez de ser tratado como falha.",
    "Approvals page with search, status and category filters, and a decision table":
      "Página de aprovações com busca, filtros de status e categoria e uma tabela de decisões",
    "The approvals page separates discovery from the decision dialog and keeps completed decisions readable.":
      "A página de aprovações separa a descoberta da caixa de decisão e mantém legíveis as decisões concluídas.",
    "Page heading 'Approvals' followed by search, Status, and Category filters plus a visible result count.":
      "Cabeçalho 'Aprovações', seguido de busca, filtros Status e Categoria e uma contagem visível de resultados.",
    "Table columns: Status, Category, Description, Risk, Runner, Created, and Actions.":
      "Colunas da tabela: Status, Categoria, Descrição, Risco, Runner, Criado e Ações.",
    "A pending row opens a dialog with the action description, optional details, a reason field, and Approve and Reject buttons.":
      "Uma linha pendente abre uma caixa com a descrição da ação, detalhes opcionais, um campo de motivo e os botões Aprovar e Rejeitar.",
    "A decided row opens the same dialog read-only with decision, reviewer, timestamp, and reason.":
      "Uma linha decidida abre a mesma caixa em modo somente leitura com decisão, pessoa revisora, horário e motivo.",
    "Decision states": "Estados de decisão",
    "The data model exposes ": "O modelo de dados expõe ",
    ". New requests receive an ": ". Novas solicitações recebem uma marca ",
    "timestamp as age metadata. No current job changes the status automatically at that time, and the timestamp does not prevent a late human decision. If a request does have expired status, the runner leaves its card parked for explicit human recovery instead of treating it as a retry or failed stage.":
      " como metadata de idade. Nenhum processo atual muda o status automaticamente naquele momento, e a marca não impede uma decisão humana tardia. Se uma solicitação tiver status expired, o runner deixa o cartão estacionado para recuperação humana explícita em vez de tratá-lo como nova tentativa ou etapa com falha.",
    "Approval wait is durable, provider continuation is not":
      "A espera pela aprovação é durável; a continuação do provedor não",
    "After a runner restart, the ": "Depois de reiniciar um runner, o rótulo ",
    " label still prevents accidental re-execution, but the provider resume token is gone by design. An operator must decide the request and deliberately retrigger or unpark the card as appropriate.":
      " continua impedindo uma nova execução acidental, mas o token de retomada do provedor desaparece por design. Um operador deve decidir a solicitação e reativar ou retirar o cartão do estado estacionado deliberadamente, conforme o caso.",
    "Rejection is terminal": "A rejeição é terminal",
    "A rejection is not a retry signal. The runner marks the approval path as terminal and routes the card to its blocked failure outcome instead of asking again in a loop. The decision remains in history; recovery is a new, deliberate execution after the underlying concern is resolved.":
      "Uma rejeição não é um sinal de nova tentativa. O runner marca o caminho de aprovação como terminal e direciona o cartão ao resultado bloqueado de falha, em vez de perguntar novamente em loop. A decisão permanece no histórico; a recuperação consiste em uma execução nova e deliberada depois que o problema subjacente for resolvido.",
  },
  "loop-mode": {
    "Completion attempts freeze their input context. Editors warn when active work uses a note, definition, prompt or configuration. Policy preview and save enforce the same 128 KiB mandatory-context limit; the separate 256 KiB execution limit also includes the role prompt and evidence. A rejected result records changed inputs when available. Retry completion preserves the candidate and starts a fresh attempt; Recheck completion context can release an older stale attempt immediately while leaving an unchanged active lease intact.": "As tentativas de conclusão congelam seu contexto de entrada. Os editores avisam quando um trabalho ativo usa uma nota, definição, prompt ou configuração. A prévia e o salvamento da política aplicam o mesmo limite de 128 KiB de contexto obrigatório; o limite separado de execução de 256 KiB também inclui o prompt do papel e as evidências. Um resultado rejeitado registra as entradas alteradas quando disponíveis. Repetir a conclusão preserva o candidato e inicia uma nova tentativa; Rever o contexto de conclusão pode liberar imediatamente uma tentativa antiga obsoleta sem alterar uma reserva ativa cujo contexto não mudou.",
    "Restarting a runner reports pending review, merge, validation and accepted work with its next action. Doctor inspects this state without claiming work, retrying attempts or enabling the loop. A card in a Blocked column can still need a separate source-work decision after a setup problem is repaired; completion review and validation remain independent of that column.": "Ao reiniciar um runner, ele informa o trabalho pendente de revisão, merge, validação e o trabalho aceito, com a próxima ação. Doctor inspeciona esse estado sem reservar trabalho, repetir tentativas ou ativar o loop. Uma tarefa na coluna Bloqueada ainda pode exigir uma decisão separada sobre a implementação após corrigir um problema de configuração; a revisão e a validação de conclusão continuam independentes dessa coluna.",
    "Pipeline mode uses next_assignment for atomic reservation. Loop mode follows the configured prompt for scoped search_cards, dependency checks and move_card, with no atomic reservation. completion_query is a stop condition, not a selection filter.": "O modo pipeline usa next_assignment para reserva atômica. O modo loop segue o prompt configurado para search_cards com escopo definido, verificações de dependências e move_card, sem reserva atômica. completion_query é uma condição de parada, não um filtro de seleção.",
    "completion_policy selects the landing actor, independent source review, forge checks, exact merged-commit validation, evidence-only approval, dependency release at accepted or Done, and automatic or manual completion. A board policy replaces the workspace policy as a whole; null inherits. With no effective policy, legacy enforce_done_merge_gate behavior remains. Only a human workspace administrator may change policy or select evidence_only mode.": "completion_policy seleciona quem mescla, a revisão independente do código, as verificações do forge, a validação do commit mesclado exato, a aprovação de evidências, a liberação de dependências em accepted ou Done e a conclusão automática ou manual. A política do quadro substitui integralmente a do espaço de trabalho; null herda. Sem política efetiva, enforce_done_merge_gate permanece. Somente um administrador humano pode alterar a política ou selecionar evidence_only.",
    "Under an explicit policy, submit_completion_candidate records the real open PR and source execution before landing. Independent source review and validation of the frozen merge SHA are separate phases. get_completion_status shows current acceptance and failures; retry_completion schedules a fresh attempt. Later main advancement does not invalidate that exact accepted SHA. Evidence-only candidates require source SHA, artifact digests and named checks. Report blocked_on_human when a human decision is required; never invent a PR or bypass acceptance.": "Com uma política explícita, submit_completion_candidate registra o PR aberto real e a execução de origem antes da mesclagem. A revisão independente do código e a validação do SHA fixo da mesclagem são fases distintas. get_completion_status mostra a aceitação e as falhas atuais; retry_completion agenda outra tentativa. O avanço posterior de main não invalida esse SHA aceito. Candidatos de evidências exigem SHA de origem, hashes de artefatos e verificações identificadas. Informe blocked_on_human quando uma decisão humana for necessária; nunca invente um PR nem ignore a aceitação.",

    "Choose a model for this run": "Escolher um modelo para esta execução",
    "In the runner's loop setup, keep Follow board settings or choose Choose a model for this run. Select the coding agent and enter the exact model ID accepted by its CLI and your account. The review shows the board request and your selection, even when the board pins a concrete model.": "Na configuração do loop do runner, mantenha Follow board settings ou escolha Choose a model for this run. Selecione o agente de programação e informe o ID exato do modelo aceito pela CLI e pela sua conta. A revisão mostra o que o quadro solicita e sua seleção, mesmo quando o quadro fixa um modelo específico.",
    "Use a custom model for one loop process": "Usar um modelo personalizado para um processo de loop",
    "Both flags are required for a non-interactive loop launch. The choice lasts for this process, including later iterations and keep-alive resumption. It does not change the board or saved profile defaults. Restart without the choice to follow board settings again. Board prompts, tools, budgets and stop conditions still apply.": "Os dois parâmetros são obrigatórios para iniciar um loop sem interação. A escolha vale durante este processo, incluindo as próximas iterações e a retomada com keep-alive. Ela não altera o quadro nem os padrões do perfil salvo. Reinicie sem a escolha para voltar a seguir a configuração do quadro. As instruções, ferramentas, orçamentos e condições de parada do quadro continuam valendo.",
    "Use a concrete model ID rather than a tier alias. Startup checks the selected agent binary, not model access for your account. If the CLI rejects the model, the session fails without substituting another model. Execution records show the effective provider and model. Pipeline stages and subagents launched by the coding agent keep their own model selection.": "Use um ID de modelo específico em vez de um alias de nível. A inicialização verifica o executável do agente selecionado, não o acesso ao modelo pela sua conta. Se a CLI rejeitar o modelo, a sessão falha sem substituí-lo por outro. Os registros de execução mostram o provedor e o modelo efetivos. As etapas do pipeline e os subagentes iniciados pelo agente de programação mantêm sua própria seleção de modelo.",
    "Skills in a loop":
      "Habilidades em um loop",
    "A loop session receives the board's bound":
      "Uma sessão de loop recebe as",
    "skills":
      "habilidades",
    " without any pipeline step: the runner re-fetches the board's effective skill set at the top of every iteration and materializes it into the working tree before the session starts. Bind, pin, or publish mid-run and the next iteration picks up the change, the same live-instrument property as the prompt. Unbind a skill or turn it off and the runner removes its files from the loop working directory before the next session starts.":
      " vinculadas ao quadro sem nenhuma etapa de pipeline: o runner volta a buscar o conjunto efetivo de habilidades do quadro no início de cada iteração e o materializa na árvore de trabalho antes de a sessão começar. Vincule, fixe ou publique durante a execução e a próxima iteração incorpora a mudança, a mesma propriedade de instrumento ao vivo que o prompt tem. Desvincule uma habilidade ou desative-a e o runner remove os arquivos dela do diretório de trabalho do loop antes de a próxima sessão começar.",
    ", on by default in the loop config, a session that proved out a durable method can distill it into a proposed skill via ":
      " (ativado por padrão na configuração do loop), uma sessão que validou um método durável pode destilá-lo em uma habilidade proposta por meio de ",
    " or the older":
      " ou da chamada mais antiga",
    ". Nothing publishes on its own: the proposal waits in the approvals queue for someone with skill rights, and only approval makes it part of what future iterations are taught.":
      ". Nada é publicado sozinho: a proposta aguarda na fila de aprovações por alguém com direitos sobre habilidades, e só a aprovação a torna parte do que as iterações futuras aprendem.",
    "The traffic also flows the other way. With":
      "O tráfego também flui no sentido contrário. Com",
    "Loop mode": "Modo de loop",
    " points a single agent session at a board and lets it work the backlog unattended, one card per iteration. Where a pipeline run is a runner playing configured roles against cards the scheduler hands it, a loop is one prompt executed over and over — each iteration a fresh session with no memory of the last one, re-reading the board to decide what to do next.":
      " direciona uma única sessão de agente a um quadro e permite que ela trabalhe no backlog sem supervisão, um cartão por iteração. Enquanto uma execução de pipeline consiste em um runner desempenhando funções configuradas nos cartões entregues pelo scheduler, um loop executa o mesmo prompt repetidamente. Cada iteração é uma nova sessão, sem memória da anterior, que volta a ler o quadro para decidir o que fazer.",
    "That amnesia is the design, not a limitation. The board is the loop's only durable memory: run-log notes, card descriptions, and the board definition are what one iteration leaves for the next. Anything an iteration learns but does not write down is gone when its session ends.":
      "Essa ausência de memória faz parte do design, não é uma limitação. O quadro é a única memória durável do loop: notas de registro de execução, descrições dos cartões e a definição do quadro são o que uma iteração deixa para a próxima. Tudo o que uma iteração aprende e não registra desaparece quando a sessão termina.",
    "The tuning loop": "O ciclo de ajuste",
    "The runner re-fetches the board's loop config at the top of":
      "O runner consulta novamente a configuração de loop do quadro no início de",
    every: "cada",
    " iteration. That single property turns the loop into a live instrument — you edit the prompt mid-run and the next iteration picks it up with no restart and no redeploy.":
      " iteração. Essa propriedade transforma o loop em um instrumento ao vivo: você edita o prompt durante a execução e a próxima iteração o utiliza sem reiniciar nem fazer novo deploy.",
    "An iteration writes a run-log note on the board.":
      "Uma iteração grava uma nota de registro de execução no quadro.",
    "You read it and fold the lesson into ":
      "Você lê a nota e incorpora o aprendizado em ",
    " — one": " com uma única",
    " call; every operator field is editable.":
      "; todos os campos do operador podem ser editados.",
    "The next iteration runs the new method.":
      "A próxima iteração executa o método atualizado.",
    "Treat the prompt as versioned method, the board's notes as the loop's memory, and the config as the only knob you need mid-run. The most valuable thing an iteration produces is often not its diff but its report of what the prompt got wrong.":
      "Trate o prompt como um método versionado, as notas do quadro como a memória do loop e a configuração como o único controle necessário durante a execução. Muitas vezes, o resultado mais valioso de uma iteração não é o diff, mas o relatório sobre o que o prompt interpretou de forma incorreta.",
    "Operator config fields": "Campos de configuração do operador",
    "The board's Loop dialog is the human control surface. It keeps the enable switch disabled until the first valid save, requires a non-empty loop prompt before enabling, warns before discarding unsaved edits, and explains structured disabled reasons. Templates can fill the prompt and tool allowlist with an overwrite confirmation; prompt-variable chips, provider and model controls, the Tool picker, recent telemetry, the paginated iteration log, and stop transitions are available in the same dialog.":
      "A caixa Loop do quadro é a superfície de controle para pessoas. Ela mantém o seletor de ativação desabilitado até o primeiro salvamento válido, exige um prompt de Loop não vazio antes de habilitar, avisa antes de descartar alterações não salvas e explica motivos estruturados de desativação. Modelos podem preencher o prompt e a lista de ferramentas permitidas com confirmação de substituição; chips de variáveis do prompt, controles de provedor e modelo, seletor de ferramentas, telemetria recente, registro paginado de iterações e transições de parada estão disponíveis na mesma caixa.",
    "Saving config and changing state are separate operations. The dialog saves the operator-owned fields below, while its switch enables or disables the saved loop. The ":
      "Salvar a configuração e mudar o estado são operações separadas. A caixa salva os campos abaixo que pertencem ao operador, enquanto seu seletor habilita ou desabilita o Loop salvo. A ferramenta ",
    " MCP tool covers the same policy surface for agents; omitted fields retain their current values, and the runner re-fetches changes on its next cycle.":
      " do MCP cobre a mesma superfície de políticas para agentes; campos omitidos mantêm seus valores atuais e o runner busca novamente as alterações no próximo ciclo.",
    "Core execution fields: ": "Campos principais de execução: ",
    ", and": " e",
    "Time and money rails: ": "Limites de tempo e dinheiro: ",
    "Failure and human-block rails: ": "Limites de falhas e bloqueios humanos: ",
    "and ": "e ",
    " (default) or": " (padrão) ou",
    ". Under ": ". Com ",
    " the runner pre-flights readiness each cycle and idles for free when nothing is actionable. Use ":
      " o runner verifica a disponibilidade antes de cada ciclo e aguarda sem custo quando não há nada acionável. Use ",
    " for loops whose prompt does non-card work, such as triage or documentation sweeps.":
      " para loops cujo prompt realiza trabalho que não depende de cartões, como triagem ou revisão de documentação.",
    ". A person lands the PR, the loop agent lands its own with plain git, or the platform merge queue lands it — the last is the per-board opt-in for autonomous landing. See the posture matrix below.":
      ". Uma pessoa integra o PR, o agente do loop integra o próprio com git puro, ou a fila de merge da plataforma integra: esta última é a adesão por quadro à integração autônoma. Consulte a matriz de posturas mais adiante.",
    ". What the merge executor requires before landing this board's queued PRs. Resolved live per tick, so flipping it unsticks already-queued entries without re-enqueueing. Fail-closed: an unrecognized policy behaves as ":
      ". Define o que o executor de merge exige antes de integrar os PRs deste quadro que estão na fila. É resolvido ao vivo a cada ciclo, portanto a alteração desbloqueia entradas já enfileiradas sem colocá-las novamente na fila. Uma política desconhecida falha de forma segura e se comporta como ",
    " — server-owned, stamped on every disabled→enabled transition. It defines the budget window, which makes":
      " pertence ao servidor e é registrado em cada transição de desativado para ativado. Ele define a janela de orçamento, por isso",
    "re-enabling the loop your budget reset lever":
      "reativar o loop é o mecanismo para reiniciar o orçamento",
    ". Config edits while enabled preserve it.":
      ". Alterações de configuração enquanto o loop está ativo preservam esse valor.",
    "budget_epoch is not writable": "budget_epoch não pode ser alterado",
    "Like ": "Assim como ",
    " and ": " e ",
    ", it is set by the server. A save that carries it back is rejected. To reset the spend window, disable the loop and enable it again.":
      ", ele é definido pelo servidor. Um salvamento que reenviar esse campo será rejeitado. Para reiniciar a janela de gastos, desative o loop e ative-o novamente.",
    "Parking — the readiness, reconcile, wake chain":
      "Espera: a sequência de disponibilidade, reconciliação e reativação",
    "A loop whose cards are all blocked used to burn a full session discovering it had nothing to do. Under the default":
      "Antes, um loop com todos os cartões bloqueados consumia uma sessão inteira apenas para descobrir que não havia nada a fazer. Com o valor padrão",
    " it does not:": " isso não acontece:",
    "Readiness.": "Disponibilidade.",
    " Before spending anything, the runner asks the backend what is actionable right now — how many cards are workable, blocked, or waiting on a merge.":
      " Antes de gastar, o runner pergunta ao backend o que está acionável naquele momento: quantos cartões podem ser trabalhados, estão bloqueados ou aguardam um merge.",
    "Reconcile.": "Reconciliação.",
    " The merged-PR reconciler moves cards whose PRs have landed into Done, which is what unblocks their dependents. It runs on merge events and on a periodic poll.":
      " O reconciliador de PRs integrados move para Done os cartões cujos PRs já receberam merge, liberando seus dependentes. Ele é executado por eventos de merge e por consulta periódica.",
    "Wake.": "Reativação.",
    " When reconciliation makes something workable, the next cycle starts a real iteration. Until then the loop idles at zero cost, logging its parked state with blocked and awaiting-merge counts each cycle.":
      " Quando a reconciliação torna algum trabalho acionável, o próximo ciclo inicia uma iteração real. Até lá, o loop aguarda sem custo e registra em cada ciclo quantos cartões estão bloqueados ou esperando merge.",
    "So a parked loop is healthy and cheap, not stuck. The way to tell the difference is the parked log line and the readiness endpoint — both report what the runner currently sees.":
      "Portanto, um loop em espera está saudável e não gera custo; ele não está travado. A linha de log do estado em espera e o endpoint de disponibilidade mostram a diferença, pois ambos informam o que o runner vê naquele momento.",
    "Disabled, parked, and keep-alive": "Desabilitado, estacionado e keep-alive",
    "These states answer different questions. ": "Esses estados respondem a perguntas diferentes. ",
    " means the loop is enabled but has no actionable work under its starvation policy. It remains eligible to work and waits at zero session spend. By contrast, ":
      " significa que o Loop está habilitado, mas não há trabalho acionável segundo sua política de inatividade. Ele continua apto a trabalhar e aguarda sem gasto de sessão. Por outro lado, ",
    " means the board loop is disabled but the runner was configured to stay resident with":
      " significa que o Loop do quadro está desabilitado, mas o runner foi configurado para permanecer residente por meio de",
    " or the explicit": " ou do flag explícito",
    " flag. It starts no agent session while disabled.":
      ". Nenhuma sessão de agente é iniciada enquanto ele está desabilitado.",
    "A resident runner wakes on ": "Um runner residente acorda com ",
    " through the workspace WebSocket when possible and falls back to checking at most once per minute. That socket is a wake channel only: control Loop with":
      " pelo WebSocket do workspace quando possível e, como fallback, verifica o estado no máximo uma vez por minuto. Esse socket é somente um canal de ativação: controle o Loop com ",
    ", not ": ", não com ",
    " or": " nem",
    ". If an older backend rejects": ". Se um backend mais antigo rejeitar ",
    ", the runner reports the compatible": ", o runner informa o heartbeat compatível ",
    " heartbeat instead. Re-enabling creates a new budget epoch and starts fresh budget accounting.":
      " em seu lugar. Reabilitar cria uma nova época de orçamento e reinicia sua contabilidade.",
    "Keep-alive does not bypass stop conditions":
      "Keep-alive não ignora as condições de parada",
    "Keep-alive changes only what happens after an operator disables the board loop. The safety rails still exit the process when a run reaches its budget, iteration ceiling, completion query, or another terminal guard. Use a process supervisor if those exits should be restarted.":
      "Keep-alive muda apenas o que acontece depois que um operador desabilita o Loop do quadro. Os limites de segurança ainda encerram o processo quando uma execução atinge o orçamento, o máximo de iterações, a consulta de conclusão ou outra condição terminal. Use um supervisor de processos se essas saídas precisarem ser reiniciadas.",
    "Autonomy posture": "Postura de autonomia",
    "Two questions define how much rope the loop has: who merges the pull requests, and what has to be green first.":
      "Duas perguntas definem o grau de autonomia do loop: quem faz merge dos pull requests e o que precisa estar verde antes.",
    "Human landing (default)": "Integração humana (padrão)",
    "PRs land when a person merges them on the forge. The reconciler still moves the card to Done, so the board stays accurate without anyone touching it. While work is blocked behind those merges the loop parks at zero cost and wakes when a merge unblocks dependencies. This posture needs nothing extra and works on any plan.":
      "Os PRs são integrados quando uma pessoa faz merge no forge. O reconciliador ainda move o cartão para Done, mantendo o quadro correto sem intervenção adicional. Enquanto o trabalho aguarda esses merges, o loop fica em espera sem custo e é reativado quando um merge libera dependências. Essa postura não exige configuração extra e funciona em qualquer plano.",
    "Merge-queue landing (opt-in)": "Integração pela fila de merge (opcional)",
    "A board admin sets ": "Uma pessoa administradora do quadro configura ",
    " and adds the enqueue tool to the loop's allowlist. Loop agents then hand finished PRs to the platform's merge executor, which rebases and lands them subject to":
      " e adiciona a ferramenta de enfileiramento à lista permitida do loop. Os agentes entregam os PRs concluídos ao executor de merge da plataforma, que faz rebase e os integra de acordo com",
    ". A loop rarely parks under this posture because it lands its own green PRs. An agent enqueue on a board without the opt-in is rejected server-side.":
      ". Nessa postura, o loop raramente fica em espera porque integra seus próprios PRs verdes. O servidor rejeita a tentativa de um agente de enfileirar trabalho em um quadro que não tenha habilitado essa opção.",
    "Self-merge landing (prompt-directed)":
      "Aterrissagem self-merge (dirigida pelo prompt)",
    " is the honest name for what a prompt saying \"merge it yourself\" already does: the loop agent merges its own branch and moves its own card, with no reviewed PR by construction. The platform grants nothing here, but the board's done-merge gate would block every Done move under it — so a":
      " é o nome honesto do que um prompt dizendo \"faça o merge você mesmo\" já faz: o agente do loop faz o merge do próprio branch e move o próprio cartão, sem nenhum PR revisado por construção. A plataforma não concede nada aqui, mas o portão de Concluído do quadro bloquearia todo movimento para Concluído sob essa aterrissagem, então um salvamento",
    "human":
      "humano",
    " save that chooses this landing relaxes the gate for that board in the same request. The dialog surfaces the trade as a notice you can decline, an explicitly enforced board is never softened implicitly, and moving the landing off ":
      " que escolhe essa aterrissagem relaxa o portão daquele quadro na mesma requisição. O diálogo apresenta a troca como um aviso que você pode recusar, um quadro cujo portão foi imposto explicitamente nunca é suavizado de forma implícita, e ao mover a aterrissagem para fora de ",
    " re-arms the gate automatically. Agent-key saves never relax anything: a landing an agent stored does not count as consent, and an explicit relax from an agent key is refused.":
      " o portão é reativado automaticamente. Salvamentos com chave de agente nunca relaxam nada: uma aterrissagem armazenada por um agente não conta como consentimento, e um relaxamento explícito a partir de uma chave de agente é recusado.",
    "Every posture reports lifetime cost from provider reports or runner estimates, alongside spending and remaining allowance for the current budget epoch. Restarting preserves the epoch; disabling and re-enabling starts a new one. Session dollar settings are advisory unless the provider and billing mode support enforcement; subscription sessions do not have an enforced dollar cap. Missing required spending history stops execution. The early budget warning and shell deny floor still apply.":
      "Todas as posturas mostram o custo total informado pelos provedores ou estimado pelo runner, junto com os gastos e o valor restante do período de orçamento atual. Reiniciar preserva o período; desativar e reativar inicia um novo. Os valores por sessão são orientativos, a menos que o provedor e o modo de cobrança permitam aplicá-los; sessões por assinatura não têm um teto monetário imposto. A execução para se o histórico de gastos obrigatório estiver indisponível. O alerta antecipado de orçamento e as proibições mínimas do shell continuam valendo.",
    "Forge CI is desirable, never a dependency":
      "A CI do forge é desejável, mas nunca uma dependência",
    "Some repositories cannot run forge CI at all — a free-plan organization where Actions are unavailable, for instance. Rather than making those boards second-class, ":
      "Alguns repositórios não conseguem executar CI no forge, por exemplo uma organização de plano gratuito sem Actions disponíveis. Para não relegar esses quadros, ",
    " skips the CI read entirely and lets the board's review flow be the quality gate. We would rather you land work with an honest gate than pretend a red-or-absent CI signal is green.":
      " ignora completamente a consulta de CI e permite que o fluxo de revisão do quadro seja o controle de qualidade. É melhor integrar trabalho com um controle real do que fingir que um sinal de CI vermelho ou inexistente está verde.",
    "Authoring cards for a loop": "Criação de cartões para um loop",
    "Shared-file conflicts between parallel cards are structural, not incidental. Any two cards that append to the same status section, register into the same map, or edit the same barrel export":
      "Conflitos em arquivos compartilhados entre cartões paralelos são estruturais, não acidentais. Dois cartões que adicionam conteúdo à mesma seção de status, se registram no mesmo mapa ou editam o mesmo barrel export",
    will: "vão",
    " conflict when their PRs land. Author them so the collision never exists:":
      " entrar em conflito quando seus PRs forem integrados. Estruture os cartões para que essa colisão não exista:",
    "Prefer ": "Prefira ",
    "per-card registration files": "arquivos de registro por cartão",
    " plus a generated or union registry over one file every card edits.":
      " com um registro gerado ou combinado, em vez de um arquivo editado por todos os cartões.",
    "append-only logs": "logs somente de acréscimo",
    " over in-place status tables — two appends merge cleanly, two edits of the same row do not.":
      " em vez de tabelas de status alteradas no lugar. Dois acréscimos fazem merge de forma limpa; duas edições da mesma linha, não.",
    "File ": "Crie ",
    "explicit integration cards": "cartões de integração explícitos",
    " for union merges, with dependency edges on the cards they integrate. Do not leave the last parallel card to implicitly merge everything.":
      " para merges de união, com dependências para os cartões que integram. Não deixe para o último cartão paralelo a tarefa implícita de unir tudo.",
    "When a card needs an earlier card's unmerged interfaces, copy those interface files verbatim into its branch. They are identical at merge time and rebase away cleanly — which beats stacking branches.":
      "Quando um cartão precisa das interfaces ainda não integradas de um cartão anterior, copie esses arquivos de interface literalmente para sua branch. Eles serão idênticos no momento do merge e desaparecerão de forma limpa durante o rebase, o que é melhor do que empilhar branches.",
    "Write the general rule into the card, not the note":
      "Registre a regra geral no cartão, não na nota",
    "When an iteration hits a non-obvious constraint, have it write the rule into the affected card's description as an as-built block. The next iteration reads cards it is about to work; it may never read a note filed under a different card.":
      "Quando uma iteração encontrar uma restrição pouco evidente, faça com que registre a regra na descrição do cartão afetado como um bloco as-built. A próxima iteração lê os cartões em que vai trabalhar, mas talvez nunca leia uma nota associada a outro cartão.",
    "Knowing why it stopped": "Entender por que parou",
    "A loop should never spin on a state it cannot change. Instruct the prompt to disable the loop with a one-line reason whenever the objective is complete or a human decision is genuinely required — that reason is the first thing you see when you come back to the board.":
      "Um loop nunca deve continuar executando sobre um estado que não pode alterar. Oriente o prompt a desativar o loop com um motivo de uma linha quando o objetivo estiver concluído ou quando uma decisão humana for realmente necessária. Esse motivo será a primeira informação exibida ao voltar ao quadro.",
    "Prompt fragment — disable with a reason":
      "Trecho de prompt: desativar com um motivo",
    "The rails write machine-readable reasons of their own when they stop a loop — budget exhausted, iteration ceiling reached, too many consecutive failures — so a stopped loop always explains itself in the same place.":
      "Os limites registram motivos legíveis por máquina quando interrompem um loop, como orçamento esgotado, máximo de iterações atingido ou falhas consecutivas em excesso. Assim, um loop interrompido sempre explica a causa no mesmo lugar.",
    "Which component owns what": "Qual componente é responsável por cada função",
    "A recurring diagnosis mistake is looking for a loop feature in the wrong binary. Before concluding a build is stale, check who owns the feature:":
      "Um erro comum de diagnóstico é procurar uma função do loop no binário errado. Antes de concluir que uma build está desatualizada, verifique qual componente é responsável:",
    Backend: "Backend",
    " and": " e",
    " enforcement, the merge queue worker, the merged-PR reconciler, readiness and history endpoints, and workspace git credentials. The runner never reads the first two.":
      " aplicam as políticas, junto com o worker da fila de merge, o reconciliador de PRs integrados, os endpoints de disponibilidade e histórico e as credenciais git do espaço de trabalho. O runner nunca lê os dois primeiros valores.",
    "MCP server": "Servidor MCP",
    " — the tools themselves. The runner passes tool ":
      " contém as ferramentas. O runner repassa os ",
    names: "nomes",
    " through to the agent allowlist verbatim.":
      " das ferramentas literalmente para a lista permitida do agente.",
    Runner: "Runner",
    " — parking, budget caps, iteration continuity, and the outcome schema. It stores nothing; it reads":
      " gerencia a espera, os limites de orçamento, a continuidade das iterações e o schema de resultados. Ele não armazena nada; lê",
    " from the platform each iteration.": " da plataforma em cada iteração.",
    "Backend features arrive with deploys. When a runner meets an endpoint that is not there yet, it treats the feature as unsupported and degrades gracefully rather than failing the iteration.":
      "As funções do backend chegam com os deploys. Quando um runner encontra um endpoint que ainda não existe, trata a função como não compatível e opera de forma degradada em vez de fazer a iteração falhar.",
    Templates: "Templates",
    "Most loops should not start from a blank prompt. A ":
      "A maioria dos loops não deveria começar com um prompt em branco. Um ",
    "loop template": "loop template",
    " carries the prompts, the tool allowlist, and sensible rails, with the run-specific parts left as named ":
      " traz os prompts, a lista de permissões de ferramentas e limites razoáveis, deixando as partes específicas de cada execução como ",
    slots: "slots",
    " you fill in. The maintained starting point is ":
      " nomeados que você preenche. O ponto de partida que mantemos é ",
    "Coding Loop v2": "Coding Loop v2",
    "Templates live in the Runner console under ":
      "Os templates ficam no console do Runner, em ",
    ". Pick one, run ": ". Escolha um, execute ",
    fit: "fit",
    " against your board to see what the template expects that the board does not yet have, fill the slots (each carries help text explaining what a good value looks like), preview the fully rendered prompts, and save. Prompts are rendered at save time and stored as ordinary loop config, so the runner reads exactly what it always read — and enabling the loop stays a separate, deliberate act.":
      " no seu quadro para ver o que o template espera e o quadro ainda não tem, preencha os slots (cada um traz um texto de ajuda explicando como é um bom valor), visualize os prompts já renderizados e salve. Os prompts são renderizados no momento do salvamento e armazenados como configuração comum do loop, então o runner lê exatamente o que sempre leu — e ativar o loop continua sendo um ato separado e deliberado.",
    "A bound board refuses hand edits to its prompts rather than silently overwriting them on the next render; detach it first if you want raw text. Each iteration a bound board runs is stamped with the template it came from, which is what gives a template a track record.":
      "Um quadro vinculado recusa edições manuais em seus prompts em vez de sobrescrevê-las silenciosamente na próxima renderização; desvincule-o primeiro se quiser editar o texto direto. Cada iteração executada por um quadro vinculado é marcada com o template de origem, e é isso que dá a um template um histórico de resultados.",
    "The catalog behind that page is":
      "O catálogo por trás dessa página é",
    ". It lists system templates first — code-defined, versioned with the app, so an upgrade is what updates them — then templates authored in your workspace. Entries are summaries; prompts, slots, and tool grants live behind the per-template fetch. Retired system lineages disappear from the catalog but their slugs still resolve, so a board bound to one reports drift instead of breaking.":
      ". Ele lista primeiro os templates de sistema — definidos em código e versionados com o aplicativo, de modo que o que os atualiza é um upgrade — e depois os templates criados no seu espaço de trabalho. As entradas são resumos; os prompts, os slots e as permissões de ferramentas ficam atrás da consulta por template. Linhagens de sistema aposentadas desaparecem do catálogo, mas seus slugs continuam resolvendo, então um quadro vinculado a uma delas relata drift em vez de quebrar.",
    "The full operator playbook — templates and slots, forge sharp edges, and credential troubleshooting — lives at":
      "O playbook completo do operador, com templates e slots, particularidades do forge e solução de problemas de credenciais, está em",
    " in the Backplane repository, with the contract of record in ":
      " no repositório Backplane, e o contrato de referência está em ",
  },
  skills: {
    "A ":
      "Uma ",
    "skill":
      "habilidade",
    " is a method your agents can follow, written once and reused: a debugging routine, a release checklist, a set of conventions. Each skill is a folder with a ":
      " é um método que seus agentes podem seguir, escrito uma vez e reutilizado: uma rotina de depuração, uma lista de verificação para publicar uma versão, um conjunto de convenções. Cada habilidade é uma pasta com um arquivo ",
    " file and optional support files. The file opens with YAML frontmatter:":
      " e arquivos de apoio opcionais. O arquivo começa com um frontmatter YAML:",
    " and ":
      " e ",
    " give the skill its identity, and ":
      " dão à habilidade sua identidade, e ",
    " names the toolset ids its guidance assumes are loaded. The body is plain markdown, the same open convention coding agents already discover in project directories. The platform stores every file verbatim and never parses, rewrites or summarizes a skill body.":
      " nomeia os ids de toolsets que sua orientação presume carregados. O corpo é markdown puro, a mesma convenção aberta que os agentes de código já descobrem nos diretórios de projeto. A plataforma armazena cada arquivo literalmente e nunca analisa, reescreve nem resume o corpo de uma habilidade.",
    "A minimal SKILL.md":
      "Um SKILL.md mínimo",
    "The Skills page":
      "A página Habilidades",
    "The Skills page lists everything in one place, under three headings:":
      "A página Habilidades reúne tudo em um só lugar, sob três títulos:",
    "In this workspace":
      "Neste espaço de trabalho",
    "Built-in catalog":
      "Catálogo integrado",
    "and ":
      "e ",
    "Suggested sources":
      "Fontes sugeridas",
    ". One search box, focused with":
      ". Uma única caixa de busca, que recebe o foco com",
    ", filters all three by name, slug, description and declared toolsets; a suggested source also matches through the skills it contains. Paste a GitHub repository, such as":
      ", filtra os três por nome, slug, descrição e toolsets declarados; uma fonte sugerida também aparece por meio das habilidades que contém. Cole um repositório do GitHub, como",
    ", and the list offers to look for skills in it. The selected skill, catalog entry or source is part of the page address, so a link opens the same one for someone else.":
      ", e a lista oferece procurar habilidades nele. A habilidade, a entrada do catálogo ou a fonte selecionada faz parte do endereço da página, então um link abre a mesma para outra pessoa.",
    "A chip on a workspace skill shows where it stands:":
      "Um selo em cada habilidade do espaço de trabalho mostra em que estado ela está:",
    "Draft":
      "Rascunho",
    ": saved but not published. No agent receives a draft.":
      ": salva, mas não publicada. Nenhum agente recebe um rascunho.",
    "New draft":
      "Novo rascunho",
    ": published, with a newer draft waiting to be published.":
      ": publicada, com um rascunho mais recente aguardando publicação.",
    "Proposed":
      "Proposta",
    ": saved by an agent and waiting for a person to approve it.":
      ": salva por um agente e aguardando a aprovação de uma pessoa.",
    "Archived":
      "Arquivada",
    ": hidden from the list unless you turn on Show archived.":
      ": oculta na lista, a menos que você ative Mostrar arquivadas.",
    "A skill imported from GitHub carries a GitHub mark, and its":
      "Uma habilidade importada do GitHub leva uma marca do GitHub, e a seção",
    "Origin":
      "Origem",
    " names the repository and, for each import, the commit and the branch or tag it came from. Activating a catalog entry copies it into the workspace and publishes it. From then on it is workspace content, versioned like any other skill, and editing it does not change the catalog.":
      " dela indica o repositório e, para cada importação, o commit e a branch ou tag de onde veio. Ativar uma entrada do catálogo a copia para o espaço de trabalho e a publica. A partir daí ela é conteúdo do espaço de trabalho, versionada como qualquer outra habilidade, e editá-la não altera o catálogo.",
    "How skills work":
      "Como as habilidades funcionam",
    ", at the top of the page, opens a short guide with two tracks: in your own agent sessions and in automated runs. Each step comes with a prompt you can copy into your agent. The guide opens by itself while the workspace has no skills, and you can collapse it or hide it.":
      ", no topo da página, abre um guia curto com duas trilhas: nas suas próprias sessões com agentes e em execuções automatizadas. Cada passo traz um prompt que você pode copiar para o seu agente. O guia abre sozinho enquanto o espaço de trabalho não tem habilidades, e você pode recolhê-lo ou ocultá-lo.",
    "Each skill has a ":
      "Cada habilidade tem um painel ",
    "Use this skill":
      "Usar esta habilidade",
    " panel with the same choices for that one skill: a prompt that asks your agent to install it, the .zip to unpack into your agent's skills folder, a link to bind it on a board, and a prompt that improves it with what a session taught your agent. A skill with no published version says so instead, because agents cannot use it yet.":
      " com as mesmas opções para aquela habilidade: um prompt que pede ao seu agente que a instale, o .zip para descompactar na pasta de habilidades do seu agente, um link para vinculá-la em um quadro e um prompt que a melhora com o que uma sessão ensinou ao seu agente. Uma habilidade sem versão publicada avisa isso no lugar, porque os agentes ainda não podem usá-la.",
    "Who can manage skills":
      "Quem pode gerenciar as habilidades",
    "The workspace setting ":
      "A configuração do espaço de trabalho ",
    " decides who can create, edit, publish, restore, archive and bind skills, and approve what agents propose. With":
      " decide quem pode criar, editar, publicar, restaurar, arquivar e vincular habilidades, e aprovar o que os agentes propõem. Com",
    "Admins and owners only":
      "Somente administradores e proprietários",
    ", the default, members can read skills and import drafts, which an admin or owner has to publish. With":
      ", o padrão, os membros podem ler habilidades e importar rascunhos, que um administrador ou proprietário precisa publicar. Com",
    "Members, admins and owners":
      "Membros, administradores e proprietários",
    ", members can do all of it. Viewers can only read. Under either setting, agents never publish on their own. An admin or owner changes the setting in workspace settings, from a signed-in browser session; an API key cannot change it.":
      ", os membros podem fazer tudo isso. Os visualizadores só podem ler. Em nenhuma das duas configurações os agentes publicam por conta própria. Um administrador ou proprietário altera a configuração nas configurações do espaço de trabalho, em uma sessão iniciada no navegador; uma chave de API não pode alterá-la.",
    "Retiring a skill is a ":
      "Aposentar uma habilidade é um ",
    "soft archive":
      "arquivamento suave",
    ", never a delete. An archived skill keeps serving the boards already bound to it, so a working pipeline does not change because someone tidied the library. Until it is unarchived it cannot be bound to another board, take new proposals or be checked for updates.":
      ", nunca uma exclusão. Uma habilidade arquivada continua sendo servida aos quadros que já estavam vinculados a ela, então um pipeline em funcionamento não muda porque alguém organizou a biblioteca. Até ser desarquivada, ela não pode ser vinculada a outro quadro, receber novas propostas nem ter atualizações verificadas.",
    "Versions and bindings":
      "Versões e vinculações",
    "Versions are integers, each carrying a content hash over the bundle's files. A published version is immutable: fixing a typo means publishing the next version, and the hash is what lets you prove byte-for-byte which method an agent was given. Drafts and pending proposals exist alongside published versions but are never served.":
      "As versões são números inteiros e cada uma carrega um hash de conteúdo sobre os arquivos do pacote. Uma versão publicada é imutável: corrigir um erro de digitação significa publicar a próxima versão, e o hash é o que permite provar byte a byte qual método um agente recebeu. Rascunhos e propostas pendentes coexistem com as versões publicadas, mas nunca são servidos.",
    "Every skill keeps its history: who saved each version, with which kind of credential and why, and a per-file diff between two versions. Restoring an earlier published version publishes its files as a new version, so history only grows. A change names the version it was made on. If a newer version has been published since, the change is refused with a 409 and nothing is overwritten. Any version can be downloaded as a zip of exactly the stored files.":
      "Cada habilidade mantém seu histórico: quem salvou cada versão, com que tipo de credencial e por quê, e um diff por arquivo entre duas versões. Restaurar uma versão publicada anterior publica seus arquivos como uma nova versão, então o histórico só cresce. Uma alteração indica a versão sobre a qual foi feita. Se uma versão mais recente tiver sido publicada desde então, a alteração é recusada com um 409 e nada é sobrescrito. Qualquer versão pode ser baixada como um zip com exatamente os arquivos armazenados.",
    "A board's relationship to a skill has three states, set in the board's settings:":
      "A relação de um quadro com uma habilidade tem três estados, definidos nas configurações do quadro:",
    "Unbound":
      "Sem vínculo",
    ", the default: the skill does not reach the board.":
      ", o padrão: a habilidade não chega ao quadro.",
    "Bound":
      "Vinculada",
    ": agents on this board receive the skill.":
      ": os agentes deste quadro recebem a habilidade.",
    "Bound, turned off":
      "Vinculada, desativada",
    ": the binding and its pin stay on the board, but nothing is sent to agents.":
      ": a vinculação e a fixação dela continuam no quadro, mas nada é enviado aos agentes.",
    "A binding either follows ":
      "Uma vinculação segue ",
    "Latest published":
      "Última publicada",
    ", which moves to each new version as it is published, or is pinned to one version, which does not change until someone changes it in the board settings.":
      ", que passa para cada nova versão à medida que é publicada, ou fica fixada em uma versão, que não muda até que alguém a altere nas configurações do quadro.",
    "The board's ":
      "O ",
    "effective set":
      "conjunto efetivo",
    ", what agents actually receive, follows from three rules: only bindings that are turned on count; the pinned version is used when there is a pin, otherwise the latest published version; and a binding that resolves to no published version drops out. A skill that only has drafts, or a pin at a version that is not published, reaches no run.":
      " do quadro, ou seja, o que os agentes realmente recebem, resulta de três regras: só contam as vinculações ativadas; usa-se a versão fixada quando há fixação e, caso contrário, a última versão publicada; e uma vinculação que não resolve para nenhuma versão publicada fica de fora. Uma habilidade que só tem rascunhos, ou uma fixação em uma versão não publicada, não chega a nenhuma execução.",
    "How skills reach agents":
      "Como as habilidades chegam aos agentes",
    "The runner ":
      "O runner ",
    "pre-materializes":
      "pré-materializa",
    " the board's effective set into the working tree before the LLM launches, at each coding agent's own discovery path:":
      " o conjunto efetivo do quadro na árvore de trabalho antes de o LLM iniciar, no caminho de descoberta próprio de cada agente de código:",
    " for Claude Code,":
      " para o Claude Code e",
    " for Codex. Files are written verbatim; the agent finds them the way it finds any project-local skill. Nothing is spliced into a prompt, and the runner has no opinion about what a skill says.":
      " para o Codex. Os arquivos são gravados literalmente; o agente os encontra do mesmo modo que encontra qualquer habilidade local do projeto. Nada é inserido em um prompt, e o runner não tem opinião sobre o que uma habilidade diz.",
    "In a pipeline, that copy happens in the ":
      "Em um pipeline, essa cópia acontece na etapa de ciclo de vida ",
    "lifecycle step: after ":
      "que vem depois de ",
    ", because it needs the clone, and before the ":
      ", porque ela precisa do clone, e antes da etapa ",
    " step, because the agent must see the files at launch. In":
      ", porque o agente precisa ver os arquivos ao iniciar. No",
    "loop mode":
      "modo de loop",
    " no step is needed: the effective set is fetched again at the top of every iteration, so a newly bound skill or a version change is live on the next iteration with no restart, and a skill that was unbound or turned off is removed from the loop working directory before the next session starts.":
      " nenhuma etapa é necessária: o conjunto efetivo é buscado novamente no início de cada iteração, então uma habilidade recém-vinculada ou uma mudança de versão já vale na iteração seguinte, sem reiniciar nada, e uma habilidade desvinculada ou desativada é removida do diretório de trabalho do loop antes de a próxima sessão começar.",
    "Stored pipelines predating skills need the step added":
      "Pipelines salvos antes das habilidades precisam que a etapa seja adicionada",
    "A pipeline config saved before the skills registry existed has no":
      "Uma configuração de pipeline salva antes de o registro de habilidades existir não tem nenhuma etapa",
    " step, and the platform does not inject one. Bind all the skills you want: nothing materializes until you add the step to each role's lifecycle in the":
      " e a plataforma não injeta uma. Vincule todas as habilidades que quiser: nada é materializado até você adicionar a etapa ao ciclo de vida de cada função no",
    "pipeline builder":
      "construtor de pipelines",
    "Materialized skills never land in diffs or PRs. The runner appends the skills directory to ":
      "Habilidades materializadas nunca aparecem em diffs nem em PRs. O runner acrescenta o diretório de habilidades a ",
    " before writing the first file, refuses to overwrite any path the repository already tracks, and removes exactly the directories it wrote during cleanup. A skill leaking into a commit would put workspace content into a customer PR.":
      " antes de gravar o primeiro arquivo, recusa-se a sobrescrever qualquer caminho que o repositório já rastreie e remove exatamente os diretórios que gravou durante a limpeza. Uma habilidade vazando para um commit colocaria conteúdo do espaço de trabalho no PR de um cliente.",
    "Your own agent sessions skip materialization: ":
      "As suas próprias sessões com agentes pulam a materialização: ",
    "returns the workspace library, or with a board id that board's effective set, and ":
      "retorna a biblioteca do espaço de trabalho, ou, com um id de quadro, o conjunto efetivo desse quadro, e ",
    " returns each file, with long text files truncated and binary files listed without their content; called again with a file's ":
      " retorna cada arquivo, com os arquivos de texto longos truncados e os binários listados sem o conteúdo; chamado de novo com o ",
    ", it returns that file whole. Your agent installs a skill by fetching every file whole and writing it into its own skills folder unchanged; the guide and Use this skill give you the prompt that asks it to.":
      " de um arquivo, retorna esse arquivo completo. O seu agente instala uma habilidade buscando cada arquivo completo e gravando-o sem alterações na própria pasta de habilidades; o guia e Usar esta habilidade fornecem o prompt que pede isso a ele.",
    "Toolsets enforce, skills guide":
      "Os toolsets impõem, as habilidades orientam",
    "No client can scope an MCP listing from a skill. A skill's":
      "Nenhum cliente pode restringir uma listagem MCP a partir de uma habilidade. O",
    " is a pre-approval hint some agents honour; it never removes a tool from what the server lists. The toolset is what the server lists and allows: ":
      " de uma habilidade é uma dica de pré-aprovação que alguns agentes respeitam; ele nunca remove uma ferramenta do que o servidor lista. O toolset é o que o servidor lista e permite: ",
    "decides the hand, and a tool outside it cannot be listed or called. See the ":
      "decide a mão, e uma ferramenta fora dela não pode ser listada nem chamada. Consulte a referência de ",
    "MCP Toolsets":
      "Toolsets MCP",
    "reference.":
      "para mais detalhes.",
    "A skill declares the hand it plays in. ":
      "Uma habilidade declara a mão em que joga. ",
    " in the frontmatter names the toolset ids the skill was written for, so a reader, and the platform, can tell whether the guidance and the session's hand agree. The platform warns in two places: the Skills page flags a skill whose text names tools outside its declared toolsets, and board settings flag a bound skill that expects tools the board's loop does not allow. Neither warning changes what is served.":
      " no frontmatter nomeia os ids de toolsets para os quais a habilidade foi escrita, para que um leitor, e a plataforma, saibam se a orientação e a mão da sessão concordam. A plataforma avisa em dois lugares: a página Habilidades sinaliza uma habilidade cujo texto nomeia ferramentas fora dos seus toolsets declarados, e as configurações do quadro sinalizam uma habilidade vinculada que espera ferramentas que o loop do quadro não permite. Nenhum aviso muda o que é servido.",
    "The runner never parses ":
      "O runner nunca analisa ",
    ". It materializes the files verbatim; the declaration is validated when a version is stored and read from SKILL.md whenever the skill is served, shown to people, never enforced on an agent.":
      ". Ele materializa os arquivos literalmente; a declaração é validada ao guardar uma versão e lida do SKILL.md sempre que a habilidade é servida, mostrada às pessoas e nunca imposta a um agente.",
    "Writing and saving skills":
      "Escrever e salvar habilidades",
    "On the Skills page, ":
      "Na página Habilidades, ",
    "New skill":
      "Nova habilidade",
    " opens the editor: write SKILL.md, add text files beside it if the method needs them, and create the skill. ":
      " abre o editor: escreva o SKILL.md, adicione arquivos de texto ao lado dele se o método precisar e crie a habilidade. ",
    "New version":
      "Nova versão",
    " starts from the latest version's files, and ":
      " parte dos arquivos da última versão, e ",
    "Save draft":
      "Salvar rascunho",
    " keeps your edits as a new draft. Either way the result is a draft: publish it from the skill's history when it is ready. Both need someone who can manage skills.":
      " guarda as suas edições como um novo rascunho. Em ambos os casos o resultado é um rascunho: publique-o pelo histórico da habilidade quando estiver pronto. As duas ações exigem poder gerenciar habilidades.",
    "Over MCP, ":
      "Por MCP, ",
    " creates a skill or saves a new version in one call. For a new skill, send the whole bundle. For an existing one, send the ":
      " cria uma habilidade ou salva uma nova versão em uma única chamada. Para uma habilidade nova, envie o pacote inteiro. Para uma existente, envie o ",
    " you read, the files to add or replace, and ":
      " que você leu, os arquivos a adicionar ou substituir, e ",
    " for the files to drop. What happens next depends on the key. A person who can manage skills publishes at once, and a person who cannot is refused; a runner's key never publishes, and its save becomes a proposal.":
      " para os arquivos a remover. O que acontece em seguida depende da chave. Uma pessoa que pode gerenciar habilidades publica na hora, e uma que não pode é recusada; a chave de um runner nunca publica, e o salvamento vira uma proposta.",
    " republishes an earlier version,":
      " republica uma versão anterior,",
    " returns history and diffs, and":
      " retorna o histórico e os diffs, e",
    " brings in a skill from GitHub. The prompts":
      " traz uma habilidade do GitHub. Os prompts",
    " take an agent from a conversation to a saved skill. Reading and":
      " levam um agente de uma conversa até uma habilidade salva. A leitura e",
    " are in the default hand. The other skill tools sit in the ":
      " estão na mão padrão. As outras ferramentas de habilidades ficam no toolset ",
    " toolset, so enable it first; among them are ":
      ", então habilite-o primeiro; entre elas estão ",
    " and the binding tools.":
      " e as ferramentas de vinculação.",
    "Import from GitHub":
      "Importar do GitHub",
    "Import":
      "Importar",
    ", on the Skills page, copies a skill from a public GitHub repository into an unpublished draft. Paste":
      ", na página Habilidades, copia uma habilidade de um repositório público do GitHub para um rascunho não publicado. Cole",
    " or a github.com link to a repository, a folder or a ":
      " ou um link do github.com para um repositório, uma pasta ou um ",
    ", or pick one of the suggested sources. The dialog reads the repository at one commit and lists the skills it finds; choose one and import it as a draft. Nothing is cloned and nothing is run. Members can import under either setting, because a draft reaches no agent until someone who can manage skills publishes it.":
      ", ou escolha uma das fontes sugeridas. O diálogo lê o repositório em um único commit e lista as habilidades que encontra; escolha uma e importe-a como rascunho. Nada é clonado e nada é executado. Os membros podem importar em qualquer uma das duas configurações, porque um rascunho não chega a nenhum agente até que alguém que pode gerenciar habilidades o publique.",
    "The draft has already landed when the review opens. The review shows the files that were kept and those left out, with the reason; the license, when the source states one; the links and shell commands found in the skill's text, which nothing has opened or run; and any frontmatter fields outside the Agent Skills format, which are kept as they are. From there, ":
      "Quando a revisão abre, o rascunho já foi criado. A revisão mostra os arquivos mantidos e os deixados de fora, com o motivo; a licença, quando a fonte declara uma; os links e comandos de shell encontrados no texto da habilidade, que nada abriu nem executou; e os campos do frontmatter fora do formato Agent Skills, que são mantidos como estão. A partir daí: ",
    "Publish":
      "Publicar",
    " (offered only to people who can manage skills), ":
      " (oferecido só a quem pode gerenciar habilidades), ",
    "Keep as draft":
      "Manter como rascunho",
    " and publish it later from the skill's history, or":
      " para publicá-lo depois pelo histórico da habilidade, ou",
    "Discard draft":
      "Descartar rascunho",
    "Discarding removes the unpublished draft, and its version number is never issued again. When the draft was the skill's first import, the skill goes with it and its name is free to import again; a later draft leaves the earlier versions as they are. You can discard a draft you imported yourself even if you cannot manage skills. The last version of an archived skill cannot be discarded.":
      "Descartar remove o rascunho não publicado, e o número da versão dele nunca volta a ser emitido. Quando o rascunho era a primeira importação da habilidade, a habilidade vai junto e o nome dela fica livre para ser importado de novo; um rascunho posterior deixa as versões anteriores como estão. Você pode descartar um rascunho que você mesmo importou, mesmo sem poder gerenciar habilidades. A última versão de uma habilidade arquivada não pode ser descartada.",
    "A skill over the bundle limits below is not refused outright: the dialog lets you leave files out and import the rest. Files over the per-file limit are left out and listed, and the draft says it is missing files the original has. A ":
      "Uma habilidade que passa dos limites de pacote descritos abaixo não é recusada de cara: o diálogo permite deixar arquivos de fora e importar o restante. Os arquivos acima do limite por arquivo ficam de fora e são listados, e o rascunho avisa que faltam arquivos que o original tem. Um ",
    " over that limit is refused, and so are file names a Windows runner cannot write until you leave them out. Private repositories, symbolic links, submodules and Git LFS files are refused. Listing a repository, importing a skill and checking for updates each count toward a limit of 10 requests a minute and 60 an hour per person, and a large repository can take up to a minute to read.":
      " acima desse limite é recusado, assim como nomes de arquivo que um runner Windows não consegue gravar, até que você os deixe de fora. Repositórios privados, links simbólicos, submódulos e arquivos do Git LFS são recusados. Listar um repositório, importar uma habilidade e verificar atualizações contam, cada um, para um limite de 10 solicitações por minuto e 60 por hora por pessoa, e um repositório grande pode levar até um minuto para ser lido.",
    "The suggested sources are a list the server provides. A self-hosted instance can replace it with its own file through":
      "As fontes sugeridas são uma lista fornecida pelo servidor. Uma instância auto-hospedada pode substituí-la por um arquivo próprio com",
    ", or turn import off with":
      ", ou desativar a importação com",
    "; see":
      "; consulte",
    "Environment Variables":
      "Variáveis de ambiente",
    "Updates from the source":
      "Atualizações da fonte",
    "An import is a copy: nothing changes when the source repository does, and nothing checks it on its own. On an imported skill,":
      "Uma importação é uma cópia: nada muda quando o repositório de origem muda, e nada o verifica por conta própria. Em uma habilidade importada,",
    "Check for updates":
      "Verificar atualizações",
    " asks GitHub once, when pressed, and the answer stays on the skill for everyone who opens it, with who checked and when. The answer is one of three: up to date with the branch or tag the skill came from; the source has changed since the import; or the source is gone, because the repository is missing or private, the branch or tag no longer exists, or the skill is no longer at its path. A skill whose source is gone keeps working; it just receives no updates.":
      " consulta o GitHub uma vez, quando você clica, e a resposta fica na habilidade para todos que a abrirem, com quem verificou e quando. A resposta é uma de três: atualizada com a branch ou tag de onde a habilidade veio; a fonte mudou desde a importação; ou a fonte sumiu, porque o repositório não existe ou é privado, a branch ou tag não existe mais, ou a habilidade não está mais no caminho dela. Uma habilidade cuja fonte sumiu continua funcionando; só não recebe atualizações.",
    "When the source has changed, ":
      "Quando a fonte mudou, ",
    "Get update as draft":
      "Trazer a atualização como rascunho",
    "imports it again as a new draft version and opens the same review, with the changes since the earlier version. The published version stays published until you publish the new one, and boards pinned to a version do not move. A skill imported from a fixed commit has nothing to check: import it again from a branch or tag to follow the source. Anyone who may import may check; everyone else reads the last answer.":
      "a importa de novo como uma nova versão em rascunho e abre a mesma revisão, com as alterações desde a versão anterior. A versão publicada continua publicada até você publicar a nova, e os quadros fixados em uma versão não mudam. Uma habilidade importada de um commit fixo não tem o que verificar: importe-a de novo a partir de uma branch ou tag para acompanhar a fonte. Quem pode importar pode verificar; os demais leem a última resposta.",
    "The self-improvement loop":
      "O ciclo de automelhoria",
    "Skills are the platform's mechanism for compounding what agents learn. The loop runs like this: a runner-bound agent works a card and, along the way, works out something durable, such as a debugging method that actually found the bug, a migration recipe that survived review or a convention the codebase enforces the hard way. Instead of letting that die with the session, the agent distills the method into a bundle and calls ":
      "As habilidades são o mecanismo da plataforma para capitalizar o que os agentes aprendem. O ciclo funciona assim: um agente vinculado a um runner trabalha em um cartão e, pelo caminho, descobre algo durável, como um método de depuração que de fato encontrou o bug, uma receita de migração que sobreviveu à revisão ou uma convenção que o código impõe do jeito difícil. Em vez de deixar isso morrer com a sessão, o agente destila o método em um pacote e chama ",
    ". A runner never publishes, so the save becomes a proposal.":
      ". Um runner nunca publica, então o salvamento vira uma proposta.",
    ", the older call that only proposes, still works for runner keys. The platform refuses it from any other key with a 403. From backplane-mcp 0.10.1, a person's session that calls":
      ", a chamada mais antiga que apenas propõe, continua funcionando com chaves de runner. Com qualquer outra chave, a plataforma a recusa com um 403. A partir do backplane-mcp 0.10.1, a sessão de uma pessoa que chama",
    " is handed over to ":
      " é encaminhada para ",
    ", which publishes at once for someone who can manage skills.":
      ", que publica na hora para quem pode gerenciar habilidades.",
    "The proposal opens a scored request in the":
      "A proposta abre uma solicitação pontuada na",
    "approvals queue":
      "fila de aprovações",
    " under the":
      " sob a categoria",
    " category, base risk 60. That is far above the auto-approve threshold by design, because skill content steers every future agent session that receives it. It can never auto-approve. Someone who can manage skills reads the proposed files and decides, on the skill or in Approvals, and approving is the act that publishes the version. Approvals offers Decide on these requests only to people who can manage skills under the workspace's setting; everyone else sees that the request needs someone who can. Once published, boards that follow the latest version receive it on their next run, and pinned boards do not change. Rejecting keeps the currently published version, or nothing, in place.":
      ", com risco base 60. Isso fica muito acima do limiar de aprovação automática de propósito, porque o conteúdo de uma habilidade orienta toda sessão de agente futura que a receber. Ela nunca pode ser aprovada automaticamente. Alguém que pode gerenciar habilidades lê os arquivos propostos e decide, na própria habilidade ou em Aprovações, e aprovar é o ato que publica a versão. Aprovações oferece Decidir nessas solicitações apenas a quem pode gerenciar habilidades segundo a configuração do espaço de trabalho; os demais veem que a solicitação precisa de alguém que possa fazer isso. Depois de publicada, os quadros que seguem a última versão a recebem na próxima execução, e os quadros fixados não mudam. Rejeitar mantém no lugar a versão publicada atual, ou nenhuma.",
    "Runners propose; people who can manage skills decide what is published.":
      "Os runners propõem; as pessoas que podem gerenciar habilidades decidem o que é publicado.",
    "That split is the whole design: a runner can suggest as often as it learns, but the knowledge that steers future sessions only changes with a person's name on the decision.":
      "Essa separação é todo o design: um runner pode sugerir sempre que aprender algo, mas o conhecimento que orienta as sessões futuras só muda com o nome de uma pessoa na decisão.",
    "Boards can opt out: ":
      "Os quadros podem ficar de fora: ",
    ", shown as Skill proposals in the board's loop settings, is on by default. Switch it off and the backend refuses runner proposals for that board and removes ":
      ", que aparece como Propostas de habilidades nas configurações de loop do quadro, vem ativado por padrão. Desative-o e o backend recusa as propostas de runners para esse quadro e remove ",
    "from the loop's tool allowlist. Use it for boards whose loops should consume skills but never suggest new ones.":
      "da allowlist de ferramentas do loop. Use isso nos quadros cujos loops devem consumir habilidades, mas nunca sugerir novas.",
    "Tell the prompt what qualifies as a skill":
      "Diga ao prompt o que qualifica como habilidade",
    "The proposals worth approving are methodologies: reusable procedure that would help a different agent on a different card next month. If your loop prompt asks for skill proposals, say what does not qualify: status updates, card-specific context, and anything the board definition already covers belong on the board, not in the library.":
      "As propostas que valem a aprovação são metodologias: procedimento reutilizável que ajudaria outro agente em outro cartão no mês que vem. Se o seu prompt de loop pede propostas de habilidades, diga o que não qualifica: atualizações de status, contexto específico de um cartão e tudo o que a definição do quadro já cobre pertencem ao quadro, não à biblioteca.",
    "Files and limits":
      "Arquivos e limites",
    "A bundle holds at most 128 files, 512 KiB per file and 8 MiB in total. A ":
      "Um pacote contém no máximo 128 arquivos, 512 KiB por arquivo e 8 MiB no total. Uma pasta ",
    " folder written for another agent is accepted as it is: the manifest needs readable frontmatter with a":
      " escrita para outro agente é aceita como está: o manifesto precisa de um frontmatter legível com",
    " and a ":
      " e ",
    ", and anything else unusual is reported as a warning, not refused. Binary files are stored and delivered byte for byte. The executable bit is kept: the runner writes an executable file as ":
      ", e qualquer outra coisa incomum é informada como aviso, sem recusa. Os arquivos binários são armazenados e entregues byte a byte. O bit de execução é mantido: o runner grava um arquivo executável com modo ",
    " and every other file as ":
      " e qualquer outro arquivo com modo ",
    ". A script stored without the bit still needs an interpreter: ":
      ". Um script armazenado sem o bit ainda precisa de um interpretador: ",
    "What the editor and older clients cannot do":
      "O que o editor e os clientes antigos não conseguem fazer",
    "The browser editor writes text files and keeps or removes the binary files a version already has. Binary files can only arrive through an import or an agent's save_skill. Runners and MCP clients released before binary files are refused on any skill that contains one, and must be updated before they can receive it.":
      "O editor do navegador grava arquivos de texto e mantém ou remove os arquivos binários que uma versão já tem. Arquivos binários só podem chegar por uma importação ou pelo save_skill de um agente. Runners e clientes MCP lançados antes dos arquivos binários são recusados em qualquer habilidade que contenha um, e precisam ser atualizados antes de poder recebê-la.",
  },
  notes: {
    "Request a decision from a note": "Pedir uma decisão a partir de uma nota",
    "From a card, board note or workspace note, you can reopen a request you sent or received. If several are visible to you, choose the question you want from the list.":
      "Em um cartão, uma nota de quadro ou uma nota de espaço de trabalho, você pode reabrir uma solicitação que enviou ou recebeu. Se tiver acesso a várias, escolha a pergunta na lista.",
    "Open the Resolution center from the top bar on the Workspaces page to see All workspaces. Opening it from a workspace or its pending question count sets the filter to that workspace. You can change the filter in the center. Counts include only requests you can answer now. Sent requests and closed decisions have their own views. When reading a request on a small screen, use Choose a question to switch between requests.":
      "Abra a Central de resolução na barra superior da página Espaços para ver Todos os espaços. Se você entrar por um espaço ou pelo número de perguntas pendentes dele, o filtro será aplicado a esse espaço. Você pode alterá-lo na Central. A contagem inclui apenas solicitações que você pode responder agora. As enviadas e as encerradas têm suas próprias visualizações. Ao ler uma solicitação em uma tela pequena, use Trocar de pergunta para passar a outra.",
    "Ask through your agent":
      "Pedir pelo seu agente",
    "Your agent can send the same request for you in one call, without a confirmation in Backplane. It needs your personal API key, through the local MCP server, or a remote connection that holds":
      "Seu agente pode enviar a mesma solicitação por você em uma única chamada, sem confirmação no Backplane. Ele precisa da sua chave de API pessoal, pelo servidor MCP local, ou de uma conexão remota que tenha",
    ". Backplane sends the request as you and records that your agent sent it and through which key or connection. The person asked sees that too: the request shows that your agent asked and the name of the API key or connection it used.":
      ". O Backplane envia a solicitação em seu nome e registra que seu agente a enviou e por qual chave ou conexão. A pessoa consultada também vê isso: a solicitação mostra que seu agente perguntou e o nome da chave de API ou da conexão que ele usou.",
    "Ask your agent":
      "Peça ao seu agente",
    "Your agent may also ask you. Only the person asked can answer, signed in to Backplane: no API key or connection answers, declines or closes a request. Sending a request approves nothing and starts no work. In a workspace where your role only lets you read, your agent can read your requests but cannot send one.":
      "Seu agente também pode perguntar a você. Só a pessoa consultada pode responder, com a sessão iniciada no Backplane: nenhuma chave de API ou conexão responde, recusa ou encerra uma solicitação. Enviar uma solicitação não aprova nada nem inicia nenhum trabalho. Em um espaço de trabalho onde sua função só permite ler, seu agente pode ler suas solicitações, mas não pode enviar nenhuma.",
    "Over a remote connection every request carries a":
      "Por uma conexão remota, toda solicitação leva um",
    ", so a retry returns the same request and the person is notified once. With a personal API key, the same open question to the same person about the same source is never sent twice, and sending ":
      ", então uma nova tentativa devolve a mesma solicitação e a pessoa é notificada uma única vez. Com uma chave de API pessoal, a mesma pergunta aberta à mesma pessoa sobre a mesma origem nunca é enviada duas vezes, e enviar ",
    " keeps a retry from asking again after the request was answered.":
      " impede que uma nova tentativa pergunte de novo depois que a solicitação foi respondida.",
    "A remote connection gets this permission only when you allow it: on the consent page, or later under Connected agents in the account menu, with Edit access. It asks only about cards, and notes on a card, of the boards it reaches; ask about other notes from the app or with your API key. A connection with ":
      "Uma conexão remota recebe esta permissão só quando você permite: na página de consentimento ou, depois, em Agentes conectados no menu da conta, com Editar acesso. Ela só pergunta sobre cartões, e notas vinculadas a um cartão, dos quadros que alcança; para outras notas, pergunte pelo aplicativo ou com sua chave de API. Uma conexão que tem só ",
    " alone keeps reading your Resolution center without decision requests. See":
      " continua lendo sua Central de resolução sem solicitações de decisão. Consulte",
    "What a connection can do":
      "O que uma conexão pode fazer",
    "Save the note, select the question in the editor and choose Request a decision. Choose one workspace member, review the question and confirm. The recipient can answer or decline from their Resolution center. You can find the request in your sent list, and both participants can find its outcome in History while they have access to the source.": "Salve a nota, selecione a pergunta no editor e escolha Solicitar uma decisão. Escolha uma pessoa do espaço de trabalho, revise a pergunta e confirme o envio. Quem recebe pode responder ou recusar na Central de resolução. Você encontra o pedido entre os enviados. Os dois participantes podem consultar o resultado no histórico enquanto tiverem acesso à origem.",
    "Checking a published handoff":
      "Verificar uma nota de passagem publicada",
    "If you published a board note from a captured session, open Publication revision in its editor to compare the saved note with the revision recorded at publication. This check is private to the publisher and leaves unsaved edits untouched. Details shows the recorded time, version and digests.":
      "Se você publicou uma nota de quadro a partir de uma sessão capturada, abra Revisão da publicação no editor para comparar a nota salva com a revisão registrada na publicação. Essa verificação é privada para quem publicou a nota e mantém as alterações não salvas. Detalhes mostra a data do registro, a versão e os resumos criptográficos.",
    "The comparison covers title, content, kind and pin state; card links and timestamps are excluded. Restoring those fields can match again after edits. A match does not establish source fidelity, truth or human approval. Ordinary notes have no publication record, older publications may have no recorded revision, and saved content over 16 MiB cannot be compared. Check again refreshes the result.":
      "A comparação inclui título, conteúdo, tipo e estado de fixação; exclui links de cartões e datas e horas. Restaurar esses campos pode produzir uma correspondência após edições. Uma correspondência não comprova fidelidade à fonte, veracidade nem aprovação humana. Notas comuns não têm registro de publicação, publicações antigas podem não ter uma revisão registrada e conteúdo salvo acima de 16 MiB não pode ser comparado. Verificar novamente atualiza o resultado.",
    "A ":
      "Uma ",
    "note":
      "nota",
    " is a titled rich-text document that lives in a workspace or on a board, optionally linked to one card. People write notes in the shared editor; agents write them over MCP. Both edit the same stored document, so this chapter covers what that document can hold and how to change it without losing anything.":
      " é um documento de texto rico com título que vive em um espaço de trabalho ou em um quadro, opcionalmente vinculado a um cartão. Pessoas escrevem notas no editor compartilhado; agentes as escrevem via MCP. Ambos editam o mesmo documento armazenado, então este capítulo explica o que esse documento pode conter e como alterá-lo sem perder nada.",
    "What the editor supports":
      "O que o editor suporta",
    "The editor and the API share one closed vocabulary: headings (levels 1–3), paragraphs, bold, italic, strikethrough, inline code, links, bullet and numbered lists, checklists, block quotes, horizontal rules, tables, code blocks with a language, Mermaid diagrams, mentions, images and file attachments. A Mermaid diagram is an ordinary code block whose language is ":
      "O editor e a API compartilham um vocabulário fechado: títulos (níveis 1–3), parágrafos, negrito, itálico, tachado, código em linha, links, listas com marcadores e numeradas, listas de tarefas, citações em bloco, linhas horizontais, tabelas, blocos de código com linguagem, diagramas Mermaid, menções, imagens e anexos. Um diagrama Mermaid é um bloco de código comum cuja linguagem é ",
    "; the editor draws it in place.":
      "; o editor o desenha no próprio lugar.",
    "Markdown vs ProseMirror":
      "Markdown versus ProseMirror",
    "Every note is stored as ProseMirror JSON, the editor's native format. Writes accept more than that: ":
      "Toda nota é armazenada como JSON do ProseMirror, o formato nativo do editor. As escritas aceitam mais do que isso: ",
    " may be Markdown, HTML, plain text or ProseMirror JSON, and the server converts it to the stored form on every save. Markdown is the right default for agents — it is compact and readable.":
      " pode ser Markdown, HTML, texto simples ou JSON do ProseMirror, e o servidor o converte para a forma armazenada a cada salvamento. Markdown é o padrão certo para agentes: é compacto e legível.",
    "Reads go the other way. ":
      "As leituras seguem o caminho inverso. ",
    " returns the raw JSON by default; pass ":
      " retorna o JSON bruto por padrão; passe ",
    " to get the same document serialized to Markdown, which costs far fewer tokens. The conversion is a read-time projection — nothing stored changes.":
      " para obter o mesmo documento serializado em Markdown, o que custa bem menos tokens. A conversão é uma projeção em tempo de leitura: nada do que está armazenado muda.",
    "Editing a note over MCP":
      "Editar uma nota via MCP",
    " takes a ":
      " recebe um ",
    " and an optional":
      " e, opcionalmente,",
    ", plus ":
      ", além de ",
    " for a board note and":
      " para uma nota de quadro e",
    " to link a card. ":
      " para vincular um cartão. ",
    " changes only the fields you pass, and its ":
      " altera apenas os campos que você passar, e seu ",
    " decides what":
      " decide o que",
    " does:":
      " faz:",
    " (the default) — the new content becomes the whole body.":
      " (o padrão): o novo conteúdo passa a ser o corpo inteiro.",
    " — the new blocks go after the existing ones. It is not idempotent: a retried call appends a second copy.":
      ": os novos blocos vão depois dos existentes. Não é idempotente: uma chamada repetida acrescenta uma segunda cópia.",
    " — rewrites one section, named by":
      ": reescreve uma seção, identificada por",
    ". The heading itself is kept; the section runs until the next heading at the same or a higher level, so subsections stay inside it. Matching ignores case and surrounding spaces, and a heading that appears twice is refused rather than guessed. Replaying the same call converges, so it is safe to retry.":
      ". O título em si é mantido; a seção vai até o próximo título do mesmo nível ou de um nível superior, então as subseções ficam dentro dela. A correspondência ignora maiúsculas e espaços ao redor, e um título que aparece duas vezes é recusado em vez de adivinhado. Repetir a mesma chamada converge, então é seguro tentar de novo.",
    "Rewrite one section of a tracker note":
      "Reescrever uma seção de uma nota de acompanhamento",
    "Large notes: append in chunks":
      "Notas grandes: acrescente em partes",
    "The server sets no size limit on a note; the practical ceiling is how much one tool call can carry. To write a long document, create the note with its first part, then add the rest with":
      "O servidor não define limite de tamanho para uma nota; o teto prático é quanto uma chamada de ferramenta consegue carregar. Para escrever um documento longo, crie a nota com a primeira parte e acrescente o restante com",
    " and ":
      " e ",
    ", one section per call. Content is always sent inline — there is no upload-a-file-as-a-note shortcut.":
      ", uma seção por chamada. O conteúdo é sempre enviado em linha: não existe atalho para enviar um arquivo como nota.",
    "Append is not idempotent":
      "Acrescentar não é idempotente",
    "If an append call fails ambiguously, read the note before retrying. Retrying blindly can leave the same chunk in the note twice.":
      "Se uma chamada de acréscimo falhar de forma ambígua, leia a nota antes de tentar de novo. Repetir às cegas pode deixar o mesmo trecho duas vezes na nota.",
    "Images and attachments":
      "Imagens e anexos",
    "A note never stores a short-lived signed link: it would break for every reader within the hour. It stores a stable, authenticated app path instead — ":
      "Uma nota nunca armazena um link assinado de curta duração: ele quebraria para todos os leitores em menos de uma hora. Em vez disso, armazena um caminho estável e autenticado do app: ",
    " for images pasted in the editor, ":
      " para imagens coladas no editor, ",
    "for uploaded files. Each read checks the reader's access before serving the file. A signed storage URL for one of this workspace's files that reaches a save is rewritten to its stable path before it is stored.":
      "para arquivos enviados. Cada leitura verifica o acesso de quem lê antes de servir o arquivo. Uma URL assinada de armazenamento de um arquivo deste espaço de trabalho que chega a um salvamento é reescrita para o seu caminho estável antes de ser armazenada.",
    "To add a file from MCP, call ":
      "Para adicionar um arquivo via MCP, chame ",
    ". It uploads the bytes and registers the file in one call. Its result carries":
      ". Ele envia os bytes e registra o arquivo em uma única chamada. O resultado traz",
    ", the stable link to embed, and":
      ", o link estável a incorporar, e",
    ", the Markdown line to paste into a note. For a file that already exists, ":
      ", a linha de Markdown para colar em uma nota. Para um arquivo que já existe, ",
    "Upload a screenshot and embed it":
      "Enviar uma captura de tela e incorporá-la",
    " reads a local file and works only when the server runs over stdio. Over HTTP, send the bytes as":
      " lê um arquivo local e só funciona quando o servidor roda sobre stdio. Via HTTP, envie os bytes como",
    ". The tool reference lists the size caps and the paths it refuses.":
      ". A referência da ferramenta lista os limites de tamanho e os caminhos que recusa.",
    " returns the same ":
      " retorna o mesmo ",
    "Embed the link in Markdown with one of these two forms:":
      "Incorpore o link em Markdown com uma destas duas formas:",
    "Image and attachment Markdown":
      "Markdown de imagem e de anexo",
    "An image is standard Markdown; the quoted title is optional. An attachment is a link whose title starts with ":
      "Uma imagem é Markdown padrão; o título entre aspas é opcional. Um anexo é um link cujo título começa com ",
    ", optionally followed by ":
      ", seguido opcionalmente de ",
    " (bytes) and":
      " (bytes) e",
    " (a MIME type), and it must stand alone as its own paragraph. The same link inside a sentence, or with any other title, stays an ordinary link. HTML input follows the same rules:":
      " (um tipo MIME), e precisa ficar sozinho em seu próprio parágrafo. O mesmo link dentro de uma frase, ou com qualquer outro título, continua sendo um link comum. A entrada HTML segue as mesmas regras:",
    " becomes an image, and a paragraph holding only an ":
      " vira uma imagem, e um parágrafo que contém apenas um ",
    " with an attachment title becomes an attachment.":
      " com título de anexo vira um anexo.",
    "Round-trip guarantees":
      "Garantias de ida e volta",
    "Reading a note as Markdown, editing the text and writing it back keeps the document intact: headings, marks, links, lists, checklists with their ticks, quotes, rules, tables, code blocks and Mermaid diagrams, images with their alt text and title, and attachments with their name, size and type all come back as the same nodes, at the same stable paths.":
      "Ler uma nota como Markdown, editar o texto e gravá-la de volta mantém o documento intacto: títulos, formatações, links, listas, listas de tarefas com suas marcações, citações, linhas, tabelas, blocos de código e diagramas Mermaid, imagens com texto alternativo e título, e anexos com nome, tamanho e tipo voltam como os mesmos nós, nos mesmos caminhos estáveis.",
    "What Markdown cannot carry":
      "O que o Markdown não consegue carregar",
    "A mention becomes plain @Name text, a table cell is flattened to one line, and table column alignment is dropped. Headings deeper than level 3 are stored as level 3. An attachment whose upload never finished has no link and comes back as its bare file name. When a note holds mentions you need to keep, edit it with ":
      "Uma menção vira texto simples @Nome, uma célula de tabela é achatada em uma linha e o alinhamento das colunas se perde. Títulos com nível maior que 3 são armazenados como nível 3. Um anexo cujo envio nunca terminou não tem link e volta apenas como o nome do arquivo. Quando uma nota tiver menções que você precisa manter, edite-a com ",
    " around them or write ProseMirror JSON.":
      " ao redor delas ou escreva JSON do ProseMirror.",
    "Edit the smallest piece you can":
      "Edite o menor trecho possível",
    "Prefer ":
      "Prefira ",
    " over replacing a whole note. It touches only the section you name, so anything outside it — including what Markdown cannot carry — is left exactly as it was.":
      " em vez de substituir a nota inteira. Ele só altera a seção que você indicar, então tudo o que fica fora dela — inclusive o que o Markdown não consegue carregar — permanece exatamente como estava.",
    "Checklists":
      "Listas de tarefas",
    "A checklist is a list whose items each carry a box. In the editor, press the Checklist button in the toolbar, or start a line with":
      "Uma lista de tarefas é uma lista em que cada item tem uma caixa de seleção. No editor, clique no botão Lista de tarefas da barra de ferramentas ou comece uma linha com",
    " and a space. Tab nests an item under the one above it and Shift+Tab lifts it back out. Click a box to tick it, or press Ctrl+Enter (⌘+Enter on a Mac) to tick the item under the cursor.":
      " e um espaço. Tab aninha um item sob o anterior e Shift+Tab o tira de volta. Clique em uma caixa para marcá-la ou pressione Ctrl+Enter (⌘+Enter no Mac) para marcar o item onde está o cursor.",
    "Over MCP, write a checklist as Markdown task items in":
      "Pelo MCP, escreva uma lista de tarefas como itens de tarefa em Markdown em",
    " or ":
      " ou ",
    ". Reading the note with ":
      ". Ler a nota com ",
    " returns the same form, so an agent ticks an item by changing ":
      " devolve a mesma forma, então um agente marca um item trocando ",
    " to":
      " por",
    " and writing the note back.":
      " e gravando a nota de volta.",
    "A checklist in Markdown":
      "Uma lista de tarefas em Markdown",
    "Every item of the list must start with ":
      "Todo item da lista precisa começar com ",
    " or":
      " ou",
    "; a list that mixes task items with plain items stays an ordinary bullet list. Indent a nested item by two spaces. To start a plain list item with a literal bracket, escape it as":
      "; uma lista que mistura itens de tarefa com itens comuns continua sendo uma lista com marcadores comum. Recue um item aninhado com dois espaços. Para começar um item de lista comum com um colchete literal, escape-o como",
    ". HTML input works too: TipTap's":
      ". Entrada HTML também funciona: a lista do TipTap",
    ", or any list whose every item starts with an":
      ", ou qualquer lista em que todo item começa com um",
    "Boxes are ticked while editing":
      "As caixas são marcadas durante a edição",
    "Wherever a note or a card description is shown read-only, its boxes show the saved state but cannot be changed. Open the editor to tick an item, so the change is saved, and attributed, like any other edit.":
      "Onde uma nota ou a descrição de um cartão aparece somente para leitura, as caixas mostram o estado salvo, mas não podem ser alteradas. Abra o editor para marcar um item: assim a mudança é salva, e atribuída, como qualquer outra edição.",
  },
};
