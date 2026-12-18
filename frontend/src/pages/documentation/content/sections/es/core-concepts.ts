// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export const ES_CORE_CONCEPTS = {
  "workspaces-boards-columns-cards": {
    "Backplane nests four containers: a ":
      "Backplane organiza cuatro contenedores en niveles: un ",
    workspace: "espacio de trabajo",
    " holds": " contiene ",
    boards: "tableros",
    ", each board holds ": ", cada tablero contiene ",
    columns: "columnas",
    ", and each column holds ": " y cada columna contiene ",
    cards: "tarjetas",
    ". Workspace paths start with ":
      ". Las rutas de un espacio empiezan con ",
    ". Your membership determines what you can access there. You can open the directory and the Resolution center before choosing a workspace.":
      ". Tu pertenencia al espacio determina a qué puedes acceder. Puedes abrir el directorio y el Centro de resolución antes de elegir un espacio.",
    Workspace: "Espacio de trabajo",
    "The workspace is the top-level tenancy unit. It owns boards, members, channels, teams, pipeline config, budgets, API keys, approvals, and activity history. Membership carries one of four roles —":
      "El espacio de trabajo es la unidad principal de tenancy. Contiene tableros, miembros, canales, equipos, configuración de pipeline, presupuestos, claves de API, aprobaciones e historial de actividad. Cada membresía tiene uno de cuatro niveles de acceso: ",
    " — and access to every feature endpoint resolves through a single dependency that checks the slug against the caller's membership.":
      ". El acceso a todos los endpoints funcionales se resuelve mediante una única dependencia que comprueba el slug frente a la membresía de quien hace la llamada.",
    "With ": "Con ",
    ", verified IAP, trusted-proxy, and OIDC callback identities can be provisioned automatically. Local authentication instead uses first-run or administrator-created accounts and does not provide public self-registration. Workspaces themselves are created on demand from the landing page by an authenticated user.":
      ", las identidades verificadas mediante IAP, proxy de confianza y callback de OIDC pueden aprovisionarse automáticamente. La autenticación local utiliza cuentas de primera ejecución o creadas por administradores y no ofrece autorregistro público. Los espacios de trabajo se crean bajo demanda desde la página de inicio por un usuario autenticado.",
    Board: "Tablero",
    "A board is a kanban project. It owns an ordered list of columns and, transitively, every card in those columns. Eight tabs hang off a board: kanban, definitions, resources, notes, history, timeline, git, and alerts. The kanban tab is where drag-and-drop happens; definitions, files, and notes preserve project context; History is the durable event feed; Timeline replays board state; Git binds repositories; and Alerts holds board-scoped rules.":
      "Un tablero es un proyecto kanban. Contiene una lista ordenada de columnas y, por extensión, todas las tarjetas de esas columnas. Del tablero dependen ocho pestañas: kanban, definiciones, recursos, notas, historial, línea de tiempo, git y alertas. La acción de arrastrar y soltar ocurre en kanban; definiciones, archivos y notas conservan el contexto del proyecto; Historial es el flujo duradero de eventos; Línea de tiempo reproduce el estado del tablero; Git vincula repositorios; y Alertas contiene reglas del tablero.",
    "Cards carry a denormalized ": "Las tarjetas contienen un ",
    " alongside their": " desnormalizado además de su ",
    ". It's redundant — you could walk from card to column to board — but it lets board-level queries skip the join.":
      ". Es información redundante, porque se podría recorrer la relación desde la tarjeta hasta la columna y el tablero, pero permite que las consultas a nivel de tablero eviten ese join.",
    "Resources have two navigation scopes. The sidebar's Resources page opens the workspace collection; the board's Resources tab passes that board ID to the same file browser. A frozen board makes its scoped resource view read-only without freezing workspace-wide resources.":
      "Los recursos tienen dos ámbitos de navegación. La página Recursos de la barra lateral abre la colección del espacio de trabajo; la pestaña Recursos de un tablero pasa el ID de ese tablero al mismo explorador de archivos. Un tablero congelado deja su vista de recursos en modo de solo lectura sin congelar los recursos de todo el espacio de trabajo.",
    Column: "Columna",
    "Columns have a human-facing ": "Las columnas tienen un ",
    name: "nombre",
    " and a semantic": " visible para las personas y un ",
    column_type: "column_type",
    ". The types are": ". Los tipos son ",
    ", and ": " y ",
    ". Pipeline stages reference the type, never the name — so a column named \"Review\" and a column named \"Peer Review\" behave identically if they share the":
      ". Las etapas del pipeline hacen referencia al tipo, nunca al nombre. Por eso, una columna llamada \"Review\" y otra llamada \"Peer Review\" se comportan igual si comparten el tipo ",
    " type. The type is what runners match against when discovering work; the name is what humans read on the board.":
      ". El tipo es lo que los runners comparan al buscar trabajo; el nombre es lo que las personas leen en el tablero.",
    "Renaming a column is cosmetic. Retyping it changes behavior.":
      "Cambiar el nombre de una columna es un ajuste cosmético. Cambiar su tipo modifica el comportamiento.",
    "Operators sometimes rename \"Backlog\" to \"Intake\" or \"Triage\" expecting the pipeline to notice. It won't. Runners find cards by column type. If you want the backlog-discovery stage to stop matching that column, change the type — not the name. Ask us how we know.":
      "A veces los operadores cambian el nombre de \"Backlog\" a \"Intake\" o \"Triage\" esperando que el pipeline detecte el cambio. No lo hará. Los runners encuentran tarjetas por el tipo de columna. Si quieres que la etapa de descubrimiento del backlog deje de coincidir con esa columna, cambia el tipo, no el nombre. Pregúntanos cómo lo sabemos.",
    Card: "Tarjeta",
    "Cards are the unit of work. Each has a title, a rich-text description, a ":
      "Las tarjetas son la unidad de trabajo. Cada una tiene un título, una descripción con formato, un ",
    "), a priority, string labels, a status, an optional due date, and a list of":
      "), una prioridad, etiquetas de texto, un estado, una fecha límite opcional y una lista de ",
    participants: "participantes",
    ". A participant is a user or runner attached to the card in one of four roles: ":
      ". Un participante es un usuario o runner vinculado a la tarjeta con uno de cuatro roles: ",
    " (the primary executor), ": " (el responsable principal), ",
    ", or": " u ",
    ". The one-hero-per-card rule lives in the claim service, not as a database constraint — the hero is how runners coordinate \"I've got this one.\"":
      ". La regla de un único hero por tarjeta vive en el servicio de toma, no como una restricción de la base de datos. El hero es la forma en que los runners coordinan el mensaje \"esta tarjeta es mía\".",
    "Fractional positions": "Posiciones fraccionarias",
    "Columns and cards use ": "Las columnas y las tarjetas usan posiciones ",
    " positions instead of integer ordering. A new item gets ":
      " en lugar de un orden basado en números enteros. Un elemento nuevo recibe ",
    "; a move computes the midpoint between its new neighbors. No O(N) reorder updates, no index rebuilds, no races when two users drag at the same time. The frontend computes positions; the backend just stores the number. See":
      "; un movimiento calcula el punto medio entre sus nuevos vecinos. No hay actualizaciones O(N) para reordenar, reconstrucciones de índices ni condiciones de carrera cuando dos personas arrastran elementos al mismo tiempo. El frontend calcula las posiciones; el backend solo almacena el número. Consulta ",
    "Fractional Indexing": "Indexación fraccionaria",
    "under Under the Hood for the full story.":
      " en Funcionamiento interno para ver la explicación completa.",
  },
  runners: {
    "A ": "Un ",
    Runner: "Runner",
    " is the credentialed Go process an operator starts on a laptop, VM, container, or Kubernetes pod. It authenticates with one runner API key, resolves its workspace identity, sends heartbeats, and asks the platform for authoritative configuration. Git, provider CLI, and MCP execution stay on the runner host; the Backplane backend coordinates state and records the audit trail.":
      " es el proceso Go con credenciales que un operador inicia en un computador portátil, una VM, un contenedor o un pod de Kubernetes. Se autentica con una clave de API de runner, resuelve su identidad y espacio de trabajo, envía heartbeats y solicita la configuración autoritativa de la plataforma. Git, el CLI del proveedor y la ejecución de MCP permanecen en el host del runner; el backend de Backplane coordina el estado y registra el rastro de auditoría.",
    "Executable modes": "Modos ejecutables",
    "A bare interactive launch opens the setup wizard. Automation should pass ":
      "Un inicio interactivo sin argumentos abre el asistente de configuración. La automatización debe pasar ",
    " and choose one of these explicit modes:":
      " y elegir uno de estos modos explícitos:",
    "Pipeline mode.": "Modo pipeline.",
    " The default when neither": " Es el modo predeterminado cuando no está presente",
    " nor ": " ni ",
    " is present. It polls for claimable cards and executes the platform-authored pipeline.":
      ". Consulta tarjetas disponibles para tomar y ejecuta el pipeline creado en la plataforma.",
    "Doctor.": "Diagnóstico.",
    " performs read-only diagnostics and never starts an agent session or spends model budget. Add ":
      " ejecuta diagnósticos de solo lectura y nunca inicia una sesión de agente ni consume presupuesto del modelo. Agrega ",
    " only when you explicitly want supported local repairs.":
      " solo cuando quieras aplicar explícitamente reparaciones locales compatibles.",
    "Discovery.": "Descubrimiento.",
    " runs one MCP capability discovery pass and exits.":
      " ejecuta una pasada de descubrimiento de capacidades MCP y termina.",
    "Loop mode.": "Modo Loop.",
    " works one board continuously. ": " trabaja continuamente sobre un tablero. ",
    " selects that board explicitly; otherwise the runner requires one unambiguous configured or platform-bound board.":
      " selecciona ese tablero explícitamente; de lo contrario, el runner requiere un único tablero no ambiguo configurado o vinculado por la plataforma.",
    " is a loop-only runtime override. When present, it takes precedence over ":
      " es un override de ejecución exclusivo de Loop. Cuando está presente, prevalece sobre ",
    " in YAML. The remaining operational flags include ":
      " en YAML. Los demás flags operativos incluyen ",
    ", and": " y",
    "What every working mode validates": "Qué valida cada modo operativo",
    "Load and validate the local YAML file and environment overrides.":
      "Cargar y validar el archivo YAML local y los overrides del entorno.",
    "Authenticate, resolve the workspace and runner identity, and start heartbeat reporting.":
      "Autenticar, resolver el espacio de trabajo y la identidad del runner, e iniciar el envío de heartbeats.",
    "Validate the selected provider CLI and the MCP configuration before accepting work.":
      "Validar el CLI del proveedor elegido y la configuración MCP antes de aceptar trabajo.",
    "Fetch platform-authored pipeline or board-loop configuration for the selected mode. Missing or ambiguous authority is a startup error, not a signal to invent a local fallback.":
      "Obtener la configuración del pipeline o del Loop del tablero creada en la plataforma para el modo seleccionado. La falta o ambigüedad de autoridad es un error de inicio, no una señal para inventar un fallback local.",
    "Validated host configuration": "Configuración validada del host",
    "The host file contains connectivity, provider, MCP, and filesystem concerns. Pipeline stages, prompts, and board-loop policy remain platform-owned. At minimum, set an API key, a workspace slug, the MCP config path, and a safe git base directory.":
      "El archivo del host contiene aspectos de conectividad, proveedor, MCP y sistema de archivos. Las etapas del pipeline, los prompts y la política de Loop del tablero siguen siendo propiedad de la plataforma. Como mínimo, define una clave de API, el slug del espacio de trabajo, la ruta de configuración de MCP y un directorio base seguro para git.",
    "runner.yaml — required foundations":
      "runner.yaml: fundamentos obligatorios",
    "git.base_dir must be outside every Git worktree":
      "git.base_dir debe estar fuera de cualquier worktree de Git",
    "The runner resolves relative paths and ":
      "El runner resuelve las rutas relativas y ",
    ", converts the result to an absolute path, and refuses a directory nested inside an existing worktree. Give each runner a dedicated parent directory for the repositories and worktrees it creates.":
      ", convierte el resultado en una ruta absoluta y rechaza cualquier directorio contenido en un worktree existente. Asigna a cada runner un directorio padre exclusivo para los repositorios y worktrees que crea.",
    " and ": " y ",
    " are built-in provider names. Additional providers can be declared under":
      " son nombres de proveedores integrados. Se pueden declarar proveedores adicionales en",
    ", and model tiers can route work without hard-coding a model into every stage. Use the bundled":
      ", y los tiers de modelos permiten enrutar trabajo sin fijar un modelo en cada etapa. Usa el archivo incluido ",
    " as the complete field reference rather than copying an abbreviated example forward.":
      " como referencia completa de campos, en lugar de seguir copiando un ejemplo abreviado.",
    "The API still calls runners agents": "La API todavía llama agents a los runners",
    "The product term is ": "El término del producto es ",
    ", while database models, API routes, and MCP tools retain the older ":
      ", mientras que los modelos de base de datos, las rutas de API y las herramientas MCP conservan el vocabulario anterior ",
    " vocabulary. For example, ": ". Por ejemplo, ",
    " resolves the runner identity. This is deliberate compatibility, not a second kind of executor.":
      " resuelve la identidad del runner. Es una compatibilidad deliberada, no un segundo tipo de ejecutor.",
  },
  "agent-teams": {
    "An ": "Un ",
    "agent team": "equipo de agentes",
    " is the membership graph that pairs runners with roles inside a workspace. A runner on its own is just a credential. A role on its own is just a string in a pipeline config. The team is the thing that says \"this runner plays these roles on this board.\" Without it, the runner has no mandate to pick up work.":
      " es el grafo de membresías que vincula runners con roles dentro de un espacio de trabajo. Un runner por sí solo es solo una credencial. Un rol por sí solo es solo una cadena en la configuración de un pipeline. El equipo es lo que establece que \"este runner ejecuta estos roles en este tablero\". Sin él, el runner no tiene autorización para tomar trabajo.",
    Shape: "Estructura",
    "A team lives in a workspace and is optionally scoped to a single board. It has a slug (unique within the workspace), an":
      "Un equipo pertenece a un espacio de trabajo y puede, de forma opcional, limitarse a un solo tablero. Tiene un slug, único dentro del espacio de trabajo, un campo ",
    " flag, and zero or more ": " y cero o más ",
    members: "miembros",
    ". Each member is a ": ". Cada miembro es un par ",
    " pair carrying a list of role strings — the pipeline personas this runner is authorized to execute for this team.":
      " que contiene una lista de cadenas de roles, es decir, los perfiles del pipeline que ese runner está autorizado a ejecutar para el equipo.",
    "Team slugs are unique per workspace and creation is idempotent: a repeat create returns the existing team instead of a 409. Adding a member is idempotent too — if the runner is already on the team, its role list is overwritten, not conflicted.":
      "Los slugs de equipo son únicos por espacio de trabajo y la creación es idempotente: repetirla devuelve el equipo existente en lugar de un 409. Agregar un miembro también es idempotente; si el runner ya pertenece al equipo, su lista de roles se reemplaza en lugar de producir un conflicto.",
    "Unique roles": "Roles exclusivos",
    "A role declared ": "Un rol declarado como ",
    " in ": " en ",
    "may only be staffed by one member on a team. The three legacy roles —":
      "solo puede ser ocupado por un miembro del equipo. Los tres roles heredados, ",
    " — are grandfathered into uniqueness by the backend canonicalization pass. Custom roles default to non-unique unless the operator sets the flag. This prevents two runners racing to claim the same card under the same role; it does not prevent two runners playing different roles on the same card.":
      ", conservan su exclusividad mediante el proceso de canonicalización del backend. Los roles personalizados no son exclusivos por defecto, salvo que el operador active el campo. Esto evita que dos runners compitan por tomar la misma tarjeta con el mismo rol; no impide que dos runners desempeñen roles distintos en la misma tarjeta.",
    "Creating a team over MCP": "Crear un equipo mediante MCP",
    "Most operators create teams through the Teams section of the Runners tab, but MCP is the cleaner path when scripting a bootstrap. The call is idempotent on ":
      "La mayoría de los operadores crea equipos desde la sección Equipos de la pestaña Runners, pero MCP es la vía más directa al automatizar una inicialización. La llamada es idempotente respecto de ",
    ", so a repeat returns the existing team.":
      ", por lo que repetirla devuelve el equipo existente.",
    "Create a team, then add a runner to it":
      "Crea un equipo y luego agrega un runner",
    "Runner vs team": "Runner y equipo",
    "A runner is a credential and a process identity; it exists workspace-independently at the platform level (with an":
      "Un runner es una credencial y una identidad de proceso; existe a nivel de plataforma con independencia de un espacio de trabajo, con una lista ",
    " list gating where it may work). A team is per-workspace and scopes which roles that runner is allowed to play there. The runner's effective roles on a given workspace come from the intersection of team membership and the pipeline's stage roles — so adding a role to ":
      " que limita dónde puede trabajar. Un equipo pertenece a cada espacio de trabajo y delimita qué roles puede desempeñar allí ese runner. Los roles efectivos del runner en un espacio de trabajo surgen de la intersección entre la membresía del equipo y los roles de las etapas del pipeline. Por eso, agregar un rol a ",
    " does nothing until a team member carries that role string.":
      " no tiene efecto hasta que un miembro del equipo incluya esa cadena de rol.",
    "Multi-team runners exist in the schema, not in the UI":
      "Los runners en varios equipos existen en el esquema, no en la interfaz",
    "The data model supports one runner belonging to multiple teams. The backend helper ":
      "El modelo de datos permite que un runner pertenezca a varios equipos. El helper del backend ",
    " returns the": " devuelve el ",
    first: "primer",
    " active team an agent is in, and the UI treats the relationship as 1:1. A runner that's a member of two teams will only ever pick up work from the first one today. The simplification will lift when multi-team runners become a real use case. Don't plan around it until it does.":
      " equipo activo al que pertenece un agente, y la interfaz trata la relación como 1:1. Hoy, un runner que sea miembro de dos equipos solo tomará trabajo del primero. Esta simplificación se eliminará cuando los runners en varios equipos se conviertan en un caso de uso real. No bases tus planes en esa capacidad hasta entonces.",
    "Team membership vs card participant":
      "Membresía del equipo y participante de la tarjeta",
    "These sound similar and are not the same. ":
      "Estos conceptos parecen similares, pero no son iguales. ",
    "Team membership": "Membresía del equipo",
    "is a long-lived authorization — \"this runner may play role X here.\"":
      "es una autorización de larga duración: \"este runner puede desempeñar el rol X aquí\". ",
    Participant: "Participante",
    " is per-card — \"this runner is the hero on card 42.\" Runners claim cards by adding themselves as a hero participant at execution time; team membership is what let them even consider claiming.":
      " se define por tarjeta: \"este runner es el hero de la tarjeta 42\". Los runners toman tarjetas al agregarse como participante hero durante la ejecución; la membresía del equipo es lo que les permite siquiera considerar tomarlas.",
  },
  "roles-and-pipelines": {
    "A ": "Un ",
    role: "rol",
    " is a pipeline persona — a free-form string like ":
      " es un perfil del pipeline, representado por una cadena libre como ",
    " or ": " o ",
    " or": " o ",
    ". A ": ". Un ",
    pipeline: "pipeline",
    " is the ordered shape of work: which roles run, in what order, against what columns, under what conditions. Both live in ":
      " es la estructura ordenada del trabajo: qué roles se ejecutan, en qué orden, sobre qué columnas y bajo qué condiciones. Ambos se definen en ",
    " on the workspace. This is where a platform stops being a kanban app and starts being an agentic system.":
      " dentro del espacio de trabajo. Aquí es donde una plataforma deja de ser una aplicación kanban y se convierte en un sistema de agentes.",
    Roles: "Roles",
    "Backplane ships with five default roles, each with hand-written prompt templates in the registry:":
      "Backplane incluye cinco roles predeterminados, cada uno con templates de prompts escritos manualmente en el registro:",
    " — claims unassigned or rework cards, implements code, requests approval for destructive operations.":
      " — toma tarjetas sin asignar o que requieren retrabajo, implementa código y solicita aprobación para operaciones destructivas.",
    " — checks out the PR branch, emits structured approve / request-changes decisions.":
      " — hace checkout de la rama del PR y emite decisiones estructuradas de aprobación o solicitud de cambios.",
    " — updates docs after merge, adds the":
      " — actualiza la documentación después del merge y agrega la etiqueta ",
    " label.": ".",
    " — investigates a card topic and produces a board note.":
      " — investiga el tema de una tarjeta y produce una nota en el tablero.",
    " — writes a single plan note for the existing card; the lifecycle saves its findings.":
      " — escribe una sola nota de plan para la tarjeta existente; el ciclo de vida guarda sus hallazgos.",
    "These are not an enum. ": "Estos roles no son un enum. ",
    " is a string — operators declare any role they want and the platform picks it up end-to-end. The 2026-04-18 walkthrough defined a custom":
      " es una cadena: los operadores declaran cualquier rol que necesiten y la plataforma lo incorpora de extremo a extremo. El recorrido del 18 de abril de 2026 definió un rol personalizado ",
    " role and ran it to completion without a single line of platform code changing. The scheduler, the prompt synthesis layer, and the runner's generic strategy all handle arbitrary role names natively.":
      " y lo ejecutó hasta completarlo sin cambiar una sola línea de código de la plataforma. El planificador, la capa de síntesis de prompts y la estrategia genérica del runner admiten nombres de roles arbitrarios de forma nativa.",
    "Pipeline shape": "Estructura del pipeline",
    "A pipeline is a version number, an array of stages, and a scheduling block. Each stage declares who runs it, how it finds cards, how it claims, what git it sets up, what LLM config it uses, what sensors gate it, and what to do on success or failure.":
      "Un pipeline se compone de un número de versión, un array de etapas y un bloque de planificación. Cada etapa declara quién la ejecuta, cómo encuentra tarjetas, cómo las toma, qué configuración de git prepara, qué configuración de LLM usa, qué sensores condicionan su avance y qué debe hacer si tiene éxito o falla.",
    "pipeline_config shape — the full DSL":
      "Estructura de pipeline_config: la DSL completa",
    "Multiple stages per role": "Varias etapas por rol",
    "One role commonly owns several stages. The default orchestrator is wired across four: ":
      "Es habitual que un rol tenga varias etapas. El orquestador predeterminado está configurado en cuatro: ",
    " for fresh cards,": " para tarjetas nuevas, ",
    " for cards that just cleared an approval gate, ":
      " para tarjetas que acaban de superar un punto de aprobación, ",
    " for turning reviewer feedback into an action plan, and ":
      " para convertir los comentarios del revisor en un plan de acción y ",
    " for applying that plan. The scheduler picks one stage per tick; which one depends on the discover strategy's filter matching an available card.":
      " para aplicar ese plan. El planificador elige una etapa por ciclo; la elección depende de que el filtro de la estrategia de descubrimiento coincida con una tarjeta disponible.",
    "Stages are cheap. Reach for a new stage before a new role.":
      "Las etapas tienen un costo bajo. Antes de crear un rol nuevo, considera agregar una etapa.",
    "If the same runner needs to behave differently in two situations — first pass versus rework, pre-approval versus post-approval — author a second stage under the same role rather than inventing a new role. The scheduler handles the fanout; prompts are keyed on":
      "Si el mismo runner debe comportarse de manera diferente en dos situaciones, como la primera ejecución frente al retrabajo o antes y después de una aprobación, crea una segunda etapa bajo el mismo rol en lugar de inventar uno nuevo. El planificador gestiona la distribución; los prompts se identifican mediante ",
    "; the runner's identity stays clean. Four stages under ":
      "; la identidad del runner se mantiene clara. Cuatro etapas bajo ",
    " is the shipped default, not an anti-pattern.":
      " son la configuración predeterminada que se entrega, no un antipatrón.",
    Scheduling: "Planificación",
    "The ": "El campo ",
    " is either ": " puede ser ",
    ". In ": ". En el modo ",
    " mode the runner walks ": ", el runner recorre ",
    " left-to-right and picks the first stage with work; idle stages go on a 4-minute cooldown so they don't get polled every tick. In ":
      " de izquierda a derecha y elige la primera etapa con trabajo; las etapas inactivas entran en un período de espera de 4 minutos para que no se consulten en cada ciclo. En el modo ",
    " mode it rotates through the list, skipping any stage currently cooling. Scheduling is re-evaluated every tick against live platform config — add a role via the UI and the runner picks it up on the next poll, no restart.":
      ", rota por la lista y omite cualquier etapa que esté en período de espera. La planificación se vuelve a evaluar en cada ciclo frente a la configuración activa de la plataforma: agrega un rol desde la interfaz y el runner lo reconocerá en la siguiente consulta, sin reiniciarse.",
  },
  prompts: {
    "A ": "Un ",
    prompt: "prompt",
    " is the LLM instruction for a specific":
      " es la instrucción para el LLM asociada a un par específico ",
    " pair, optionally scoped to a team. It's the text the runner renders and passes to ":
      ", que puede limitarse a un equipo. Es el texto que el runner renderiza y envía a ",
    " each time it executes that stage. Prompts are where the platform's opinion about how each role should think actually lives.":
      " cada vez que ejecuta esa etapa. En los prompts reside realmente la visión de la plataforma sobre cómo debe razonar cada rol.",
    "Three layers": "Tres capas",
    "Prompts resolve through three cooperating layers on the backend:":
      "Los prompts se resuelven mediante tres capas que colaboran en el backend:",
    "Registry.": "Registro.",
    " Hand-written platform defaults for the 21 known ":
      " Valores predeterminados de la plataforma escritos manualmente para los 21 pares conocidos ",
    " pairs covering the five shipped roles. These ship with the backend.":
      ", que cubren los cinco roles incluidos. Estos valores se distribuyen con el backend.",
    "Synthesis.": "Síntesis.",
    " For any ": " Para cualquier par ",
    " that appears in the live pipeline but isn't in the registry, a minimal placeholder is generated from a shared template. Custom roles are never second-class — the UI always has something to author against.":
      " que aparezca en el pipeline activo pero no esté en el registro, se genera un contenido mínimo a partir de un template compartido. Los roles personalizados nunca se tratan como secundarios: la interfaz siempre ofrece una base sobre la cual crear el contenido.",
    "Overrides.": "Reemplazos.",
    " Operator-authored": " Registros ",
    " rows, scoped to": " creados por el operador, con alcance en ",
    ". An override replaces the body from layer 1 or 2 for that scope.":
      ". Un reemplazo sustituye el cuerpo proveniente de la capa 1 o 2 para ese alcance.",
    "Runners pull their prompt cache at startup and refresh it every tick. Edit a prompt in the UI and the change takes effect on the next refresh without a runner restart.":
      "Los runners cargan la caché de prompts al iniciar y la actualizan en cada ciclo. Edita un prompt en la interfaz y el cambio entrará en vigor en la siguiente actualización sin reiniciar el runner.",
    "The post-process imperative (the load-bearing idea)":
      "La instrucción obligatoria de posproceso, la idea esencial",
    "This is the single most operator-valuable design choice in the platform. Every stage declares a ":
      "Esta es la decisión de diseño más valiosa de la plataforma para el operador. Cada etapa declara una ",
    " from a dropdown: ": " en una lista desplegable: ",
    ", or ": " o ",
    ". The backend splices the correct tool-call instruction into the prompt body automatically — the operator never has to remember to write \"Step N: call ":
      ". El backend inserta automáticamente en el cuerpo del prompt la instrucción correcta para llamar a la herramienta; el operador nunca necesita recordar escribir \"Paso N: llamar a ",
    "\" by hand.": "\" manualmente.",
    "The runner prefers the backend-assembled ":
      "El runner da prioridad a ",
    "over the raw ": " ensamblado por el backend en lugar de ",
    ", so edits on a synthesized prompt body retain the imperative. A custom ":
      " sin procesar, por lo que las ediciones en el cuerpo de un prompt sintetizado conservan la instrucción obligatoria. Un rol personalizado ",
    " role that the operator authored in the UI will call":
      " creado por el operador en la interfaz llamará a ",
    " correctly, because the imperative was spliced in, not typed.":
      " correctamente, porque la instrucción obligatoria fue insertada y no escrita a mano.",
    "Template variables": "Variables del template",
    "Prompt bodies are Go ": "Los cuerpos de los prompts usan la sintaxis Go ",
    " source. The runner renders them with a context object carrying workspace and card identifiers plus stage-specific fields like review history and the project directives pulled from the board definition.":
      ". El runner los renderiza con un objeto de contexto que contiene identificadores del espacio de trabajo y la tarjeta, además de campos específicos de la etapa, como el historial de revisión y las directivas del proyecto obtenidas de la definición del tablero.",
    "Minimal prompt template for a custom researcher role":
      "Template mínimo de prompt para un rol personalizado de investigador",
    "The ": "La estructura ",
    " framing is not decoration. Sonnet-class models treat tool-call results as optional reference and will skip directives they read as background prose. Code-fetched context fetched by the runner and injected into a clearly-labeled mandatory section has measurably better compliance than \"please consider the following\" framings.":
      " no es decorativa. Los modelos de la clase Sonnet tratan los resultados de llamadas a herramientas como referencias opcionales e ignoran directivas que interpretan como texto de contexto. El contexto que el runner obtiene mediante código e inserta en una sección obligatoria claramente identificada produce un cumplimiento considerablemente mayor que formulaciones como \"ten en cuenta lo siguiente\".",
    "The prompt editor is a textarea today":
      "Hoy el editor de prompts es un área de texto",
    "No syntax highlighting, no variable lint, no live preview, no template-inheritance visualization. It's a text box and a Save button. Operators have flagged this often — the MCP server is the path of least resistance for authoring real prompts today, not the UI. An upgrade is on the backlog. Meanwhile, ":
      "No hay resaltado de sintaxis, validación de variables, vista previa en vivo ni visualización de la herencia de templates. Solo hay un cuadro de texto y un botón Guardar. Los operadores han señalado esta limitación con frecuencia; hoy el servidor MCP es la vía más directa para crear prompts reales, no la interfaz. Hay una mejora pendiente en el backlog. Mientras tanto, ",
    "typo'd as ": " escrito por error como ",
    " renders as empty string, not an error, so proofread.":
      " se renderiza como una cadena vacía, no como un error. Por eso, revisa el texto con atención.",
  },
  approvals: {
    ", and ":
      " y ",
    "One category exists specifically for the skills flywheel:":
      "Hay una categoría que existe específicamente para el volante de las habilidades:",
    " starts at a base score of 60, so an agent-proposed ":
      " parte de una puntuación base de 60, de modo que una ",
    "skill":
      "habilidad",
    " can never auto-approve. Publishing what future agent sessions are taught is always a human decision, made by someone who can manage skills under the workspace's setting. Approvals offers Decide on these requests only to them; everyone else sees that the request needs someone who can manage skills.":
      " propuesta por un agente nunca puede aprobarse automáticamente. Publicar lo que se enseña a las sesiones de agente futuras es siempre una decisión humana, que toma alguien que puede gestionar habilidades según el ajuste del espacio de trabajo. Aprobaciones ofrece Decidir en estas solicitudes solo a esas personas; los demás ven que la solicitud necesita a alguien que pueda gestionar habilidades.",
    "An ": "Una ",
    approval: "aprobación",
    " gates a destructive or high-risk operation. An agent describes the intended action and payload, the backend records a scored request, and either policy or a human decides whether execution may continue. The durable approval record is part of the audit trail.":
      " controla una operación destructiva o de alto riesgo. Un agente describe la acción y el payload previstos, el backend registra una solicitud puntuada y una política o una persona decide si la ejecución puede continuar. El registro duradero de la aprobación forma parte del rastro de auditoría.",
    "Categories and scoring": "Categorías y puntuación",
    "The supported categories are ": "Las categorías compatibles son ",
    ", and": " y",
    ". Each starts from a category base score; payload details such as item count, target environment, destructive schema work, privileged roles, or protected branches can raise or lower the result.":
      ". Cada una parte de una puntuación base por categoría; los detalles del payload, como cantidad de elementos, entorno de destino, cambios destructivos de esquema, roles privilegiados o ramas protegidas, pueden aumentar o reducir el resultado.",
    "A risk score less than or equal to ": "Una puntuación de riesgo menor o igual que ",
    " is auto-approved. Higher scores create a ":
      " se aprueba automáticamente. Las puntuaciones superiores crean una decisión ",
    " decision for a human. The current ":
      " para una persona. El valor actual de ",
    " is a backend constant, not a workspace setting.":
      " es una constante del backend, no un ajuste del espacio de trabajo.",
    "Park, continue, and resume": "Estacionar, continuar y reanudar",
    "A pending approval does not make the runner wait inside an expensive agent session. The runner checkpoints the work in progress, adds the durable ":
      "Una aprobación pendiente no obliga al runner a esperar dentro de una sesión de agente costosa. El runner guarda un checkpoint del trabajo en curso, agrega la etiqueta duradera ",
    " label, parks that card, and continues with other cards. The label survives a runner restart even though the in-memory provider resume token does not.":
      ", estaciona esa tarjeta y continúa con otras tarjetas. La etiqueta sobrevive al reinicio del runner, aunque el token de reanudación del proveedor guardado en memoria no.",
    "Approval WebSocket events wake the runner for a near-immediate check; HTTP reads remain the canonical state check and fallback on every poll cycle. An approved request resumes the parked work when its session token is still available. A pending request or a temporary fetch error stays parked instead of being treated as failure.":
      "Los eventos WebSocket de aprobación despiertan al runner para una comprobación casi inmediata; las lecturas HTTP siguen siendo la comprobación canónica del estado y el fallback en cada ciclo de consulta. Una solicitud aprobada reanuda el trabajo estacionado cuando su token de sesión sigue disponible. Una solicitud pendiente o un error temporal de lectura permanece estacionado en vez de tratarse como fallo.",
    "Approvals page with search, status and category filters, and a decision table":
      "Página de aprobaciones con búsqueda, filtros de estado y categoría, y una tabla de decisiones",
    "The approvals page separates discovery from the decision dialog and keeps completed decisions readable.":
      "La página de aprobaciones separa el descubrimiento del diálogo de decisión y mantiene legibles las decisiones completadas.",
    "Page heading 'Approvals' followed by search, Status, and Category filters plus a visible result count.":
      "Encabezado 'Aprobaciones', seguido de búsqueda, filtros Estado y Categoría, y una cantidad visible de resultados.",
    "Table columns: Status, Category, Description, Risk, Runner, Created, and Actions.":
      "Columnas de la tabla: Estado, Categoría, Descripción, Riesgo, Runner, Creado y Acciones.",
    "A pending row opens a dialog with the action description, optional details, a reason field, and Approve and Reject buttons.":
      "Una fila pendiente abre un diálogo con la descripción de la acción, detalles opcionales, un campo de motivo y los botones Aprobar y Rechazar.",
    "A decided row opens the same dialog read-only with decision, reviewer, timestamp, and reason.":
      "Una fila decidida abre el mismo diálogo en modo de solo lectura con la decisión, quien revisó, la marca de tiempo y el motivo.",
    "Decision states": "Estados de decisión",
    "The data model exposes ": "El modelo de datos expone ",
    ". New requests receive an ": ". Las solicitudes nuevas reciben una marca ",
    "timestamp as age metadata. No current job changes the status automatically at that time, and the timestamp does not prevent a late human decision. If a request does have expired status, the runner leaves its card parked for explicit human recovery instead of treating it as a retry or failed stage.":
      " como metadata de antigüedad. Ningún proceso actual cambia el estado automáticamente en ese momento, y la marca no impide una decisión humana tardía. Si una solicitud tiene estado expired, el runner deja la tarjeta estacionada para una recuperación humana explícita en vez de tratarla como reintento o etapa fallida.",
    "Approval wait is durable, provider continuation is not":
      "La espera de aprobación es duradera; la continuación del proveedor no",
    "After a runner restart, the ": "Después de reiniciar un runner, la etiqueta ",
    " label still prevents accidental re-execution, but the provider resume token is gone by design. An operator must decide the request and deliberately retrigger or unpark the card as appropriate.":
      " sigue evitando una reejecución accidental, pero el token de reanudación del proveedor se pierde por diseño. Un operador debe decidir la solicitud y volver a activar o sacar la tarjeta del estado estacionado de forma deliberada, según corresponda.",
    "Rejection is terminal": "El rechazo es terminal",
    "A rejection is not a retry signal. The runner marks the approval path as terminal and routes the card to its blocked failure outcome instead of asking again in a loop. The decision remains in history; recovery is a new, deliberate execution after the underlying concern is resolved.":
      "Un rechazo no es una señal de reintento. El runner marca la ruta de aprobación como terminal y dirige la tarjeta al resultado bloqueado de fallo, en lugar de volver a preguntar en un loop. La decisión permanece en el historial; la recuperación consiste en una ejecución nueva y deliberada después de resolver el problema subyacente.",
  },
  "loop-mode": {
    "Completion attempts freeze their input context. Editors warn when active work uses a note, definition, prompt or configuration. Policy preview and save enforce the same 128 KiB mandatory-context limit; the separate 256 KiB execution limit also includes the role prompt and evidence. A rejected result records changed inputs when available. Retry completion preserves the candidate and starts a fresh attempt; Recheck completion context can release an older stale attempt immediately while leaving an unchanged active lease intact.": "Los intentos de finalización congelan su contexto de entrada. Los editores advierten cuando un trabajo activo utiliza una nota, definición, prompt o configuración. La vista previa y el guardado de la política aplican el mismo límite de 128 KiB de contexto obligatorio; el límite separado de ejecución de 256 KiB también incluye el prompt del rol y la evidencia. Un resultado rechazado registra las entradas modificadas cuando están disponibles. Reintentar la finalización conserva el candidato e inicia un nuevo intento; Revisar el contexto de finalización permite liberar inmediatamente un intento obsoleto anterior sin alterar una reserva activa cuyo contexto no cambió.",
    "Restarting a runner reports pending review, merge, validation and accepted work with its next action. Doctor inspects this state without claiming work, retrying attempts or enabling the loop. A card in a Blocked column can still need a separate source-work decision after a setup problem is repaired; completion review and validation remain independent of that column.": "Al reiniciar un runner se informa del trabajo pendiente de revisión, merge, validación y del trabajo aceptado, junto con la siguiente acción. Doctor inspecciona este estado sin asignar trabajo, reintentar intentos ni habilitar el bucle. Una tarjeta en una columna Bloqueada puede requerir una decisión adicional sobre el trabajo de implementación tras corregir un problema de configuración; la revisión y validación de finalización siguen siendo independientes de esa columna.",
    "Pipeline mode uses next_assignment for atomic reservation. Loop mode follows the configured prompt for scoped search_cards, dependency checks and move_card, with no atomic reservation. completion_query is a stop condition, not a selection filter.": "El modo pipeline usa next_assignment para reservar de forma atómica. El modo loop sigue el prompt configurado para search_cards con alcance definido, comprobaciones de dependencias y move_card, sin reserva atómica. completion_query es una condición de parada, no un filtro de selección.",
    "completion_policy selects the landing actor, independent source review, forge checks, exact merged-commit validation, evidence-only approval, dependency release at accepted or Done, and automatic or manual completion. A board policy replaces the workspace policy as a whole; null inherits. With no effective policy, legacy enforce_done_merge_gate behavior remains. Only a human workspace administrator may change policy or select evidence_only mode.": "completion_policy selecciona quién fusiona, la revisión independiente del código, las comprobaciones del forge, la validación del commit fusionado exacto, la aprobación de evidencia, la liberación de dependencias en accepted o Done y la finalización automática o manual. La política del tablero sustituye por completo la del espacio de trabajo; null hereda. Sin política efectiva se mantiene enforce_done_merge_gate. Solo un administrador humano puede cambiar la política o seleccionar evidence_only.",
    "Under an explicit policy, submit_completion_candidate records the real open PR and source execution before landing. Independent source review and validation of the frozen merge SHA are separate phases. get_completion_status shows current acceptance and failures; retry_completion schedules a fresh attempt. Later main advancement does not invalidate that exact accepted SHA. Evidence-only candidates require source SHA, artifact digests and named checks. Report blocked_on_human when a human decision is required; never invent a PR or bypass acceptance.": "Con una política explícita, submit_completion_candidate registra el PR abierto real y la ejecución de origen antes de fusionar. La revisión independiente del código y la validación del SHA de fusión fijo son fases distintas. get_completion_status muestra la aceptación y los fallos actuales; retry_completion programa otro intento. El avance posterior de main no invalida ese SHA aceptado. Los candidatos de evidencia requieren SHA de origen, hashes de artefactos y comprobaciones identificadas. Informa blocked_on_human cuando haga falta una decisión humana; nunca inventes un PR ni omitas la aceptación.",

    "Choose a model for this run": "Elegir un modelo para esta ejecución",
    "In the runner's loop setup, keep Follow board settings or choose Choose a model for this run. Select the coding agent and enter the exact model ID accepted by its CLI and your account. The review shows the board request and your selection, even when the board pins a concrete model.": "En la configuración del bucle del runner, conserva Follow board settings o elige Choose a model for this run. Selecciona el agente de programación e introduce el ID exacto del modelo que aceptan su CLI y tu cuenta. La revisión muestra lo que solicita el tablero y tu selección, incluso cuando el tablero fija un modelo concreto.",
    "Use a custom model for one loop process": "Usar un modelo personalizado para un proceso de bucle",
    "Both flags are required for a non-interactive loop launch. The choice lasts for this process, including later iterations and keep-alive resumption. It does not change the board or saved profile defaults. Restart without the choice to follow board settings again. Board prompts, tools, budgets and stop conditions still apply.": "Ambos parámetros son obligatorios para iniciar un bucle sin interacción. La selección dura durante este proceso, incluidas las iteraciones posteriores y la reanudación con keep-alive. No cambia el tablero ni los valores predeterminados del perfil guardado. Reinicia sin la selección para volver a seguir la configuración del tablero. Las instrucciones, herramientas, presupuestos y condiciones de parada del tablero siguen vigentes.",
    "Use a concrete model ID rather than a tier alias. Startup checks the selected agent binary, not model access for your account. If the CLI rejects the model, the session fails without substituting another model. Execution records show the effective provider and model. Pipeline stages and subagents launched by the coding agent keep their own model selection.": "Usa un ID de modelo concreto en lugar de un alias de nivel. El inicio comprueba el ejecutable del agente seleccionado, no el acceso al modelo de tu cuenta. Si la CLI rechaza el modelo, la sesión falla sin sustituirlo por otro. Los registros de ejecución muestran el proveedor y el modelo efectivos. Las etapas del pipeline y los subagentes iniciados por el agente de programación conservan su propia selección de modelo.",
    "Skills in a loop":
      "Habilidades en un bucle",
    "A loop session receives the board's bound":
      "Una sesión del bucle recibe las",
    "skills":
      "habilidades",
    " without any pipeline step: the runner re-fetches the board's effective skill set at the top of every iteration and materializes it into the working tree before the session starts. Bind, pin, or publish mid-run and the next iteration picks up the change, the same live-instrument property as the prompt. Unbind a skill or turn it off and the runner removes its files from the loop working directory before the next session starts.":
      " vinculadas del tablero sin ningún paso de pipeline: el runner vuelve a consultar el conjunto efectivo de habilidades del tablero al comienzo de cada iteración y lo materializa en el árbol de trabajo antes de que empiece la sesión. Vincula, fija o publica en plena ejecución y la siguiente iteración recoge el cambio, la misma propiedad de instrumento en vivo que el prompt. Desvincula una habilidad o desactívala y el runner elimina sus archivos del directorio de trabajo del loop antes de que empiece la siguiente sesión.",
    ", on by default in the loop config, a session that proved out a durable method can distill it into a proposed skill via ":
      " (activado de manera predeterminada en la configuración del bucle), una sesión que haya validado un método duradero puede destilarlo en una habilidad propuesta mediante ",
    " or the older":
      " o la llamada anterior",
    ". Nothing publishes on its own: the proposal waits in the approvals queue for someone with skill rights, and only approval makes it part of what future iterations are taught.":
      ". Nada se publica por sí solo: la propuesta espera en la cola de aprobaciones a alguien con derechos sobre habilidades, y solo la aprobación la convierte en parte de lo que se enseña a las iteraciones futuras.",
    "The traffic also flows the other way. With":
      "El tráfico también fluye en sentido contrario. Con",
    "Loop mode": "Modo bucle",
    " points a single agent session at a board and lets it work the backlog unattended, one card per iteration. Where a pipeline run is a runner playing configured roles against cards the scheduler hands it, a loop is one prompt executed over and over — each iteration a fresh session with no memory of the last one, re-reading the board to decide what to do next.":
      " dirige una única sesión de agente a un tablero y le permite trabajar en el backlog sin supervisión, una tarjeta por iteración. Mientras una ejecución de pipeline consiste en un runner que desempeña roles configurados sobre las tarjetas que le entrega el scheduler, un bucle ejecuta el mismo prompt una y otra vez. Cada iteración es una sesión nueva, sin memoria de la anterior, que vuelve a leer el tablero para decidir qué hacer.",
    "That amnesia is the design, not a limitation. The board is the loop's only durable memory: run-log notes, card descriptions, and the board definition are what one iteration leaves for the next. Anything an iteration learns but does not write down is gone when its session ends.":
      "Esa falta de memoria es parte del diseño, no una limitación. El tablero es la única memoria duradera del bucle: las notas del registro de ejecución, las descripciones de las tarjetas y la definición del tablero son lo que una iteración deja para la siguiente. Todo lo que una iteración aprende y no registra desaparece al terminar la sesión.",
    "The tuning loop": "El ciclo de ajuste",
    "The runner re-fetches the board's loop config at the top of":
      "El runner vuelve a consultar la configuración del bucle del tablero al comienzo de",
    every: "cada",
    " iteration. That single property turns the loop into a live instrument — you edit the prompt mid-run and the next iteration picks it up with no restart and no redeploy.":
      " iteración. Esa propiedad convierte el bucle en un instrumento en vivo: puedes editar el prompt durante la ejecución y la siguiente iteración lo usará sin reiniciar ni volver a desplegar.",
    "An iteration writes a run-log note on the board.":
      "Una iteración escribe una nota de registro de ejecución en el tablero.",
    "You read it and fold the lesson into ":
      "La lees e incorporas lo aprendido en ",
    " — one": " con una sola",
    " call; every operator field is editable.":
      "; todos los campos del operador son editables.",
    "The next iteration runs the new method.":
      "La siguiente iteración ejecuta el método actualizado.",
    "Treat the prompt as versioned method, the board's notes as the loop's memory, and the config as the only knob you need mid-run. The most valuable thing an iteration produces is often not its diff but its report of what the prompt got wrong.":
      "Trata el prompt como un método versionado, las notas del tablero como la memoria del bucle y la configuración como el único control que necesitas durante la ejecución. A menudo, lo más valioso que produce una iteración no es su diff, sino su informe sobre lo que el prompt entendió mal.",
    "Operator config fields": "Campos de configuración del operador",
    "The board's Loop dialog is the human control surface. It keeps the enable switch disabled until the first valid save, requires a non-empty loop prompt before enabling, warns before discarding unsaved edits, and explains structured disabled reasons. Templates can fill the prompt and tool allowlist with an overwrite confirmation; prompt-variable chips, provider and model controls, the Tool picker, recent telemetry, the paginated iteration log, and stop transitions are available in the same dialog.":
      "El diálogo Loop del tablero es la superficie de control para las personas. Mantiene deshabilitado el interruptor de activación hasta el primer guardado válido, exige un prompt de Loop no vacío antes de habilitar, avisa antes de descartar cambios sin guardar y explica motivos estructurados de desactivación. Las plantillas pueden completar el prompt y la lista de herramientas permitidas con confirmación de reemplazo; los chips de variables del prompt, controles de proveedor y modelo, selector de herramientas, telemetría reciente, registro paginado de iteraciones y transiciones de detención están disponibles en el mismo diálogo.",
    "Saving config and changing state are separate operations. The dialog saves the operator-owned fields below, while its switch enables or disables the saved loop. The ":
      "Guardar la configuración y cambiar el estado son operaciones separadas. El diálogo guarda los siguientes campos propiedad del operador, mientras que su interruptor habilita o deshabilita el Loop guardado. La herramienta ",
    " MCP tool covers the same policy surface for agents; omitted fields retain their current values, and the runner re-fetches changes on its next cycle.":
      " de MCP cubre la misma superficie de políticas para los agentes; los campos omitidos conservan sus valores actuales y el runner vuelve a obtener los cambios en su siguiente ciclo.",
    "Core execution fields: ": "Campos principales de ejecución: ",
    ", and": " y",
    "Time and money rails: ": "Límites de tiempo y dinero: ",
    "Failure and human-block rails: ": "Límites de fallos y bloqueos humanos: ",
    "and ": "y ",
    " (default) or": " (predeterminado) o",
    ". Under ": ". Con ",
    " the runner pre-flights readiness each cycle and idles for free when nothing is actionable. Use ":
      " el runner comprueba la disponibilidad antes de cada ciclo y espera sin costo cuando no hay nada accionable. Usa ",
    " for loops whose prompt does non-card work, such as triage or documentation sweeps.":
      " para bucles cuyo prompt realiza trabajo que no depende de tarjetas, como triage o revisiones de documentación.",
    ". A person lands the PR, the loop agent lands its own with plain git, or the platform merge queue lands it — the last is the per-board opt-in for autonomous landing. See the posture matrix below.":
      ". Una persona aterriza el PR, el agente del bucle aterriza el suyo con git plano, o lo aterriza la cola de merge de la plataforma: esta última es la habilitación por tablero para el aterrizaje autónomo. Consulta la matriz de posturas más adelante.",
    ". What the merge executor requires before landing this board's queued PRs. Resolved live per tick, so flipping it unsticks already-queued entries without re-enqueueing. Fail-closed: an unrecognized policy behaves as ":
      ". Define lo que exige el ejecutor de merge antes de integrar los PR en cola de este tablero. Se resuelve en vivo en cada ciclo, por lo que cambiarlo desbloquea entradas ya encoladas sin volver a encolarlas. Ante una política desconocida, falla de forma segura y se comporta como ",
    " — server-owned, stamped on every disabled→enabled transition. It defines the budget window, which makes":
      " pertenece al servidor y se registra en cada transición de desactivado a activado. Define la ventana de presupuesto, por lo que",
    "re-enabling the loop your budget reset lever":
      "volver a activar el bucle es el mecanismo para reiniciar el presupuesto",
    ". Config edits while enabled preserve it.":
      ". Las ediciones de configuración mientras está activo lo conservan.",
    "budget_epoch is not writable": "budget_epoch no se puede modificar",
    "Like ": "Al igual que ",
    " and ": " y ",
    ", it is set by the server. A save that carries it back is rejected. To reset the spend window, disable the loop and enable it again.":
      ", lo establece el servidor. Se rechaza cualquier guardado que lo envíe de vuelta. Para reiniciar la ventana de gasto, desactiva el bucle y vuelve a activarlo.",
    "Parking — the readiness, reconcile, wake chain":
      "Espera: la cadena de disponibilidad, reconciliación y reactivación",
    "A loop whose cards are all blocked used to burn a full session discovering it had nothing to do. Under the default":
      "Antes, un bucle con todas sus tarjetas bloqueadas consumía una sesión completa solo para descubrir que no había nada que hacer. Con el valor predeterminado",
    " it does not:": " esto ya no ocurre:",
    "Readiness.": "Disponibilidad.",
    " Before spending anything, the runner asks the backend what is actionable right now — how many cards are workable, blocked, or waiting on a merge.":
      " Antes de gastar, el runner consulta al backend qué es accionable en ese momento: cuántas tarjetas se pueden trabajar, están bloqueadas o esperan un merge.",
    "Reconcile.": "Reconciliación.",
    " The merged-PR reconciler moves cards whose PRs have landed into Done, which is what unblocks their dependents. It runs on merge events and on a periodic poll.":
      " El reconciliador de PR fusionados mueve a Done las tarjetas cuyos PR ya se integraron, lo que desbloquea sus dependencias. Se ejecuta con eventos de merge y mediante una consulta periódica.",
    "Wake.": "Reactivación.",
    " When reconciliation makes something workable, the next cycle starts a real iteration. Until then the loop idles at zero cost, logging its parked state with blocked and awaiting-merge counts each cycle.":
      " Cuando la reconciliación vuelve accionable algún trabajo, el siguiente ciclo inicia una iteración real. Hasta entonces, el bucle espera sin costo y registra en cada ciclo cuántas tarjetas están bloqueadas o esperando un merge.",
    "So a parked loop is healthy and cheap, not stuck. The way to tell the difference is the parked log line and the readiness endpoint — both report what the runner currently sees.":
      "Por eso, un bucle en espera está sano y no genera costo; no está atascado. La línea de log del estado en espera y el endpoint de disponibilidad permiten distinguirlo, ya que ambos informan lo que el runner ve en ese momento.",
    "Disabled, parked, and keep-alive": "Deshabilitado, estacionado y keep-alive",
    "These states answer different questions. ": "Estos estados responden preguntas diferentes. ",
    " means the loop is enabled but has no actionable work under its starvation policy. It remains eligible to work and waits at zero session spend. By contrast, ":
      " significa que el Loop está habilitado, pero no tiene trabajo accionable según su política de inactividad. Sigue disponible para trabajar y espera sin gasto de sesión. En cambio, ",
    " means the board loop is disabled but the runner was configured to stay resident with":
      " significa que el Loop del tablero está deshabilitado, pero el runner se configuró para permanecer residente mediante",
    " or the explicit": " o el flag explícito",
    " flag. It starts no agent session while disabled.":
      ". No inicia ninguna sesión de agente mientras está deshabilitado.",
    "A resident runner wakes on ": "Un runner residente se despierta con ",
    " through the workspace WebSocket when possible and falls back to checking at most once per minute. That socket is a wake channel only: control Loop with":
      " mediante el WebSocket del espacio de trabajo cuando es posible y, como fallback, comprueba el estado como máximo una vez por minuto. Ese socket solo es un canal de activación: controla Loop con ",
    ", not ": ", no con ",
    " or": " ni",
    ". If an older backend rejects": ". Si un backend anterior rechaza ",
    ", the runner reports the compatible": ", el runner informa el heartbeat compatible ",
    " heartbeat instead. Re-enabling creates a new budget epoch and starts fresh budget accounting.":
      " en su lugar. Volver a habilitar crea una nueva época de presupuesto y reinicia su contabilidad.",
    "Keep-alive does not bypass stop conditions":
      "Keep-alive no evita las condiciones de detención",
    "Keep-alive changes only what happens after an operator disables the board loop. The safety rails still exit the process when a run reaches its budget, iteration ceiling, completion query, or another terminal guard. Use a process supervisor if those exits should be restarted.":
      "Keep-alive solo cambia lo que ocurre después de que un operador deshabilita el Loop del tablero. Los límites de seguridad igualmente terminan el proceso cuando una ejecución alcanza su presupuesto, máximo de iteraciones, consulta de finalización u otra condición terminal. Usa un supervisor de procesos si esas salidas deben reiniciarse.",
    "Autonomy posture": "Postura de autonomía",
    "Two questions define how much rope the loop has: who merges the pull requests, and what has to be green first.":
      "Dos preguntas definen el grado de autonomía del bucle: quién fusiona los pull requests y qué debe estar en verde antes.",
    "Human landing (default)": "Integración humana (predeterminada)",
    "PRs land when a person merges them on the forge. The reconciler still moves the card to Done, so the board stays accurate without anyone touching it. While work is blocked behind those merges the loop parks at zero cost and wakes when a merge unblocks dependencies. This posture needs nothing extra and works on any plan.":
      "Los PR se integran cuando una persona los fusiona en el forge. El reconciliador mueve igualmente la tarjeta a Done, por lo que el tablero se mantiene actualizado sin intervención adicional. Mientras el trabajo espera esos merges, el bucle queda en espera sin costo y se reactiva cuando un merge desbloquea dependencias. Esta postura no necesita configuración adicional y funciona con cualquier plan.",
    "Merge-queue landing (opt-in)": "Integración mediante cola de merge (opcional)",
    "A board admin sets ": "Una persona administradora del tablero configura ",
    " and adds the enqueue tool to the loop's allowlist. Loop agents then hand finished PRs to the platform's merge executor, which rebases and lands them subject to":
      " y añade la herramienta de encolado a la lista permitida del bucle. Los agentes entregan los PR terminados al ejecutor de merge de la plataforma, que hace rebase y los integra de acuerdo con",
    ". A loop rarely parks under this posture because it lands its own green PRs. An agent enqueue on a board without the opt-in is rejected server-side.":
      ". Con esta postura, el bucle rara vez queda en espera porque integra sus propios PR en verde. El servidor rechaza el intento de un agente de encolar en un tablero que no lo haya habilitado.",
    "Self-merge landing (prompt-directed)":
      "Aterrizaje self-merge (dirigido por el prompt)",
    " is the honest name for what a prompt saying \"merge it yourself\" already does: the loop agent merges its own branch and moves its own card, with no reviewed PR by construction. The platform grants nothing here, but the board's done-merge gate would block every Done move under it — so a":
      " es el nombre honesto de lo que ya hace un prompt que dice \"haz el merge tú mismo\": el agente del bucle fusiona su propia rama y mueve su propia tarjeta, sin ningún PR revisado por construcción. La plataforma no concede nada aquí, pero la compuerta de Hecho del tablero bloquearía cada movimiento a Hecho bajo este aterrizaje, así que un guardado",
    "human":
      "humano",
    " save that chooses this landing relaxes the gate for that board in the same request. The dialog surfaces the trade as a notice you can decline, an explicitly enforced board is never softened implicitly, and moving the landing off ":
      " que elige este aterrizaje relaja la compuerta de ese tablero en la misma petición. El diálogo muestra el intercambio como un aviso que puedes rechazar, un tablero cuya compuerta se impuso explícitamente nunca se suaviza de forma implícita, y al mover el aterrizaje fuera de ",
    " re-arms the gate automatically. Agent-key saves never relax anything: a landing an agent stored does not count as consent, and an explicit relax from an agent key is refused.":
      " la compuerta se reactiva automáticamente. Los guardados con clave de agente nunca relajan nada: un aterrizaje guardado por un agente no cuenta como consentimiento, y una relajación explícita desde una clave de agente se rechaza.",
    "Every posture reports lifetime cost from provider reports or runner estimates, alongside spending and remaining allowance for the current budget epoch. Restarting preserves the epoch; disabling and re-enabling starts a new one. Session dollar settings are advisory unless the provider and billing mode support enforcement; subscription sessions do not have an enforced dollar cap. Missing required spending history stops execution. The early budget warning and shell deny floor still apply.":
      "Todas las posturas muestran el costo total reportado por los proveedores o estimado por el runner, junto con el gasto y el importe restante del período de presupuesto actual. Reiniciar conserva el período; desactivar y volver a activar inicia uno nuevo. Los importes por sesión son orientativos salvo que el proveedor y la modalidad de facturación permitan aplicarlos; las sesiones por suscripción no tienen un límite monetario exigible. Si falta el historial de gastos requerido, la ejecución se detiene. Se mantienen la alerta temprana de presupuesto y las prohibiciones mínimas del shell.",
    "Forge CI is desirable, never a dependency":
      "La CI del forge es deseable, pero nunca una dependencia",
    "Some repositories cannot run forge CI at all — a free-plan organization where Actions are unavailable, for instance. Rather than making those boards second-class, ":
      "Algunos repositorios no pueden ejecutar CI en el forge, por ejemplo una organización de plan gratuito sin Actions disponibles. Para no relegar esos tableros, ",
    " skips the CI read entirely and lets the board's review flow be the quality gate. We would rather you land work with an honest gate than pretend a red-or-absent CI signal is green.":
      " omite por completo la consulta de CI y deja que el flujo de revisión del tablero sea la barrera de calidad. Es preferible integrar trabajo con una barrera real que fingir que una señal de CI roja o inexistente está en verde.",
    "Authoring cards for a loop": "Diseño de tarjetas para un bucle",
    "Shared-file conflicts between parallel cards are structural, not incidental. Any two cards that append to the same status section, register into the same map, or edit the same barrel export":
      "Los conflictos de archivos compartidos entre tarjetas paralelas son estructurales, no accidentales. Dos tarjetas que agregan contenido a la misma sección de estado, se registran en el mismo mapa o editan el mismo barrel export",
    will: "van a",
    " conflict when their PRs land. Author them so the collision never exists:":
      " entrar en conflicto cuando se integren sus PR. Diseña las tarjetas para evitar esa colisión desde el principio:",
    "Prefer ": "Prefiere ",
    "per-card registration files": "archivos de registro por tarjeta",
    " plus a generated or union registry over one file every card edits.":
      " junto con un registro generado o combinado, en lugar de un archivo que todas las tarjetas editan.",
    "append-only logs": "logs de solo anexado",
    " over in-place status tables — two appends merge cleanly, two edits of the same row do not.":
      " en lugar de tablas de estado editadas in situ. Dos anexos se fusionan limpiamente; dos cambios sobre la misma fila, no.",
    "File ": "Crea ",
    "explicit integration cards": "tarjetas de integración explícitas",
    " for union merges, with dependency edges on the cards they integrate. Do not leave the last parallel card to implicitly merge everything.":
      " para las fusiones de unión, con dependencias hacia las tarjetas que integran. No dejes que la última tarjeta paralela tenga que fusionar todo de forma implícita.",
    "When a card needs an earlier card's unmerged interfaces, copy those interface files verbatim into its branch. They are identical at merge time and rebase away cleanly — which beats stacking branches.":
      "Cuando una tarjeta necesita interfaces aún no fusionadas de una tarjeta anterior, copia esos archivos de interfaz literalmente en su rama. Serán idénticos al momento del merge y desaparecerán limpiamente durante el rebase, lo que es preferible a apilar ramas.",
    "Write the general rule into the card, not the note":
      "Escribe la regla general en la tarjeta, no en la nota",
    "When an iteration hits a non-obvious constraint, have it write the rule into the affected card's description as an as-built block. The next iteration reads cards it is about to work; it may never read a note filed under a different card.":
      "Cuando una iteración encuentre una restricción poco evidente, haz que escriba la regla en la descripción de la tarjeta afectada como un bloque as-built. La siguiente iteración lee las tarjetas que va a trabajar, pero puede que nunca lea una nota registrada bajo otra tarjeta.",
    "Knowing why it stopped": "Saber por qué se detuvo",
    "A loop should never spin on a state it cannot change. Instruct the prompt to disable the loop with a one-line reason whenever the objective is complete or a human decision is genuinely required — that reason is the first thing you see when you come back to the board.":
      "Un bucle nunca debe seguir ejecutándose sobre un estado que no puede cambiar. Indica en el prompt que desactive el bucle con un motivo de una línea cuando el objetivo esté cumplido o se necesite realmente una decisión humana. Ese motivo será lo primero que verás al volver al tablero.",
    "Prompt fragment — disable with a reason":
      "Fragmento de prompt: desactivar con un motivo",
    "The rails write machine-readable reasons of their own when they stop a loop — budget exhausted, iteration ceiling reached, too many consecutive failures — so a stopped loop always explains itself in the same place.":
      "Los límites registran motivos legibles por máquina cuando detienen un bucle, como presupuesto agotado, máximo de iteraciones alcanzado o demasiados fallos consecutivos. Así, un bucle detenido siempre explica la causa en el mismo lugar.",
    "Which component owns what": "Qué componente es responsable de cada función",
    "A recurring diagnosis mistake is looking for a loop feature in the wrong binary. Before concluding a build is stale, check who owns the feature:":
      "Un error frecuente de diagnóstico es buscar una función del bucle en el binario equivocado. Antes de concluir que una build está desactualizada, comprueba qué componente es responsable:",
    Backend: "Backend",
    " and": " y",
    " enforcement, the merge queue worker, the merged-PR reconciler, readiness and history endpoints, and workspace git credentials. The runner never reads the first two.":
      " aplican las políticas, junto con el worker de la cola de merge, el reconciliador de PR fusionados, los endpoints de disponibilidad e historial y las credenciales git del espacio de trabajo. El runner nunca lee los dos primeros valores.",
    "MCP server": "Servidor MCP",
    " — the tools themselves. The runner passes tool ":
      " contiene las herramientas. El runner pasa los ",
    names: "nombres",
    " through to the agent allowlist verbatim.":
      " de las herramientas literalmente a la lista permitida del agente.",
    Runner: "Runner",
    " — parking, budget caps, iteration continuity, and the outcome schema. It stores nothing; it reads":
      " gestiona la espera, los límites de presupuesto, la continuidad de iteraciones y el schema de resultados. No almacena nada; lee",
    " from the platform each iteration.": " desde la plataforma en cada iteración.",
    "Backend features arrive with deploys. When a runner meets an endpoint that is not there yet, it treats the feature as unsupported and degrades gracefully rather than failing the iteration.":
      "Las funciones del backend llegan con los despliegues. Cuando un runner encuentra un endpoint que todavía no existe, trata la función como no compatible y se degrada de forma controlada en lugar de hacer fallar la iteración.",
    Templates: "Plantillas",
    "Most loops should not start from a blank prompt. A ":
      "La mayoría de los bucles no deberían empezar con un prompt en blanco. Un ",
    "loop template": "loop template",
    " carries the prompts, the tool allowlist, and sensible rails, with the run-specific parts left as named ":
      " incluye los prompts, la lista de herramientas permitidas y límites razonables, y deja las partes propias de cada ejecución como ",
    slots: "slots",
    " you fill in. The maintained starting point is ":
      " con nombre que tú completas. El punto de partida que mantenemos es ",
    "Coding Loop v2": "Coding Loop v2",
    "Templates live in the Runner console under ":
      "Las plantillas están en la consola del Runner, en ",
    ". Pick one, run ": ". Elige una, ejecuta ",
    fit: "fit",
    " against your board to see what the template expects that the board does not yet have, fill the slots (each carries help text explaining what a good value looks like), preview the fully rendered prompts, and save. Prompts are rendered at save time and stored as ordinary loop config, so the runner reads exactly what it always read — and enabling the loop stays a separate, deliberate act.":
      " sobre tu tablero para ver qué espera la plantilla que el tablero todavía no tiene, completa los slots (cada uno trae un texto de ayuda que explica cómo es un buen valor), previsualiza los prompts ya renderizados y guarda. Los prompts se renderizan al guardar y se almacenan como configuración normal del bucle, así que el runner lee exactamente lo mismo de siempre, y habilitar el bucle sigue siendo un acto aparte y deliberado.",
    "A bound board refuses hand edits to its prompts rather than silently overwriting them on the next render; detach it first if you want raw text. Each iteration a bound board runs is stamped with the template it came from, which is what gives a template a track record.":
      "Un tablero vinculado rechaza las ediciones manuales de sus prompts en lugar de sobrescribirlas en silencio en el siguiente renderizado; desvincúlalo primero si quieres editar el texto directamente. Cada iteración que ejecuta un tablero vinculado queda marcada con la plantilla de la que proviene, y eso es lo que le da a una plantilla un historial de resultados.",
    "The catalog behind that page is":
      "El catálogo detrás de esa página es",
    ". It lists system templates first — code-defined, versioned with the app, so an upgrade is what updates them — then templates authored in your workspace. Entries are summaries; prompts, slots, and tool grants live behind the per-template fetch. Retired system lineages disappear from the catalog but their slugs still resolve, so a board bound to one reports drift instead of breaking.":
      ". Enumera primero las plantillas de sistema — definidas en código y versionadas con la aplicación, de modo que lo que las actualiza es un upgrade — y luego las plantillas creadas en tu espacio de trabajo. Las entradas son resúmenes; los prompts, los slots y los permisos de herramientas viven detrás de la consulta por plantilla. Los linajes de sistema retirados desaparecen del catálogo, pero sus slugs siguen resolviéndose, así que un tablero vinculado a uno informa drift en lugar de romperse.",
    "The full operator playbook — templates and slots, forge sharp edges, and credential troubleshooting — lives at":
      "El playbook completo del operador, con plantillas y slots, particularidades del forge y resolución de problemas de credenciales, se encuentra en",
    " in the Backplane repository, with the contract of record in ":
      " dentro del repositorio de Backplane, y el contrato de referencia está en ",
  },
  skills: {
    "A ":
      "Una ",
    "skill":
      "habilidad",
    " is a method your agents can follow, written once and reused: a debugging routine, a release checklist, a set of conventions. Each skill is a folder with a ":
      " es un método que tus agentes pueden seguir, escrito una vez y reutilizado: una rutina de depuración, una lista de verificación para publicar una versión, un conjunto de convenciones. Cada habilidad es una carpeta con un archivo ",
    " file and optional support files. The file opens with YAML frontmatter:":
      " y archivos de apoyo opcionales. El archivo comienza con un frontmatter YAML:",
    " and ":
      " y ",
    " give the skill its identity, and ":
      " dan a la habilidad su identidad, y ",
    " names the toolset ids its guidance assumes are loaded. The body is plain markdown, the same open convention coding agents already discover in project directories. The platform stores every file verbatim and never parses, rewrites or summarizes a skill body.":
      " nombra los ids de toolsets que su guía asume cargados. El cuerpo es markdown plano, la misma convención abierta que los agentes de código ya descubren en los directorios de proyecto. La plataforma almacena cada archivo textualmente y nunca analiza, reescribe ni resume el cuerpo de una habilidad.",
    "A minimal SKILL.md":
      "Un SKILL.md mínimo",
    "The Skills page":
      "La página Habilidades",
    "The Skills page lists everything in one place, under three headings:":
      "La página Habilidades reúne todo en un solo lugar, bajo tres encabezados:",
    "In this workspace":
      "En este espacio de trabajo",
    "Built-in catalog":
      "Catálogo integrado",
    "and ":
      "y ",
    "Suggested sources":
      "Fuentes sugeridas",
    ". One search box, focused with":
      ". Un único cuadro de búsqueda, que se enfoca con",
    ", filters all three by name, slug, description and declared toolsets; a suggested source also matches through the skills it contains. Paste a GitHub repository, such as":
      ", filtra los tres por nombre, slug, descripción y toolsets declarados; una fuente sugerida también aparece a través de las habilidades que contiene. Pega un repositorio de GitHub, como",
    ", and the list offers to look for skills in it. The selected skill, catalog entry or source is part of the page address, so a link opens the same one for someone else.":
      ", y la lista ofrece buscar habilidades en él. La habilidad, la entrada del catálogo o la fuente seleccionada forma parte de la dirección de la página, así que un enlace abre la misma para otra persona.",
    "A chip on a workspace skill shows where it stands:":
      "Una etiqueta de estado en cada habilidad del espacio de trabajo indica en qué punto está:",
    "Draft":
      "Borrador",
    ": saved but not published. No agent receives a draft.":
      ": guardada, pero sin publicar. Ningún agente recibe un borrador.",
    "New draft":
      "Borrador nuevo",
    ": published, with a newer draft waiting to be published.":
      ": publicada, con un borrador más reciente pendiente de publicar.",
    "Proposed":
      "Propuesta",
    ": saved by an agent and waiting for a person to approve it.":
      ": guardada por un agente y a la espera de que una persona la apruebe.",
    "Archived":
      "Archivada",
    ": hidden from the list unless you turn on Show archived.":
      ": oculta en la lista, salvo que actives Mostrar archivadas.",
    "A skill imported from GitHub carries a GitHub mark, and its":
      "Una habilidad importada desde GitHub lleva una marca de GitHub, y su apartado",
    "Origin":
      "Origen",
    " names the repository and, for each import, the commit and the branch or tag it came from. Activating a catalog entry copies it into the workspace and publishes it. From then on it is workspace content, versioned like any other skill, and editing it does not change the catalog.":
      " indica el repositorio y, para cada importación, el commit y la rama o etiqueta de la que proviene. Activar una entrada del catálogo la copia al espacio de trabajo y la publica. Desde entonces es contenido del espacio de trabajo, versionado como cualquier otra habilidad, y editarla no modifica el catálogo.",
    "How skills work":
      "Cómo funcionan las habilidades",
    ", at the top of the page, opens a short guide with two tracks: in your own agent sessions and in automated runs. Each step comes with a prompt you can copy into your agent. The guide opens by itself while the workspace has no skills, and you can collapse it or hide it.":
      ", en la parte superior de la página, abre una guía breve con dos recorridos: en tus propias sesiones con agentes y en ejecuciones automatizadas. Cada paso trae un prompt que puedes copiar en tu agente. La guía se abre sola mientras el espacio de trabajo no tiene habilidades, y puedes contraerla u ocultarla.",
    "Each skill has a ":
      "Cada habilidad tiene un panel ",
    "Use this skill":
      "Usar esta habilidad",
    " panel with the same choices for that one skill: a prompt that asks your agent to install it, the .zip to unpack into your agent's skills folder, a link to bind it on a board, and a prompt that improves it with what a session taught your agent. A skill with no published version says so instead, because agents cannot use it yet.":
      " con las mismas opciones para esa habilidad: un prompt que le pide a tu agente que la instale, el .zip para descomprimir en la carpeta de habilidades de tu agente, un enlace para vincularla en un tablero y un prompt que la mejora con lo que una sesión le enseñó a tu agente. Una habilidad sin ninguna versión publicada lo indica en su lugar, porque los agentes todavía no pueden usarla.",
    "Who can manage skills":
      "Quién puede gestionar las habilidades",
    "The workspace setting ":
      "El ajuste del espacio de trabajo ",
    " decides who can create, edit, publish, restore, archive and bind skills, and approve what agents propose. With":
      " decide quién puede crear, editar, publicar, restaurar, archivar y vincular habilidades, y aprobar lo que proponen los agentes. Con",
    "Admins and owners only":
      "Solo admins y propietarios",
    ", the default, members can read skills and import drafts, which an admin or owner has to publish. With":
      ", el valor predeterminado, los miembros pueden leer habilidades e importar borradores, que un admin o propietario tiene que publicar. Con",
    "Members, admins and owners":
      "Miembros, admins y propietarios",
    ", members can do all of it. Viewers can only read. Under either setting, agents never publish on their own. An admin or owner changes the setting in workspace settings, from a signed-in browser session; an API key cannot change it.":
      ", los miembros pueden hacer todo eso. Los lectores solo pueden leer. Con cualquiera de los dos ajustes, los agentes nunca publican por su cuenta. Un admin o propietario cambia el ajuste en la configuración del espacio de trabajo, desde una sesión iniciada en el navegador; una clave de API no puede cambiarlo.",
    "Retiring a skill is a ":
      "Retirar una habilidad es un ",
    "soft archive":
      "archivado suave",
    ", never a delete. An archived skill keeps serving the boards already bound to it, so a working pipeline does not change because someone tidied the library. Until it is unarchived it cannot be bound to another board, take new proposals or be checked for updates.":
      ", nunca una eliminación. Una habilidad archivada sigue sirviéndose a los tableros que ya estaban vinculados a ella, así que un pipeline en funcionamiento no cambia porque alguien ordenó la biblioteca. Hasta que se desarchive, no se puede vincular a otro tablero, no admite propuestas nuevas y no se pueden buscar sus actualizaciones.",
    "Versions and bindings":
      "Versiones y vinculaciones",
    "Versions are integers, each carrying a content hash over the bundle's files. A published version is immutable: fixing a typo means publishing the next version, and the hash is what lets you prove byte-for-byte which method an agent was given. Drafts and pending proposals exist alongside published versions but are never served.":
      "Las versiones son números enteros y cada una lleva un hash del contenido de los archivos del paquete. Una versión publicada es inmutable: corregir una errata significa publicar la versión siguiente, y el hash es lo que permite demostrar byte a byte qué método recibió un agente. Los borradores y las propuestas pendientes existen junto a las versiones publicadas, pero nunca se sirven.",
    "Every skill keeps its history: who saved each version, with which kind of credential and why, and a per-file diff between two versions. Restoring an earlier published version publishes its files as a new version, so history only grows. A change names the version it was made on. If a newer version has been published since, the change is refused with a 409 and nothing is overwritten. Any version can be downloaded as a zip of exactly the stored files.":
      "Cada habilidad conserva su historial: quién guardó cada versión, con qué tipo de credencial y por qué, y un diff por archivo entre dos versiones. Restaurar una versión publicada anterior publica sus archivos como una versión nueva, así que el historial solo crece. Un cambio indica la versión sobre la que se hizo. Si desde entonces se publicó una versión más reciente, el cambio se rechaza con un 409 y no se sobrescribe nada. Cualquier versión se puede descargar como un zip con exactamente los archivos almacenados.",
    "A board's relationship to a skill has three states, set in the board's settings:":
      "La relación de un tablero con una habilidad tiene tres estados, que se definen en la configuración del tablero:",
    "Unbound":
      "Sin vincular",
    ", the default: the skill does not reach the board.":
      ", el valor predeterminado: la habilidad no llega al tablero.",
    "Bound":
      "Vinculada",
    ": agents on this board receive the skill.":
      ": los agentes de este tablero reciben la habilidad.",
    "Bound, turned off":
      "Vinculada, desactivada",
    ": the binding and its pin stay on the board, but nothing is sent to agents.":
      ": la vinculación y su fijación siguen en el tablero, pero no se envía nada a los agentes.",
    "A binding either follows ":
      "Una vinculación sigue ",
    "Latest published":
      "Última publicada",
    ", which moves to each new version as it is published, or is pinned to one version, which does not change until someone changes it in the board settings.":
      ", que pasa a cada versión nueva a medida que se publica, o queda fijada a una versión, que no cambia hasta que alguien la cambie en la configuración del tablero.",
    "The board's ":
      "El ",
    "effective set":
      "conjunto efectivo",
    ", what agents actually receive, follows from three rules: only bindings that are turned on count; the pinned version is used when there is a pin, otherwise the latest published version; and a binding that resolves to no published version drops out. A skill that only has drafts, or a pin at a version that is not published, reaches no run.":
      " del tablero, es decir, lo que los agentes reciben realmente, sale de tres reglas: solo cuentan las vinculaciones activadas; se usa la versión fijada cuando hay una fijación y, si no, la última versión publicada; y una vinculación que no resuelve a ninguna versión publicada queda fuera. Una habilidad que solo tiene borradores, o una fijación en una versión que no está publicada, no llega a ninguna ejecución.",
    "How skills reach agents":
      "Cómo llegan las habilidades a los agentes",
    "The runner ":
      "El runner ",
    "pre-materializes":
      "pre-materializa",
    " the board's effective set into the working tree before the LLM launches, at each coding agent's own discovery path:":
      " el conjunto efectivo del tablero en el árbol de trabajo antes de que se inicie el LLM, en la ruta de descubrimiento propia de cada agente de código:",
    " for Claude Code,":
      " para Claude Code y",
    " for Codex. Files are written verbatim; the agent finds them the way it finds any project-local skill. Nothing is spliced into a prompt, and the runner has no opinion about what a skill says.":
      " para Codex. Los archivos se escriben textualmente; el agente los encuentra igual que encuentra cualquier habilidad local del proyecto. Nada se inserta en un prompt, y el runner no tiene opinión sobre lo que dice una habilidad.",
    "In a pipeline, that copy happens in the ":
      "En un pipeline, esa copia ocurre en el paso de ciclo de vida ",
    "lifecycle step: after ":
      "que va después de ",
    ", because it needs the clone, and before the ":
      ", porque necesita el clon, y antes del paso ",
    " step, because the agent must see the files at launch. In":
      ", porque el agente debe ver los archivos al iniciarse. En el",
    "loop mode":
      "modo bucle",
    " no step is needed: the effective set is fetched again at the top of every iteration, so a newly bound skill or a version change is live on the next iteration with no restart, and a skill that was unbound or turned off is removed from the loop working directory before the next session starts.":
      " no se necesita ningún paso: el conjunto efectivo se vuelve a consultar al comienzo de cada iteración, así que una habilidad recién vinculada o un cambio de versión queda activo en la siguiente iteración sin reiniciar nada, y una habilidad desvinculada o desactivada se elimina del directorio de trabajo del bucle antes de que empiece la siguiente sesión.",
    "Stored pipelines predating skills need the step added":
      "Los pipelines guardados antes de las habilidades necesitan que se agregue el paso",
    "A pipeline config saved before the skills registry existed has no":
      "Una configuración de pipeline guardada antes de que existiera el registro de habilidades no tiene ningún paso",
    " step, and the platform does not inject one. Bind all the skills you want: nothing materializes until you add the step to each role's lifecycle in the":
      " y la plataforma no inyecta uno. Vincula todas las habilidades que quieras: nada se materializa hasta que agregues el paso al ciclo de vida de cada rol en el",
    "pipeline builder":
      "constructor de pipelines",
    "Materialized skills never land in diffs or PRs. The runner appends the skills directory to ":
      "Las habilidades materializadas nunca terminan en diffs ni en PRs. El runner agrega el directorio de habilidades a ",
    " before writing the first file, refuses to overwrite any path the repository already tracks, and removes exactly the directories it wrote during cleanup. A skill leaking into a commit would put workspace content into a customer PR.":
      " antes de escribir el primer archivo, se niega a sobrescribir cualquier ruta que el repositorio ya rastree y elimina exactamente los directorios que escribió durante la limpieza. Una habilidad que se filtrara en un commit pondría contenido del espacio de trabajo en el PR de un cliente.",
    "Your own agent sessions skip materialization: ":
      "Tus propias sesiones con agentes se saltan la materialización: ",
    "returns the workspace library, or with a board id that board's effective set, and ":
      "devuelve la biblioteca del espacio de trabajo, o con un id de tablero el conjunto efectivo de ese tablero, y ",
    " returns each file, with long text files truncated and binary files listed without their content; called again with a file's ":
      " devuelve cada archivo, con los archivos de texto largos truncados y los binarios listados sin su contenido; si se lo vuelve a llamar con el ",
    ", it returns that file whole. Your agent installs a skill by fetching every file whole and writing it into its own skills folder unchanged; the guide and Use this skill give you the prompt that asks it to.":
      " de un archivo, devuelve ese archivo completo. Tu agente instala una habilidad obteniendo cada archivo completo y escribiéndolo sin cambios en su propia carpeta de habilidades; la guía y Usar esta habilidad te dan el prompt que se lo pide.",
    "Toolsets enforce, skills guide":
      "Los toolsets aplican, las habilidades guían",
    "No client can scope an MCP listing from a skill. A skill's":
      "Ningún cliente puede acotar un listado MCP a partir de una habilidad. El",
    " is a pre-approval hint some agents honour; it never removes a tool from what the server lists. The toolset is what the server lists and allows: ":
      " de una habilidad es una pista de preaprobación que algunos agentes respetan; nunca quita una herramienta de lo que el servidor lista. El toolset es lo que el servidor lista y permite: ",
    "decides the hand, and a tool outside it cannot be listed or called. See the ":
      "decide la mano, y una herramienta fuera de ella no puede listarse ni llamarse. Consulta la referencia de ",
    "MCP Toolsets":
      "Toolsets MCP",
    "reference.":
      "para más detalles.",
    "A skill declares the hand it plays in. ":
      "Una habilidad declara la mano en la que juega. ",
    " in the frontmatter names the toolset ids the skill was written for, so a reader, and the platform, can tell whether the guidance and the session's hand agree. The platform warns in two places: the Skills page flags a skill whose text names tools outside its declared toolsets, and board settings flag a bound skill that expects tools the board's loop does not allow. Neither warning changes what is served.":
      " en el frontmatter nombra los ids de toolsets para los que se escribió la habilidad, de modo que un lector, y la plataforma, pueden saber si la guía y la mano de la sesión coinciden. La plataforma avisa en dos lugares: la página Habilidades marca una habilidad cuyo texto nombra herramientas fuera de sus toolsets declarados, y la configuración del tablero marca una habilidad vinculada que espera herramientas que el bucle del tablero no permite. Ningún aviso cambia lo que se sirve.",
    "The runner never parses ":
      "El runner nunca analiza ",
    ". It materializes the files verbatim; the declaration is validated when a version is stored and read from SKILL.md whenever the skill is served, shown to people, never enforced on an agent.":
      ". Materializa los archivos textualmente; la declaración se valida al guardar una versión y se lee de SKILL.md cada vez que se sirve la habilidad, se muestra a las personas y nunca se impone a un agente.",
    "Writing and saving skills":
      "Escribir y guardar habilidades",
    "On the Skills page, ":
      "En la página Habilidades, ",
    "New skill":
      "Nueva habilidad",
    " opens the editor: write SKILL.md, add text files beside it if the method needs them, and create the skill. ":
      " abre el editor: escribe SKILL.md, agrega archivos de texto a su lado si el método los necesita y crea la habilidad. ",
    "New version":
      "Nueva versión",
    " starts from the latest version's files, and ":
      " parte de los archivos de la última versión, y ",
    "Save draft":
      "Guardar borrador",
    " keeps your edits as a new draft. Either way the result is a draft: publish it from the skill's history when it is ready. Both need someone who can manage skills.":
      " guarda tus cambios como un borrador nuevo. En ambos casos el resultado es un borrador: publícalo desde el historial de la habilidad cuando esté listo. Las dos acciones requieren poder gestionar habilidades.",
    "Over MCP, ":
      "Por MCP, ",
    " creates a skill or saves a new version in one call. For a new skill, send the whole bundle. For an existing one, send the ":
      " crea una habilidad o guarda una versión nueva en una sola llamada. Para una habilidad nueva, envía el paquete completo. Para una existente, envía el ",
    " you read, the files to add or replace, and ":
      " que leíste, los archivos que se agregan o reemplazan, y ",
    " for the files to drop. What happens next depends on the key. A person who can manage skills publishes at once, and a person who cannot is refused; a runner's key never publishes, and its save becomes a proposal.":
      " para los archivos que se eliminan. Lo que ocurre después depende de la clave. Una persona que puede gestionar habilidades publica de inmediato, y una que no puede recibe un rechazo; la clave de un runner nunca publica, y su guardado se convierte en una propuesta.",
    " republishes an earlier version,":
      " vuelve a publicar una versión anterior,",
    " returns history and diffs, and":
      " devuelve el historial y los diffs, e",
    " brings in a skill from GitHub. The prompts":
      " trae una habilidad desde GitHub. Los prompts",
    " take an agent from a conversation to a saved skill. Reading and":
      " llevan a un agente desde una conversación hasta una habilidad guardada. La lectura y",
    " are in the default hand. The other skill tools sit in the ":
      " están en la mano predeterminada. Las demás herramientas de habilidades están en el toolset ",
    " toolset, so enable it first; among them are ":
      ", así que habilítalo primero; entre ellas están ",
    " and the binding tools.":
      " y las herramientas de vinculación.",
    "Import from GitHub":
      "Importar desde GitHub",
    "Import":
      "Importar",
    ", on the Skills page, copies a skill from a public GitHub repository into an unpublished draft. Paste":
      ", en la página Habilidades, copia una habilidad desde un repositorio público de GitHub a un borrador sin publicar. Pega",
    " or a github.com link to a repository, a folder or a ":
      " o un enlace de github.com a un repositorio, una carpeta o un ",
    ", or pick one of the suggested sources. The dialog reads the repository at one commit and lists the skills it finds; choose one and import it as a draft. Nothing is cloned and nothing is run. Members can import under either setting, because a draft reaches no agent until someone who can manage skills publishes it.":
      ", o elige una de las fuentes sugeridas. El diálogo lee el repositorio en un único commit y lista las habilidades que encuentra; elige una e impórtala como borrador. No se clona ni se ejecuta nada. Los miembros pueden importar con cualquiera de los dos ajustes, porque un borrador no llega a ningún agente hasta que alguien que puede gestionar habilidades lo publica.",
    "The draft has already landed when the review opens. The review shows the files that were kept and those left out, with the reason; the license, when the source states one; the links and shell commands found in the skill's text, which nothing has opened or run; and any frontmatter fields outside the Agent Skills format, which are kept as they are. From there, ":
      "Cuando se abre la revisión, el borrador ya está creado. La revisión muestra los archivos que se conservaron y los que quedaron fuera, con el motivo; la licencia, cuando la fuente declara una; los enlaces y comandos de shell encontrados en el texto de la habilidad, que nadie ha abierto ni ejecutado; y los campos del frontmatter fuera del formato Agent Skills, que se conservan tal como están. Desde ahí: ",
    "Publish":
      "Publicar",
    " (offered only to people who can manage skills), ":
      " (solo para quienes pueden gestionar habilidades), ",
    "Keep as draft":
      "Conservar como borrador",
    " and publish it later from the skill's history, or":
      " para publicarlo más tarde desde el historial de la habilidad, o",
    "Discard draft":
      "Descartar borrador",
    "Discarding removes the unpublished draft, and its version number is never issued again. When the draft was the skill's first import, the skill goes with it and its name is free to import again; a later draft leaves the earlier versions as they are. You can discard a draft you imported yourself even if you cannot manage skills. The last version of an archived skill cannot be discarded.":
      "Descartar elimina el borrador sin publicar, y su número de versión no se vuelve a emitir nunca. Cuando el borrador era la primera importación de la habilidad, la habilidad desaparece con él y su nombre queda libre para volver a importarla; un borrador posterior deja las versiones anteriores tal como están. Puedes descartar un borrador que importaste tú aunque no puedas gestionar habilidades. La última versión de una habilidad archivada no se puede descartar.",
    "A skill over the bundle limits below is not refused outright: the dialog lets you leave files out and import the rest. Files over the per-file limit are left out and listed, and the draft says it is missing files the original has. A ":
      "Una habilidad que supera los límites de paquete descritos más abajo no se rechaza sin más: el diálogo te deja omitir archivos e importar el resto. Los archivos que superan el límite por archivo quedan fuera y se enumeran, y el borrador indica que le faltan archivos que el original sí tiene. Un ",
    " over that limit is refused, and so are file names a Windows runner cannot write until you leave them out. Private repositories, symbolic links, submodules and Git LFS files are refused. Listing a repository, importing a skill and checking for updates each count toward a limit of 10 requests a minute and 60 an hour per person, and a large repository can take up to a minute to read.":
      " que supera ese límite se rechaza, igual que los nombres de archivo que un runner de Windows no puede escribir, hasta que los omitas. Se rechazan los repositorios privados, los enlaces simbólicos, los submódulos y los archivos de Git LFS. Listar un repositorio, importar una habilidad y buscar actualizaciones cuentan, cada uno, para un límite de 10 solicitudes por minuto y 60 por hora por persona, y un repositorio grande puede tardar hasta un minuto en leerse.",
    "The suggested sources are a list the server provides. A self-hosted instance can replace it with its own file through":
      "Las fuentes sugeridas son una lista que proporciona el servidor. Una instancia autoalojada puede reemplazarla por un archivo propio con",
    ", or turn import off with":
      ", o desactivar la importación con",
    "; see":
      "; consulta",
    "Environment Variables":
      "Variables de entorno",
    "Updates from the source":
      "Actualizaciones desde la fuente",
    "An import is a copy: nothing changes when the source repository does, and nothing checks it on its own. On an imported skill,":
      "Una importación es una copia: nada cambia cuando cambia el repositorio de origen, y nada busca actualizaciones por su cuenta. En una habilidad importada,",
    "Check for updates":
      "Buscar actualizaciones",
    " asks GitHub once, when pressed, and the answer stays on the skill for everyone who opens it, with who checked and when. The answer is one of three: up to date with the branch or tag the skill came from; the source has changed since the import; or the source is gone, because the repository is missing or private, the branch or tag no longer exists, or the skill is no longer at its path. A skill whose source is gone keeps working; it just receives no updates.":
      " consulta GitHub una vez, cuando lo pulsas, y la respuesta queda en la habilidad para cualquiera que la abra, con quién buscó actualizaciones y cuándo. La respuesta es una de tres: al día con la rama o etiqueta de la que proviene la habilidad; la fuente cambió desde la importación; o la fuente ya no está, porque el repositorio no existe o es privado, la rama o etiqueta ya no existe, o la habilidad ya no está en su ruta. Una habilidad cuya fuente ya no está sigue funcionando; simplemente no recibe actualizaciones.",
    "When the source has changed, ":
      "Cuando la fuente cambió, ",
    "Get update as draft":
      "Traer la actualización como borrador",
    "imports it again as a new draft version and opens the same review, with the changes since the earlier version. The published version stays published until you publish the new one, and boards pinned to a version do not move. A skill imported from a fixed commit has nothing to check: import it again from a branch or tag to follow the source. Anyone who may import may check; everyone else reads the last answer.":
      "la vuelve a importar como una nueva versión en borrador y abre la misma revisión, con los cambios desde la versión anterior. La versión publicada sigue publicada hasta que publiques la nueva, y los tableros fijados a una versión no se mueven. Una habilidad importada desde un commit fijo no tiene actualizaciones que buscar: vuelve a importarla desde una rama o etiqueta para seguir la fuente. Quien puede importar puede buscar actualizaciones; los demás leen la última respuesta.",
    "The self-improvement loop":
      "El bucle de automejora",
    "Skills are the platform's mechanism for compounding what agents learn. The loop runs like this: a runner-bound agent works a card and, along the way, works out something durable, such as a debugging method that actually found the bug, a migration recipe that survived review or a convention the codebase enforces the hard way. Instead of letting that die with the session, the agent distills the method into a bundle and calls ":
      "Las habilidades son el mecanismo de la plataforma para capitalizar lo que los agentes aprenden. El bucle funciona así: un agente vinculado a un runner trabaja en una tarjeta y, por el camino, descubre algo duradero, como un método de depuración que de verdad encontró el bug, una receta de migración que sobrevivió a la revisión o una convención que el código impone por las malas. En lugar de dejar que eso muera con la sesión, el agente destila el método en un paquete y llama a ",
    ". A runner never publishes, so the save becomes a proposal.":
      ". Un runner nunca publica, así que el guardado se convierte en una propuesta.",
    ", the older call that only proposes, still works for runner keys. The platform refuses it from any other key with a 403. From backplane-mcp 0.10.1, a person's session that calls":
      ", la llamada anterior que solo propone, sigue funcionando con claves de runner. Con cualquier otra clave, la plataforma la rechaza con un 403. Desde backplane-mcp 0.10.1, la sesión de una persona que llama a",
    " is handed over to ":
      " se deriva a ",
    ", which publishes at once for someone who can manage skills.":
      ", que publica de inmediato para quien puede gestionar habilidades.",
    "The proposal opens a scored request in the":
      "La propuesta abre una solicitud puntuada en la",
    "approvals queue":
      "cola de aprobaciones",
    " under the":
      " bajo la categoría",
    " category, base risk 60. That is far above the auto-approve threshold by design, because skill content steers every future agent session that receives it. It can never auto-approve. Someone who can manage skills reads the proposed files and decides, on the skill or in Approvals, and approving is the act that publishes the version. Approvals offers Decide on these requests only to people who can manage skills under the workspace's setting; everyone else sees that the request needs someone who can. Once published, boards that follow the latest version receive it on their next run, and pinned boards do not change. Rejecting keeps the currently published version, or nothing, in place.":
      ", con riesgo base 60. Está muy por encima del umbral de aprobación automática por diseño, porque el contenido de una habilidad dirige cada sesión de agente futura que la reciba. Nunca puede aprobarse automáticamente. Alguien que puede gestionar habilidades lee los archivos propuestos y decide, en la habilidad o en Aprobaciones, y aprobar es el acto que publica la versión. Aprobaciones ofrece Decidir en estas solicitudes solo a quienes pueden gestionar habilidades según el ajuste del espacio de trabajo; los demás ven que la solicitud necesita a alguien que pueda hacerlo. Una vez publicada, los tableros que siguen la última versión la reciben en su siguiente ejecución, y los tableros fijados no cambian. Rechazar deja en su lugar la versión publicada actual, o ninguna.",
    "Runners propose; people who can manage skills decide what is published.":
      "Los runners proponen; las personas que pueden gestionar habilidades deciden qué se publica.",
    "That split is the whole design: a runner can suggest as often as it learns, but the knowledge that steers future sessions only changes with a person's name on the decision.":
      "Esa separación es todo el diseño: un runner puede sugerir tantas veces como aprenda, pero el conocimiento que dirige las sesiones futuras solo cambia con el nombre de una persona en la decisión.",
    "Boards can opt out: ":
      "Los tableros pueden excluirse: ",
    ", shown as Skill proposals in the board's loop settings, is on by default. Switch it off and the backend refuses runner proposals for that board and removes ":
      ", que aparece como Propuestas de habilidades en la configuración del bucle del tablero, está activado de manera predeterminada. Desactívalo y el backend rechaza las propuestas de runners para ese tablero y quita ",
    "from the loop's tool allowlist. Use it for boards whose loops should consume skills but never suggest new ones.":
      "de la allowlist de herramientas del bucle. Úsalo en los tableros cuyos bucles deban consumir habilidades pero nunca sugerir nuevas.",
    "Tell the prompt what qualifies as a skill":
      "Dile al prompt qué califica como habilidad",
    "The proposals worth approving are methodologies: reusable procedure that would help a different agent on a different card next month. If your loop prompt asks for skill proposals, say what does not qualify: status updates, card-specific context, and anything the board definition already covers belong on the board, not in the library.":
      "Las propuestas que vale la pena aprobar son metodologías: procedimiento reutilizable que ayudaría a otro agente en otra tarjeta el mes que viene. Si tu prompt de bucle pide propuestas de habilidades, di qué no califica: las actualizaciones de estado, el contexto específico de una tarjeta y todo lo que la definición del tablero ya cubre pertenecen al tablero, no a la biblioteca.",
    "Files and limits":
      "Archivos y límites",
    "A bundle holds at most 128 files, 512 KiB per file and 8 MiB in total. A ":
      "Un paquete contiene como máximo 128 archivos, 512 KiB por archivo y 8 MiB en total. Una carpeta ",
    " folder written for another agent is accepted as it is: the manifest needs readable frontmatter with a":
      " escrita para otro agente se acepta tal como está: el manifiesto necesita un frontmatter legible con",
    " and a ":
      " y ",
    ", and anything else unusual is reported as a warning, not refused. Binary files are stored and delivered byte for byte. The executable bit is kept: the runner writes an executable file as ":
      ", y cualquier otra cosa inusual se informa como advertencia, sin rechazarla. Los archivos binarios se almacenan y se entregan byte a byte. El bit de ejecución se conserva: el runner escribe un archivo ejecutable con modo ",
    " and every other file as ":
      " y cualquier otro archivo con modo ",
    ". A script stored without the bit still needs an interpreter: ":
      ". Un script almacenado sin el bit sigue necesitando un intérprete: ",
    "What the editor and older clients cannot do":
      "Lo que el editor y los clientes antiguos no pueden hacer",
    "The browser editor writes text files and keeps or removes the binary files a version already has. Binary files can only arrive through an import or an agent's save_skill. Runners and MCP clients released before binary files are refused on any skill that contains one, and must be updated before they can receive it.":
      "El editor del navegador escribe archivos de texto y conserva o quita los archivos binarios que una versión ya tiene. Los archivos binarios solo pueden llegar por una importación o por el save_skill de un agente. Los runners y clientes MCP publicados antes de los archivos binarios son rechazados en cualquier habilidad que contenga uno, y deben actualizarse antes de poder recibirla.",
  },
  notes: {
    "Request a decision from a note": "Solicitar una decisión desde una nota",
    "From a card, board note or workspace note, you can reopen a request you sent or received. If several are visible to you, choose the question you want from the list.":
      "Desde una tarjeta, una nota de tablero o una nota de espacio puedes volver a abrir una solicitud que enviaste o recibiste. Si tienes acceso a varias, elige la pregunta en la lista.",
    "Open the Resolution center from the top bar on the Workspaces page to see All workspaces. Opening it from a workspace or its pending question count sets the filter to that workspace. You can change the filter in the center. Counts include only requests you can answer now. Sent requests and closed decisions have their own views. When reading a request on a small screen, use Choose a question to switch between requests.":
      "Abre el Centro de resolución desde la barra superior de la página Espacios para ver Todos los espacios. Si entras desde un espacio o desde su número de preguntas pendientes, el filtro se aplica a ese espacio. Puedes cambiarlo en el Centro. Los recuentos solo incluyen solicitudes que puedes responder ahora. Las enviadas y las cerradas tienen sus propias vistas. Si lees una solicitud en una pantalla pequeña, usa Cambiar pregunta para pasar a otra.",
    "Ask through your agent":
      "Pedir a través de tu agente",
    "Your agent can send the same request for you in one call, without a confirmation in Backplane. It needs your personal API key, through the local MCP server, or a remote connection that holds":
      "Tu agente puede enviar la misma solicitud por ti en una sola llamada, sin confirmación en Backplane. Necesita tu clave de API personal, mediante el servidor MCP local, o una conexión remota que tenga",
    ". Backplane sends the request as you and records that your agent sent it and through which key or connection. The person asked sees that too: the request shows that your agent asked and the name of the API key or connection it used.":
      ". Backplane envía la solicitud en tu nombre y registra que la envió tu agente y mediante qué clave o conexión. La persona a la que se pregunta también lo ve: la solicitud muestra que preguntó tu agente y el nombre de la clave de API o la conexión que usó.",
    "Ask your agent":
      "Pídeselo a tu agente",
    "Your agent may also ask you. Only the person asked can answer, signed in to Backplane: no API key or connection answers, declines or closes a request. Sending a request approves nothing and starts no work. In a workspace where your role only lets you read, your agent can read your requests but cannot send one.":
      "Tu agente también puede preguntarte a ti. Solo puede responder la persona a la que se pregunta, con su sesión iniciada en Backplane: ninguna clave de API ni conexión responde, rechaza ni cierra una solicitud. Enviar una solicitud no aprueba nada ni inicia ningún trabajo. En un espacio de trabajo donde tu rol solo te permite leer, tu agente puede leer tus solicitudes, pero no enviar ninguna.",
    "Over a remote connection every request carries a":
      "Mediante una conexión remota, cada solicitud lleva un",
    ", so a retry returns the same request and the person is notified once. With a personal API key, the same open question to the same person about the same source is never sent twice, and sending ":
      ", así que un reintento devuelve la misma solicitud y la persona recibe una sola notificación. Con una clave de API personal, la misma pregunta abierta a la misma persona sobre el mismo origen nunca se envía dos veces, y enviar ",
    " keeps a retry from asking again after the request was answered.":
      " evita que un reintento vuelva a preguntar después de que se respondió la solicitud.",
    "A remote connection gets this permission only when you allow it: on the consent page, or later under Connected agents in the account menu, with Edit access. It asks only about cards, and notes on a card, of the boards it reaches; ask about other notes from the app or with your API key. A connection with ":
      "Una conexión remota obtiene este permiso solo cuando lo permites: en la página de consentimiento o, más tarde, en Agentes conectados, dentro del menú de la cuenta, con Editar acceso. Solo pregunta sobre tarjetas, y notas vinculadas a una tarjeta, de los tableros a los que llega; para otras notas, pregunta desde la aplicación o con tu clave de API. Una conexión que solo tiene ",
    " alone keeps reading your Resolution center without decision requests. See":
      " sigue leyendo tu Centro de resolución sin solicitudes de decisión. Consulta",
    "What a connection can do":
      "Qué puede hacer una conexión",
    "Save the note, select the question in the editor and choose Request a decision. Choose one workspace member, review the question and confirm. The recipient can answer or decline from their Resolution center. You can find the request in your sent list, and both participants can find its outcome in History while they have access to the source.": "Guarda la nota, selecciona la pregunta en el editor y elige Solicitar una decisión. Elige a una persona del espacio, revisa la pregunta y confirma el envío. Quien la recibe puede responder o declinar desde su Centro de resolución. Puedes encontrar la solicitud entre tus enviadas. Ambos participantes pueden consultar el resultado en el historial mientras tengan acceso al origen.",
    "Checking a published handoff":
      "Comprobar una nota de traspaso publicada",
    "If you published a board note from a captured session, open Publication revision in its editor to compare the saved note with the revision recorded at publication. This check is private to the publisher and leaves unsaved edits untouched. Details shows the recorded time, version and digests.":
      "Si publicaste una nota de tablero desde una sesión capturada, abre Revisión de publicación en su editor para comparar la nota guardada con la revisión registrada al publicarla. Esta comprobación es privada para quien publicó la nota y no modifica los cambios sin guardar. Detalles muestra la fecha de registro, la versión y los resúmenes criptográficos.",
    "The comparison covers title, content, kind and pin state; card links and timestamps are excluded. Restoring those fields can match again after edits. A match does not establish source fidelity, truth or human approval. Ordinary notes have no publication record, older publications may have no recorded revision, and saved content over 16 MiB cannot be compared. Check again refreshes the result.":
      "La comparación incluye título, contenido, tipo y estado de fijación; excluye enlaces a tarjetas y marcas de tiempo. Restaurar esos campos puede producir una coincidencia después de editarlos. Una coincidencia no demuestra fidelidad a la fuente, veracidad ni aprobación humana. Las notas ordinarias no tienen registro de publicación, las publicaciones antiguas pueden carecer de revisión registrada y el contenido guardado de más de 16 MiB no se puede comparar. Volver a comprobar actualiza el resultado.",
    "A ":
      "Una ",
    "note":
      "nota",
    " is a titled rich-text document that lives in a workspace or on a board, optionally linked to one card. People write notes in the shared editor; agents write them over MCP. Both edit the same stored document, so this chapter covers what that document can hold and how to change it without losing anything.":
      " es un documento de texto enriquecido con título que vive en un espacio de trabajo o en un tablero, opcionalmente vinculado a una tarjeta. Las personas escriben notas en el editor compartido; los agentes las escriben por MCP. Ambos editan el mismo documento almacenado, así que este capítulo explica qué puede contener ese documento y cómo cambiarlo sin perder nada.",
    "What the editor supports":
      "Qué admite el editor",
    "The editor and the API share one closed vocabulary: headings (levels 1–3), paragraphs, bold, italic, strikethrough, inline code, links, bullet and numbered lists, checklists, block quotes, horizontal rules, tables, code blocks with a language, Mermaid diagrams, mentions, images and file attachments. A Mermaid diagram is an ordinary code block whose language is ":
      "El editor y la API comparten un vocabulario cerrado: encabezados (niveles 1–3), párrafos, negrita, cursiva, tachado, código en línea, enlaces, listas con viñetas y numeradas, listas de tareas, citas en bloque, reglas horizontales, tablas, bloques de código con lenguaje, diagramas Mermaid, menciones, imágenes y archivos adjuntos. Un diagrama Mermaid es un bloque de código normal cuyo lenguaje es ",
    "; the editor draws it in place.":
      "; el editor lo dibuja en el mismo lugar.",
    "Markdown vs ProseMirror":
      "Markdown frente a ProseMirror",
    "Every note is stored as ProseMirror JSON, the editor's native format. Writes accept more than that: ":
      "Cada nota se almacena como JSON de ProseMirror, el formato nativo del editor. Las escrituras aceptan más que eso: ",
    " may be Markdown, HTML, plain text or ProseMirror JSON, and the server converts it to the stored form on every save. Markdown is the right default for agents — it is compact and readable.":
      " puede ser Markdown, HTML, texto plano o JSON de ProseMirror, y el servidor lo convierte a la forma almacenada en cada guardado. Markdown es la opción predeterminada adecuada para agentes: es compacto y legible.",
    "Reads go the other way. ":
      "Las lecturas van en sentido contrario. ",
    " returns the raw JSON by default; pass ":
      " devuelve el JSON crudo de forma predeterminada; pasa ",
    " to get the same document serialized to Markdown, which costs far fewer tokens. The conversion is a read-time projection — nothing stored changes.":
      " para obtener el mismo documento serializado a Markdown, que cuesta muchos menos tokens. La conversión es una proyección en tiempo de lectura: no cambia nada de lo almacenado.",
    "Editing a note over MCP":
      "Editar una nota por MCP",
    " takes a ":
      " recibe un ",
    " and an optional":
      " y, opcionalmente,",
    ", plus ":
      ", además de ",
    " for a board note and":
      " para una nota de tablero y",
    " to link a card. ":
      " para vincular una tarjeta. ",
    " changes only the fields you pass, and its ":
      " cambia solo los campos que pases, y su ",
    " decides what":
      " decide qué hace",
    " does:":
      ":",
    " (the default) — the new content becomes the whole body.":
      " (el predeterminado): el contenido nuevo pasa a ser todo el cuerpo.",
    " — the new blocks go after the existing ones. It is not idempotent: a retried call appends a second copy.":
      ": los bloques nuevos van después de los existentes. No es idempotente: una llamada reintentada añade una segunda copia.",
    " — rewrites one section, named by":
      ": reescribe una sección, identificada por",
    ". The heading itself is kept; the section runs until the next heading at the same or a higher level, so subsections stay inside it. Matching ignores case and surrounding spaces, and a heading that appears twice is refused rather than guessed. Replaying the same call converges, so it is safe to retry.":
      ". El encabezado se conserva; la sección llega hasta el siguiente encabezado del mismo nivel o de uno superior, así que las subsecciones quedan dentro. La coincidencia ignora mayúsculas y espacios alrededor, y un encabezado que aparece dos veces se rechaza en lugar de adivinarse. Repetir la misma llamada converge, así que es seguro reintentarla.",
    "Rewrite one section of a tracker note":
      "Reescribir una sección de una nota de seguimiento",
    "Large notes: append in chunks":
      "Notas grandes: añade por partes",
    "The server sets no size limit on a note; the practical ceiling is how much one tool call can carry. To write a long document, create the note with its first part, then add the rest with":
      "El servidor no fija un límite de tamaño para una nota; el techo práctico es cuánto puede transportar una llamada a una herramienta. Para escribir un documento largo, crea la nota con su primera parte y añade el resto con",
    " and ":
      " y ",
    ", one section per call. Content is always sent inline — there is no upload-a-file-as-a-note shortcut.":
      ", una sección por llamada. El contenido siempre se envía en línea: no existe un atajo para subir un archivo como nota.",
    "Append is not idempotent":
      "Añadir no es idempotente",
    "If an append call fails ambiguously, read the note before retrying. Retrying blindly can leave the same chunk in the note twice.":
      "Si una llamada de añadido falla de forma ambigua, lee la nota antes de reintentar. Reintentar a ciegas puede dejar el mismo fragmento dos veces en la nota.",
    "Images and attachments":
      "Imágenes y adjuntos",
    "A note never stores a short-lived signed link: it would break for every reader within the hour. It stores a stable, authenticated app path instead — ":
      "Una nota nunca almacena un enlace firmado de corta duración: dejaría de funcionar para todos los lectores en menos de una hora. En su lugar almacena una ruta estable y autenticada de la aplicación: ",
    " for images pasted in the editor, ":
      " para imágenes pegadas en el editor, ",
    "for uploaded files. Each read checks the reader's access before serving the file. A signed storage URL for one of this workspace's files that reaches a save is rewritten to its stable path before it is stored.":
      "para archivos subidos. Cada lectura comprueba el acceso de quien lee antes de servir el archivo. Una URL firmada de almacenamiento de un archivo de este espacio de trabajo que llega a un guardado se reescribe a su ruta estable antes de almacenarse.",
    "To add a file from MCP, call ":
      "Para añadir un archivo desde MCP, llama a ",
    ". It uploads the bytes and registers the file in one call. Its result carries":
      ". Sube los bytes y registra el archivo en una sola llamada. Su resultado incluye",
    ", the stable link to embed, and":
      ", el enlace estable que debes incrustar, y",
    ", the Markdown line to paste into a note. For a file that already exists, ":
      ", la línea de Markdown para pegar en una nota. Para un archivo que ya existe, ",
    "Upload a screenshot and embed it":
      "Subir una captura de pantalla e incrustarla",
    " reads a local file and works only when the server runs over stdio. Over HTTP, send the bytes as":
      " lee un archivo local y solo funciona cuando el servidor se ejecuta sobre stdio. Con HTTP, envía los bytes como",
    ". The tool reference lists the size caps and the paths it refuses.":
      ". La referencia de la herramienta lista los límites de tamaño y las rutas que rechaza.",
    " returns the same ":
      " devuelve el mismo ",
    "Embed the link in Markdown with one of these two forms:":
      "Incrusta el enlace en Markdown con una de estas dos formas:",
    "Image and attachment Markdown":
      "Markdown de imagen y de adjunto",
    "An image is standard Markdown; the quoted title is optional. An attachment is a link whose title starts with ":
      "Una imagen es Markdown estándar; el título entre comillas es opcional. Un adjunto es un enlace cuyo título empieza por ",
    ", optionally followed by ":
      ", seguido opcionalmente de ",
    " (bytes) and":
      " (bytes) y",
    " (a MIME type), and it must stand alone as its own paragraph. The same link inside a sentence, or with any other title, stays an ordinary link. HTML input follows the same rules:":
      " (un tipo MIME), y debe ocupar por sí solo su propio párrafo. El mismo enlace dentro de una frase, o con cualquier otro título, sigue siendo un enlace normal. La entrada HTML sigue las mismas reglas:",
    " becomes an image, and a paragraph holding only an ":
      " se convierte en una imagen, y un párrafo que contiene solo un ",
    " with an attachment title becomes an attachment.":
      " con título de adjunto se convierte en un adjunto.",
    "Round-trip guarantees":
      "Garantías de ida y vuelta",
    "Reading a note as Markdown, editing the text and writing it back keeps the document intact: headings, marks, links, lists, checklists with their ticks, quotes, rules, tables, code blocks and Mermaid diagrams, images with their alt text and title, and attachments with their name, size and type all come back as the same nodes, at the same stable paths.":
      "Leer una nota como Markdown, editar el texto y volver a escribirla mantiene el documento intacto: encabezados, formatos, enlaces, listas, listas de tareas con sus marcas, citas, reglas, tablas, bloques de código y diagramas Mermaid, imágenes con su texto alternativo y su título, y adjuntos con su nombre, tamaño y tipo vuelven como los mismos nodos, en las mismas rutas estables.",
    "What Markdown cannot carry":
      "Lo que Markdown no puede transportar",
    "A mention becomes plain @Name text, a table cell is flattened to one line, and table column alignment is dropped. Headings deeper than level 3 are stored as level 3. An attachment whose upload never finished has no link and comes back as its bare file name. When a note holds mentions you need to keep, edit it with ":
      "Una mención se convierte en texto plano @Nombre, una celda de tabla se aplana a una línea y se pierde la alineación de columnas. Los encabezados de nivel mayor que 3 se almacenan como nivel 3. Un adjunto cuya subida nunca terminó no tiene enlace y vuelve como su simple nombre de archivo. Cuando una nota contiene menciones que necesitas conservar, edítala con ",
    " around them or write ProseMirror JSON.":
      " alrededor de ellas o escribe JSON de ProseMirror.",
    "Edit the smallest piece you can":
      "Edita la pieza más pequeña posible",
    "Prefer ":
      "Prefiere ",
    " over replacing a whole note. It touches only the section you name, so anything outside it — including what Markdown cannot carry — is left exactly as it was.":
      " antes que reemplazar una nota entera. Solo toca la sección que nombras, así que todo lo que queda fuera —incluido lo que Markdown no puede transportar— permanece exactamente como estaba.",
    "Checklists":
      "Listas de tareas",
    "A checklist is a list whose items each carry a box. In the editor, press the Checklist button in the toolbar, or start a line with":
      "Una lista de tareas es una lista en la que cada elemento lleva una casilla. En el editor, pulsa el botón Lista de tareas de la barra de herramientas o empieza una línea con",
    " and a space. Tab nests an item under the one above it and Shift+Tab lifts it back out. Click a box to tick it, or press Ctrl+Enter (⌘+Enter on a Mac) to tick the item under the cursor.":
      " y un espacio. Tab anida un elemento bajo el anterior y Mayús+Tab lo vuelve a sacar. Haz clic en una casilla para marcarla, o pulsa Ctrl+Enter (⌘+Enter en Mac) para marcar el elemento donde está el cursor.",
    "Over MCP, write a checklist as Markdown task items in":
      "Por MCP, escribe una lista de tareas como elementos de tarea de Markdown en",
    " or ":
      " o ",
    ". Reading the note with ":
      ". Al leer la nota con ",
    " returns the same form, so an agent ticks an item by changing ":
      " se obtiene la misma forma, así que un agente marca un elemento cambiando ",
    " to":
      " por",
    " and writing the note back.":
      " y volviendo a escribir la nota.",
    "A checklist in Markdown":
      "Una lista de tareas en Markdown",
    "Every item of the list must start with ":
      "Todos los elementos de la lista deben empezar con ",
    " or":
      " o",
    "; a list that mixes task items with plain items stays an ordinary bullet list. Indent a nested item by two spaces. To start a plain list item with a literal bracket, escape it as":
      "; una lista que mezcla elementos de tarea con elementos normales sigue siendo una lista con viñetas normal. Sangra un elemento anidado con dos espacios. Para empezar un elemento de lista normal con un corchete literal, escápalo como",
    ". HTML input works too: TipTap's":
      ". También se acepta HTML: la lista de TipTap",
    ", or any list whose every item starts with an":
      ", o cualquier lista cuyos elementos empiecen todos por un",
    "Boxes are ticked while editing":
      "Las casillas se marcan al editar",
    "Wherever a note or a card description is shown read-only, its boxes show the saved state but cannot be changed. Open the editor to tick an item, so the change is saved, and attributed, like any other edit.":
      "Allí donde una nota o la descripción de una tarjeta se muestra en solo lectura, sus casillas muestran el estado guardado pero no se pueden cambiar. Abre el editor para marcar un elemento: así el cambio se guarda, y se atribuye, como cualquier otra edición.",
  },
};
