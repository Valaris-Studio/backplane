// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export const ES_INSTALLING = {
  "install-with-docker-compose": {
    "The documented production core is three core containers: Postgres, the FastAPI backend, and the nginx frontend. The optional runner is a fourth service behind a Compose profile, but that profile is not part of the first successful platform boot.":
      "El núcleo de producción documentado consta de tres contenedores principales: Postgres, el backend FastAPI y el frontend nginx. El runner opcional es un cuarto servicio disponible mediante un perfil de Compose, pero ese perfil no forma parte del primer inicio correcto de la plataforma.",
    "What the default stack contains": "Qué contiene el stack predeterminado",
    "Postgres 16 stores boards, cards, users, executions, and events in the postgres-data named volume.":
      "Postgres 16 almacena tableros, tarjetas, usuarios, ejecuciones y eventos en el volumen con nombre postgres-data.",
    "The backend waits for Postgres, runs Alembic migrations, and then starts gunicorn. It has no host port.":
      "El backend espera a Postgres, ejecuta las migraciones de Alembic y después inicia gunicorn. No publica ningún puerto en el host.",
    "The frontend serves the SPA on the only published port and proxies /api and /ws to the backend.":
      "El frontend sirve la SPA en el único puerto publicado y redirige /api y /ws al backend.",
    "Uploaded resources use the backplane-storage volume when GCS_BUCKET is empty. runner-repos exists for the optional runner profile, not for the three-service core.":
      "Los recursos subidos usan el volumen backplane-storage cuando GCS_BUCKET está vacío. runner-repos existe para el perfil opcional del runner, no para el núcleo de tres servicios.",
    "The remote MCP, which lets people connect their own agent to this instance over HTTPS, is not part of the default stack. To switch it on, see":
      "El MCP remoto, que permite a cada persona conectar su propio agente a esta instancia mediante HTTPS, no forma parte del stack predeterminado. Para activarlo, consulta",
    "Enable the Remote MCP": "Activación del MCP remoto",
    "Before you start": "Antes de comenzar",
    "Use a recent Docker installation with the Compose v2 command, written as docker compose. The repository does not declare a tested minimum Docker version or RAM requirement, so verify capacity for your own host rather than treating an undocumented number as a guarantee.":
      "Usa una instalación reciente de Docker con el comando de Compose v2, escrito como docker compose. El repositorio no declara una versión mínima de Docker ni un requisito de RAM que hayan sido probados; verifica la capacidad de tu host en lugar de tratar una cifra no documentada como garantía.",
    "Create and review .env": "Crea y revisa .env",
    "Copy the tracked example, then replace the existing values in .env. Do not append duplicate keys: which duplicate wins depends on the parser and makes the resulting deployment hard to audit.":
      "Copia el ejemplo versionado y reemplaza los valores existentes en .env. No agregues claves duplicadas: cuál prevalece depende del parser y hace que el despliegue resultante sea difícil de auditar.",
    "Fetch the source and generate secrets": "Obtén el código fuente y genera secretos",
    "The minimum decisions for a local production boot are:":
      "Las decisiones mínimas para un inicio local de producción son:",
    "POSTGRES_PASSWORD is required. POSTGRES_USER and POSTGRES_DB both default to backplane.":
      "POSTGRES_PASSWORD es obligatoria. POSTGRES_USER y POSTGRES_DB usan backplane de forma predeterminada.",
    "OAUTH_STATE_SIGNING_KEY is required by docker-compose.prod.yml. The backend uses it for built-in local or OIDC login sessions and for OAuth and OIDC state.":
      "docker-compose.prod.yml exige OAUTH_STATE_SIGNING_KEY. El backend la usa para las sesiones del acceso local integrado u OIDC y para el estado de OAuth y OIDC.",
    "BACKPLANE_URL defaults to http://localhost:8080 and feeds the frontend, API, CORS, and callback URLs. BACKPLANE_HTTP_PORT defaults to 8080.":
      "BACKPLANE_URL usa http://localhost:8080 de forma predeterminada y alimenta las URLs del frontend, la API, CORS y los callbacks. BACKPLANE_HTTP_PORT usa 8080 de forma predeterminada.",
    "LOCAL_AUTH_ENABLED defaults to true. A fresh database presents the first-run administrator setup before the workspace picker. Configure OIDC, IAP, or trusted-proxy authentication before exposing the host beyond localhost.":
      "LOCAL_AUTH_ENABLED usa true de forma predeterminada. Una base de datos nueva muestra la configuración inicial del administrador antes del selector de espacios de trabajo. Configura OIDC, IAP o la autenticación mediante proxy de confianza antes de exponer el host fuera de localhost.",
    "The application services build from this checkout":
      "Los servicios de la aplicación se compilan desde este checkout",
    "docker-compose.prod.yml declares build contexts and pull_policy: build for backend and frontend. The repository explicitly says those two application images are not yet published, even though image names are present in the file. Your checkout is therefore the version you run; do not expect a tag change or docker compose pull to upgrade it.":
      "docker-compose.prod.yml declara contextos de compilación y pull_policy: build para el backend y el frontend. El repositorio indica expresamente que esas dos imágenes aún no están publicadas, aunque el archivo incluya nombres de imagen. Por tanto, el checkout define la versión que ejecutas; no esperes que un cambio de tag o docker compose pull la actualice.",
    "Build and start the platform": "Compila e inicia la plataforma",
    "Start and verify the core stack": "Inicia y verifica el stack principal",
    "A successful backend boot logs Running database migrations... and Starting production server.... The readiness request must return successfully; a zero exit code from Compose alone does not prove that the application is usable. Open http://localhost:8080, complete the first-run administrator setup, and then create or select a workspace.":
      "Un inicio correcto del backend registra Running database migrations... y Starting production server.... La solicitud de disponibilidad debe responder correctamente; un código de salida cero de Compose por sí solo no demuestra que la aplicación sea utilizable. Abre http://localhost:8080, completa la configuración inicial del administrador y después crea o selecciona un espacio de trabajo.",
    "Demo data is optional and requires an explicit account email:":
      "Los datos de demostración son opcionales y requieren indicar el correo de una cuenta:",
    "Optionally seed a demo workspace": "Opcional: carga un espacio de trabajo de demostración",
    "Only the frontend port is published": "Solo se publica el puerto del frontend",
    "Keep the backend and Postgres private on the Compose network. Every browser request should enter through nginx on the frontend. Publishing port 8000 creates a path around the intended front door and its authentication topology.":
      "Mantén privados el backend y Postgres dentro de la red de Compose. Todas las solicitudes del navegador deben entrar por nginx en el frontend. Publicar el puerto 8000 crea una ruta que evita la entrada prevista y su topología de autenticación.",
    "Never expose the development Compose stack": "Nunca expongas el stack de Compose de desarrollo",
    "docker-compose.yml is for local development and trusts X-User-Email as identity. Production self-hosting uses docker-compose.prod.yml, which sets ENV=production and refuses to start when every production authentication verifier is disabled.":
      "docker-compose.yml es para desarrollo local y confía en X-User-Email como identidad. El autoalojamiento de producción usa docker-compose.prod.yml, que define ENV=production y se niega a iniciar cuando todos los verificadores de autenticación de producción están deshabilitados.",
    "The bundled runner profile is not turnkey": "El perfil incluido del runner no está listo para usar",
    "The current runner profile mounts one YAML file at /etc/backplane/runner.yaml. The example YAML points to mcp-config.json, but Compose does not provide the second mount for that MCP file. As shipped, starting the profile can therefore leave the runner without its required MCP configuration. This limitation does not prevent the three core services from being installed and verified.":
      "El perfil actual del runner monta un archivo YAML en /etc/backplane/runner.yaml. El YAML de ejemplo apunta a mcp-config.json, pero Compose no proporciona el segundo montaje para ese archivo MCP. Por ello, tal como se distribuye, iniciar el perfil puede dejar al runner sin la configuración MCP obligatoria. Esta limitación no impide instalar y verificar los tres servicios principales.",
    "Register a runner in the UI and follow the two-file, explicit -config flow in the Registering a Runner and Your First Pipeline Run pages. Do not treat docker compose --profile runner up as a complete runner installation until your deployment supplies both files at matching in-container paths.":
      "Registra un runner en la interfaz y sigue el flujo explícito con -config y dos archivos de las páginas Registrar un runner y Tu primera ejecución de pipeline. No trates docker compose --profile runner up como una instalación completa del runner hasta que tu despliegue proporcione ambos archivos en rutas coherentes dentro del contenedor.",
    "Verify persisted behavior, not only health": "Verifica el comportamiento persistido, no solo el estado",
    "After the readiness check, create a workspace, board, and card, reload the page, and restart the three core services normally. Confirm the card still exists. That covers authentication, migrations, Postgres, nginx proxying, and basic persistence in one small smoke test.":
      "Después de comprobar la disponibilidad, crea un espacio de trabajo, un tablero y una tarjeta, recarga la página y reinicia normalmente los tres servicios principales. Confirma que la tarjeta siga existiendo. Esta prueba mínima cubre autenticación, migraciones, Postgres, el proxy de nginx y la persistencia básica.",
  },
  "securing-a-self-hosted-deployment": {
    "Backplane ships with built-in email and password login and built-in OIDC. It can also verify Google IAP assertions or trust an identity header from a proxy you operate. Choose one browser authentication topology, keep the backend private, and preserve its signing keys.":
      "Backplane incluye acceso integrado con correo y contraseña, además de OIDC integrado. También puede verificar aserciones de Google IAP o confiar en un encabezado de identidad enviado por un proxy bajo tu control. Elige una topología de autenticación para el navegador, mantén privado el backend y conserva sus claves de firma.",
    "How a request is authenticated": "Cómo se autentica una solicitud",
    "API bearer keys are checked first for runners and MCP clients. Browser users authenticate through a signed Backplane session created by local login or OIDC. Development identity, Google IAP, and trusted-proxy headers are then evaluated according to the configured environment. Local login and OIDC are login methods for the same session model, not competing per-request verifier tiers.":
      "Las API keys bearer se comprueban primero para runners y clientes MCP. Los usuarios del navegador se autentican mediante una sesión firmada de Backplane creada por el acceso local u OIDC. Después se evalúan la identidad de desarrollo, Google IAP y los encabezados de proxy de confianza según el entorno configurado. El acceso local y OIDC son métodos de inicio de sesión para el mismo modelo de sesión, no niveles verificadores que compitan en cada solicitud.",
    "See the internal API Authentication Modes reference for the current":
      "Consulta la referencia interna Modos de autenticación de la API para conocer los contratos actuales de",
    "local login": "acceso local",
    and: "y",
    "OIDC login": "acceso OIDC",
    "contracts.": ".",
    "Production fails closed when every verifier is disabled":
      "Producción falla de forma segura cuando todos los verificadores están deshabilitados",
    "With ENV=production, startup requires local login, OIDC, Google IAP, or trusted-proxy authentication. Local login or OIDC also requires OAUTH_STATE_SIGNING_KEY. If no production verifier is available, the backend exits instead of serving unauthenticated traffic.":
      "Con ENV=production, el inicio requiere acceso local, OIDC, Google IAP o autenticación mediante proxy de confianza. El acceso local u OIDC también requieren OAUTH_STATE_SIGNING_KEY. Si no hay ningún verificador de producción disponible, el backend termina en lugar de servir tráfico sin autenticar.",
    "Built-in local login": "Acceso local integrado",
    "LOCAL_AUTH_ENABLED=true is the default. A fresh database opens the first-run administrator setup, and later accounts are managed through the product. Login attempts are rate-limited and repeated failures can lock an account. Use a long random OAUTH_STATE_SIGNING_KEY and HTTPS before exposing this mode beyond localhost.":
      "LOCAL_AUTH_ENABLED=true es el valor predeterminado. Una base de datos nueva abre la configuración inicial del administrador y las cuentas posteriores se gestionan desde el producto. Los intentos de acceso tienen limitación de frecuencia y los fallos repetidos pueden bloquear una cuenta. Usa una OAUTH_STATE_SIGNING_KEY aleatoria y larga, además de HTTPS, antes de exponer este modo fuera de localhost.",
    "Built-in OIDC": "OIDC integrado",
    "OIDC is implemented today. Backplane discovers the issuer, uses the authorization-code flow with PKCE, validates the response, and mints its signed HTTP-only session cookie. A separate authentication proxy is not required for this mode.":
      "OIDC está implementado actualmente. Backplane descubre el emisor, usa el flujo de código de autorización con PKCE, valida la respuesta y emite su cookie de sesión firmada y solo HTTP. Este modo no requiere un proxy de autenticación independiente.",
    "Minimum built-in OIDC settings": "Configuración mínima del OIDC integrado",
    "The callback is built from API_URL and ends in /api/auth/oidc/callback. In the production Compose file, BACKPLANE_URL supplies API_URL, so the public URL and the provider's registered redirect must agree exactly.":
      "El callback se construye a partir de API_URL y termina en /api/auth/oidc/callback. En el archivo de Compose de producción, BACKPLANE_URL proporciona API_URL; por eso, la URL pública y la redirección registrada en el proveedor deben coincidir exactamente.",
    "Google IAP and trusted proxy": "Google IAP y proxy de confianza",
    "IAP_AUDIENCE enables verification of the signed X-Goog-IAP-JWT-Assertion and its email claim.":
      "IAP_AUDIENCE habilita la verificación de X-Goog-IAP-JWT-Assertion firmado y de su claim de correo.",
    "TRUSTED_PROXY_AUTH=true trusts the header named by TRUSTED_PROXY_AUTH_HEADER. The default header is X-Goog-Authenticated-User-Email and has no application-level signature, so network isolation and header replacement are required.":
      "TRUSTED_PROXY_AUTH=true confía en el encabezado indicado por TRUSTED_PROXY_AUTH_HEADER. El encabezado predeterminado es X-Goog-Authenticated-User-Email y no tiene firma en la aplicación; por eso se requieren aislamiento de red y reemplazo del encabezado.",
    "TRUSTED_PROXY_SECRET adds X-Backplane-Proxy-Secret as a shared defense, and AUTH_ALLOWED_EMAIL_DOMAINS narrows accepted identities.":
      "TRUSTED_PROXY_SECRET añade X-Backplane-Proxy-Secret como defensa compartida y AUTH_ALLOWED_EMAIL_DOMAINS restringe las identidades aceptadas.",
    "AUTH_AUTO_PROVISION controls whether a verified new email becomes a user. When false, unknown identities receive 403 user_not_provisioned instead of an account.":
      "AUTH_AUTO_PROVISION controla si un correo nuevo verificado se convierte en usuario. Cuando es false, las identidades desconocidas reciben 403 user_not_provisioned en lugar de una cuenta.",
    "A trusted header is safe only behind an enforced proxy":
      "Un encabezado de confianza solo es seguro detrás de un proxy obligatorio",
    "When AUTH_AUTO_PROVISION=true, a verified IAP or trusted-proxy email can create its user on first request. If clients can reach the backend around that verifier, or can preserve their own identity header, the security boundary is broken. Publish only the intended frontend or proxy entry point and strip incoming identity headers before setting the trusted value.":
      "Cuando AUTH_AUTO_PROVISION=true, un correo verificado por IAP o por un proxy de confianza puede crear su usuario en la primera solicitud. Si los clientes pueden llegar al backend evitando ese verificador o conservar su propio encabezado de identidad, el límite de seguridad queda roto. Publica únicamente el punto de entrada previsto del frontend o proxy y elimina los encabezados de identidad entrantes antes de definir el valor confiable.",
    "An external OIDC proxy remains an alternative": "Un proxy OIDC externo sigue siendo una alternativa",
    "oauth2-proxy, Authelia, or a similar gateway can own browser login and forward a verified email to Backplane. This is useful when one gateway already protects several applications, but it is not required merely to obtain OIDC support.":
      "oauth2-proxy, Authelia o un gateway similar pueden gestionar el acceso del navegador y reenviar a Backplane un correo verificado. Es útil cuando un único gateway ya protege varias aplicaciones, pero no es necesario solo para disponer de OIDC.",
    "Trust an oauth2-proxy email header": "Confía en el encabezado de correo de oauth2-proxy",
    "If you switch on the remote MCP, agents call some of its paths without a browser session, so the proxy must let those paths through. They are listed in":
      "Si activas el MCP remoto, los agentes llaman a algunas de sus rutas sin una sesión de navegador, así que el proxy debe dejar pasar esas rutas. Se enumeran en",
    "Enable the Remote MCP": "Activación del MCP remoto",
    "Protect and restore secrets": "Protege y restaura los secretos",
    "OAUTH_STATE_SIGNING_KEY signs login sessions and OAuth or OIDC state. INTEGRATIONS_TOKEN_KEY encrypts stored git-provider tokens. Provider credentials and forge tokens can authorize external actions. Keep .env out of git, restrict access, back it up encrypted, and rotate exposed values deliberately.":
      "OAUTH_STATE_SIGNING_KEY firma las sesiones de acceso y el estado de OAuth u OIDC. INTEGRATIONS_TOKEN_KEY cifra los tokens almacenados de proveedores git. Las credenciales del proveedor y los tokens del forge pueden autorizar acciones externas. Mantén .env fuera de git, restringe su acceso, respáldalo cifrado y rota de forma deliberada los valores expuestos.",
    "Test both the login path and the bypass path": "Prueba tanto la ruta de acceso como la ruta de evasión",
    "Confirm a permitted identity can log in and a disallowed identity is rejected. Then try to reach backend and frontend ports outside the intended proxy path from another host. A working login page does not compensate for a direct unauthenticated route.":
      "Confirma que una identidad permitida pueda iniciar sesión y que una identidad no permitida sea rechazada. Después intenta acceder desde otro host a los puertos del backend y frontend fuera de la ruta prevista del proxy. Una página de acceso funcional no compensa una ruta directa sin autenticar.",
  },
  "enable-the-remote-mcp": {
    "The remote MCP lets people connect their own AI agent, such as Codex, Claude or Claude Code, to this instance over HTTPS. Each person signs in as themselves in the browser and chooses which workspaces and boards the agent may reach, and what it may change. It is off by default, and one Compose overlay, docker-compose.remote-mcp.yml, switches it on.":
      "El MCP remoto permite que cada persona conecte su propio agente de IA, como Codex, Claude o Claude Code, a esta instancia mediante HTTPS. Cada persona inicia sesión con su propia cuenta en el navegador y elige a qué espacios de trabajo y tableros puede acceder el agente, y qué puede cambiar. Está desactivado de forma predeterminada y lo activa un único overlay de Compose, docker-compose.remote-mcp.yml.",
    "Off until you add the overlay": "Desactivado hasta que agregues el overlay",
    "The base stack has no MCP service. With docker-compose.prod.yml alone, /mcp and the OAuth discovery paths answer 404 and the backend serves none of the authorization routes. If you do not want the remote MCP, there is nothing to configure.":
      "El stack base no tiene ningún servicio MCP. Solo con docker-compose.prod.yml, /mcp y las rutas de descubrimiento de OAuth responden 404, y el backend no sirve ninguna de las rutas de autorización. Si no quieres el MCP remoto, no hay nada que configurar.",
    "What it adds at your public origin": "Qué agrega en tu origen público",
    "/mcp is the MCP resource, served over Streamable HTTP. The bundled nginx routes it to the mcp-remote service, which publishes no port of its own.":
      "/mcp es el recurso MCP, servido mediante Streamable HTTP. El nginx incluido lo dirige al servicio mcp-remote, que no publica ningún puerto propio.",
    "/.well-known/oauth-authorization-server and /.well-known/oauth-protected-resource/mcp are the discovery documents an agent reads before it has a credential.":
      "/.well-known/oauth-authorization-server y /.well-known/oauth-protected-resource/mcp son los documentos de descubrimiento que un agente lee antes de tener una credencial.",
    "/api/mcp/oauth/authorize, /api/mcp/oauth/token and /api/mcp/oauth/revoke are where an agent obtains, renews and ends its connection.":
      "/api/mcp/oauth/authorize, /api/mcp/oauth/token y /api/mcp/oauth/revoke son las rutas donde un agente obtiene, renueva y termina su conexión.",
    "/-/connect is the consent page: a normal app page, behind the person's sign-in, where they choose the workspaces and boards the agent may reach and what it may change. It saves their choice through /api/mcp/oauth/consent.":
      "/-/connect es la página de consentimiento: una página normal de la aplicación, protegida por el inicio de sesión de la persona, donde elige los espacios de trabajo y tableros a los que puede acceder el agente y qué puede cambiar. Guarda su elección mediante /api/mcp/oauth/consent.",
    "The service's private channel to the backend, /api/internal/ and /api/delegated/, is never offered at the public edge. The bundled nginx answers 404 there, and the service reaches the backend directly on the Compose network.":
      "El canal privado del servicio hacia el backend, /api/internal/ y /api/delegated/, nunca se ofrece en el borde público. El nginx incluido responde 404 en esas rutas, y el servicio llega al backend directamente por la red de Compose.",
    "Before you switch it on": "Antes de activarlo",
    "BACKPLANE_URL must be the instance's public https:// origin with no path, for example https://backplane.example.com. Agents reach the remote MCP at that origin's /mcp. The OAuth issuer and the MCP resource are both derived from it; nothing is taken from request headers.":
      "BACKPLANE_URL debe ser el origen público https:// de la instancia, sin ruta, por ejemplo https://backplane.example.com. Los agentes llegan al MCP remoto en la ruta /mcp de ese origen. Tanto el emisor de OAuth como el recurso MCP se derivan de él; nada se toma de los encabezados de la solicitud.",
    "REMOTE_MCP_SERVICE_SECRET must have at least 32 characters. It proves the MCP service to the backend, never a person.":
      "REMOTE_MCP_SERVICE_SECRET debe tener al menos 32 caracteres. Acredita al servicio MCP ante el backend, nunca a una persona.",
    "OAUTH_STATE_SIGNING_KEY, already required by the base stack, also signs consent requests.":
      "OAUTH_STATE_SIGNING_KEY, que el stack base ya exige, también firma las solicitudes de consentimiento.",
    "People sign in through the instance's existing login, such as local password or OIDC. There is no separate identity provider to set up and no client secret to hand out.":
      "Las personas inician sesión con el acceso que la instancia ya usa, como el acceso local con contraseña u OIDC. No hay un proveedor de identidad aparte que configurar ni un secreto de cliente que repartir.",
    "Generate the service secret": "Genera el secreto del servicio",
    "Set both values in .env": "Define ambos valores en .env",
    "Change the existing lines rather than adding duplicates. An .env created before this release has no REMOTE_MCP_SERVICE_SECRET line; add it once, as shown in the upgrade steps below.":
      "Cambia las líneas existentes en lugar de agregar duplicados. Un .env creado antes de esta versión no tiene la línea REMOTE_MCP_SERVICE_SECRET; agrégala una vez, como se muestra en los pasos de actualización más abajo.",
    "Hosted agents, such as Claude on the web, desktop and phone, connect from the internet and only to port 443. For them the origin must be publicly reachable over HTTPS on port 443 with a valid certificate. Codex CLI and Claude Code connect from the person's own machine, so an https origin that machine can reach is enough.":
      "Los agentes alojados, como Claude en la web, el escritorio y el teléfono, se conectan desde internet y solo al puerto 443. Para ellos, el origen debe ser accesible públicamente mediante HTTPS en el puerto 443, con un certificado válido. Codex CLI y Claude Code se conectan desde la máquina de la propia persona, así que basta con un origen https al que esa máquina pueda llegar.",
    "Compose and the backend refuse an incomplete configuration":
      "Compose y el backend rechazan una configuración incompleta",
    "Compose stops before starting anything when BACKPLANE_URL or REMOTE_MCP_SERVICE_SECRET is empty, with a message that names the variable. With the switch on, the backend then refuses to start unless the origin is a bare https:// origin, the secret has at least 32 characters and OAUTH_STATE_SIGNING_KEY is set.":
      "Compose se detiene antes de iniciar nada cuando BACKPLANE_URL o REMOTE_MCP_SERVICE_SECRET están vacías, con un mensaje que nombra la variable. Con el interruptor activado, el backend se niega además a iniciar salvo que el origen sea un origen https:// sin ruta, el secreto tenga al menos 32 caracteres y OAUTH_STATE_SIGNING_KEY esté definida.",
    "The variables, their defaults and the token lifetimes are described in":
      "Las variables, sus valores predeterminados y la duración de los tokens se describen en",
    "Environment Variables": "Variables de entorno",
    "Switch it on": "Actívalo",
    "Start the stack with the remote MCP overlay": "Inicia el stack con el overlay del MCP remoto",
    "This one command turns on the backend switch, REMOTE_MCP_ENABLED, builds and starts the mcp-remote service from mcp-server/, and points the frontend's /mcp route at it. The three change together: mcp-remote waits for a healthy backend, and the frontend waits for a healthy mcp-remote.":
      "Este único comando activa el interruptor del backend, REMOTE_MCP_ENABLED, compila e inicia el servicio mcp-remote desde mcp-server/ y dirige hacia él la ruta /mcp del frontend. Los tres cambian juntos: mcp-remote espera a que el backend esté saludable, y el frontend espera a que mcp-remote lo esté.",
    "Keep the overlay in every Compose command": "Mantén el overlay en cada comando de Compose",
    "From now on, pass both files to every docker compose command for this deployment, including ps, logs and build. Running up with docker-compose.prod.yml alone recreates the backend and frontend with the remote MCP off.":
      "A partir de ahora, pasa ambos archivos a cada comando docker compose de este despliegue, incluidos ps, logs y build. Ejecutar up solo con docker-compose.prod.yml recrea el backend y el frontend con el MCP remoto desactivado.",
    "Verify it": "Verifícalo",
    "Replace backplane.example.com with the host of your BACKPLANE_URL.":
      "Reemplaza backplane.example.com por el host de tu BACKPLANE_URL.",
    "Check discovery, the resource and the service": "Comprueba el descubrimiento, el recurso y el servicio",
    "The discovery request returns JSON whose resource is https://backplane.example.com/mcp.":
      "La solicitud de descubrimiento devuelve un JSON cuyo resource es https://backplane.example.com/mcp.",
    "The POST returns 401 with a WWW-Authenticate header that contains resource_metadata=. The service is up and refuses callers without a token.":
      "El POST devuelve 401 con un encabezado WWW-Authenticate que contiene resource_metadata=. El servicio está activo y rechaza las llamadas sin token.",
    "ps shows mcp-remote as healthy. Its healthcheck passes only while /mcp refuses anonymous callers.":
      "ps muestra mcp-remote como healthy. Su healthcheck solo pasa mientras /mcp rechaza las llamadas anónimas.",
    "Then each person connects their own agent from the app. Connect your agent, on the workspace dashboard, shows the exact URL and the steps for each agent. The person signs in, chooses the workspaces and boards the agent may reach, and approves.":
      "Después, cada persona conecta su propio agente desde la aplicación. Conecta tu agente, en el dashboard del espacio de trabajo, muestra la URL exacta y los pasos para cada agente. La persona inicia sesión, elige los espacios de trabajo y tableros a los que puede acceder el agente, y aprueba.",
    "What a connection can do":
      "Qué puede hacer una conexión",
    "One connection can reach several workspaces. In each one the person chooses some boards, or All boards. All boards also covers boards created there later, without asking the person again. They can change all of this at any time under Connected agents in the account menu: add or remove workspaces, turn All boards off, and allow or stop changes.":
      "Una conexión puede acceder a varios espacios de trabajo. En cada uno, la persona elige algunos tableros o Todos los tableros. Todos los tableros incluye también los tableros que se creen ahí más adelante, sin volver a preguntarle. Puede cambiar todo esto en cualquier momento en Agentes conectados, en el menú de la cuenta: agregar o quitar espacios de trabajo, desactivar Todos los tableros y permitir o detener los cambios.",
    "Permission":
      "Permiso",
    "Scope":
      "Alcance",
    "Remote tools":
      "Herramientas remotas",
    "Read the chosen boards and their cards and notes":
      "Leer los tableros elegidos y sus tarjetas y notas",
    "Leave notes on cards":
      "Dejar notas en las tarjetas",
    "Create, edit and move cards, and add the person to cards":
      "Crear, editar y mover tarjetas, y agregar a la persona a tarjetas",
    "Read the person's resolution center in the chosen workspaces and boards: the asks they track and the approvals waiting for them":
      "Leer el centro de resolución de la persona en los espacios de trabajo y tableros elegidos: las peticiones que sigue y las aprobaciones que la esperan",
    "Reading the chosen boards is part of every connection. Everything else starts off: the agent has to ask for it and the person has to tick it.":
      "La lectura de los tableros elegidos forma parte de toda conexión. Todo lo demás empieza desactivado: el agente tiene que pedirlo y la persona tiene que marcarlo.",
    "Changes work only in the workspaces where the person's role allows them. Where they can only read, the agent can only read too, and the consent page and Connected agents mark that workspace Read only here. Backplane records every change as made by the person, through the agent.":
      "Los cambios solo funcionan en los espacios de trabajo donde el rol de la persona los permite. Donde solo puede leer, el agente también solo puede leer, y tanto la página de consentimiento como Agentes conectados marcan ese espacio de trabajo con Solo lectura aquí. Backplane registra cada cambio como hecho por la persona, a través del agente.",
    "The resolution center is read only, and reading it works whatever the person's role. The agent sees the asks the person tracks from mentions and the approvals waiting for them, only in the connection's workspaces and boards. Where the person chose some boards, items that belong to no board, such as workspace notes and workspace approvals, are left out; with All boards, everything in the workspace counts. Tracking an ask, closing it and deciding an approval stay in Backplane.":
      "El centro de resolución es de solo lectura, y leerlo funciona sea cual sea el rol de la persona. El agente ve las peticiones que la persona sigue a partir de menciones y las aprobaciones que la esperan, solo en los espacios de trabajo y tableros de la conexión. Donde la persona eligió algunos tableros, se dejan fuera los elementos que no pertenecen a ningún tablero, como las notas y las aprobaciones del espacio de trabajo; con Todos los tableros, cuenta todo lo del espacio de trabajo. Seguir una petición, cerrarla y decidir una aprobación quedan en Backplane.",
    "Ask a workspace member for a decision as the person, and read the decision requests they sent or received":
      "Pedir una decisión a un miembro del espacio de trabajo en nombre de la persona, y leer las solicitudes de decisión que envió o recibió",
    "The permission Ask for decisions as you lets the agent send a decision request as the person, in one call and with no confirmation in Backplane. Backplane records that the person's agent sent it and through which connection, and the person asked sees that too: the request shows that the person's agent asked and the name of the connection it used. A person's own agent may also ask that same person. Only the person asked can answer, signed in to Backplane: no connection or API key answers, declines or closes a request. Sending a request approves nothing and starts no work. Every request over a connection carries a request id, ":
      "El permiso Pedir decisiones en tu nombre permite que el agente envíe una solicitud de decisión en nombre de la persona, en una sola llamada y sin confirmación en Backplane. Backplane registra que el agente de la persona la envió y mediante qué conexión, y la persona a la que se pregunta también lo ve: la solicitud muestra que preguntó el agente de la persona y el nombre de la conexión que usó. El propio agente de una persona también puede preguntarle a esa misma persona. Solo puede responder la persona a la que se pregunta, con su sesión iniciada en Backplane: ninguna conexión ni clave de API responde, rechaza ni cierra una solicitud. Enviar una solicitud no aprueba nada ni inicia ningún trabajo. Cada solicitud enviada mediante una conexión lleva un identificador de solicitud, ",
    ", so a retry returns the same request and the person is notified once.":
      ", así que un reintento devuelve la misma solicitud y la persona recibe una sola notificación.",
    "Every role may grant it. The agent sends and reads decision requests only on cards, and on notes that are on a card, of the boards the connection reaches; it sends only where the person's role allows changes. Requests about a board note that is on no card, or about a workspace note, stay in the app and with a personal API key. With":
      "Cualquier rol puede concederlo. El agente envía y lee solicitudes de decisión solo en tarjetas, y en notas vinculadas a una tarjeta, de los tableros a los que llega la conexión; solo envía donde el rol de la persona permite cambios. Las solicitudes sobre una nota de tablero que no está en ninguna tarjeta, o sobre una nota del espacio de trabajo, se gestionan desde la aplicación o con una clave de API personal. Si la conexión también tiene",
    " as well,":
      ",",
    " also lists those requests. A connection that has ":
      " incluye además esas solicitudes. Una conexión que tiene ",
    " without it stays read only and shows no decision requests. To add it to a connection made earlier, the person opens Connected agents in the account menu, chooses Edit access and ticks Ask for decisions as you.":
      " sin este permiso sigue siendo de solo lectura y no muestra solicitudes de decisión. Para agregarlo a una conexión creada antes, la persona abre Agentes conectados en el menú de la cuenta, elige Editar acceso y marca Pedir decisiones en tu nombre.",
    "Some work stays with people and with local connections that use an API key: deleting anything, changing columns and boards, runs and approvals. Moving accepted work to Done stays with people: a remote agent cannot do it on its own. For the rest, connect the local MCP server as described in":
      "Parte del trabajo queda en manos de las personas y de las conexiones locales que usan una clave de API: eliminar cualquier cosa, cambiar columnas y tableros, las ejecuciones y las aprobaciones. Mover a Done el trabajo aceptado queda en manos de las personas: un agente remoto no puede hacerlo por su cuenta. Para lo demás, conecta el servidor MCP local como se describe en",
    "Installing the MCP Server in Your Agent Client":
      "Instalación del servidor MCP en tu cliente de agentes",
    "Nothing to register in advance": "Nada que registrar de antemano",
    "Agents identify themselves with a Client ID Metadata Document: their client id is an https URL that the backend reads when a person authorizes the connection. There is no client to pre-register, and dynamic client registration is not offered. A client that requires a pre-registered client id is not supported in this release.":
      "Los agentes se identifican con un Client ID Metadata Document: su client id es una URL https que el backend lee cuando una persona autoriza la conexión. No hay ningún cliente que registrar de antemano y no se ofrece el registro dinámico de clientes. Un cliente que exige un client id registrado de antemano no es compatible en esta versión.",
    "Because the backend reads that document itself, it needs outbound HTTPS to the internet. It reads only public addresses and does not follow redirects.":
      "Como el backend lee ese documento por sí mismo, necesita HTTPS saliente hacia internet. Solo lee direcciones públicas y no sigue redirecciones.",
    "Upgrade with the overlay": "Actualiza con el overlay",
    "Follow": "Sigue",
    "Upgrading Backplane": "Actualización de Backplane",
    "and add the overlay to each command, so mcp-remote is rebuilt from the same checkout as the backend and frontend. Volumes and connections are kept. The remote MCP's migrations are additive: they create its own tables and change no existing ones.":
      "y agrega el overlay a cada comando, para que mcp-remote se recompile desde el mismo checkout que el backend y el frontend. Los volúmenes y las conexiones se conservan. Las migraciones del MCP remoto son aditivas: crean sus propias tablas y no modifican ninguna existente.",
    "An instance installed before this release has an .env copied from the older .env.example, which has no REMOTE_MCP_SERVICE_SECRET line. Upgrading with the base command works unchanged and the remote MCP stays off. Running the overlay without that line stops with Compose's message required variable REMOTE_MCP_SERVICE_SECRET is missing a value. Add the line once, then run the overlay commands below.":
      "Una instancia instalada antes de esta versión tiene un .env copiado del .env.example anterior, que no incluye la línea REMOTE_MCP_SERVICE_SECRET. La actualización con el comando base funciona igual que antes y el MCP remoto sigue desactivado. Ejecutar el overlay sin esa línea se detiene con el mensaje de Compose required variable REMOTE_MCP_SERVICE_SECRET is missing a value. Agrega la línea una vez y después ejecuta los comandos con el overlay que siguen.",
    "Add the secret line if .env has none": "Agrega la línea del secreto si .env no la tiene",
    "If the line is already there but empty, paste the output of openssl rand -hex 32 into it instead.":
      "Si la línea ya existe pero está vacía, pega en ella la salida de openssl rand -hex 32.",
    "Rebuild and recreate with the overlay": "Recompila y recrea con el overlay",
    "Switch it off": "Desactívalo",
    "Return to the base stack": "Vuelve al stack base",
    "This recreates the backend with the switch off and the frontend with /mcp pointing back at the backend. --remove-orphans removes the old mcp-remote container. Even if one were left running, nothing could reach it: /mcp goes to the backend, which answers 404, and the backend no longer resolves tokens.":
      "Esto recrea el backend con el interruptor desactivado y el frontend con /mcp apuntando de nuevo al backend. --remove-orphans elimina el contenedor mcp-remote anterior. Aunque quedara uno en ejecución, nada podría alcanzarlo: /mcp va al backend, que responde 404, y el backend deja de resolver tokens.",
    "Connections stay in the database. While the remote MCP is off, people can still see and revoke theirs under Connected agents in the account menu. When you switch it on again, connections that were not revoked and have not expired work again.":
      "Las conexiones permanecen en la base de datos. Mientras el MCP remoto está desactivado, las personas aún pueden ver y revocar las suyas en Agentes conectados, dentro del menú de la cuenta. Cuando lo vuelvas a activar, las conexiones que no se revocaron y no expiraron vuelven a funcionar.",
    "Going back to an older release": "Volver a una versión anterior",
    "Switching the remote MCP off needs no rollback. Returning to a release that predates it is an ordinary rollback: switch it off first, then restore the complete pre-upgrade backup as described in":
      "Desactivar el MCP remoto no requiere ninguna reversión. Volver a una versión anterior a él es una reversión normal: desactívalo primero y después restaura el respaldo completo previo a la actualización, como se describe en",
    ". An older backend does not recognize the newer migration revisions, so its startup migration fails and it does not start against the upgraded database.":
      ". Un backend anterior no reconoce las revisiones de migración más nuevas, así que su migración de inicio falla y no arranca contra la base de datos actualizada.",
    "Behind an identity-aware proxy": "Detrás de un proxy con reconocimiento de identidad",
    "With Google IAP, oauth2-proxy, Cloudflare Access or a similar gateway in front of Backplane, agents cannot pass the proxy's login: they call some paths machine to machine, without a browser session. Let these paths through to Backplane without the proxy's login. Backplane authenticates them itself with OAuth.":
      "Con Google IAP, oauth2-proxy, Cloudflare Access o un gateway similar delante de Backplane, los agentes no pueden superar el inicio de sesión del proxy: llaman a algunas rutas de máquina a máquina, sin sesión de navegador. Deja pasar esas rutas hasta Backplane sin el inicio de sesión del proxy. Backplane las autentica por sí mismo con OAuth.",
    "Paths agents call without a browser session": "Rutas que los agentes llaman sin sesión de navegador",
    "Keep the proxy in front of the pages a person uses, including /api/mcp/oauth/authorize, /-/connect and /api/mcp/oauth/consent. Those are browser steps the person takes while signed in. Responses from /mcp may stream, so turn off response buffering on that path and allow long reads; the bundled nginx allows 300 seconds.":
      "Mantén el proxy delante de las páginas que usa una persona, incluidas /api/mcp/oauth/authorize, /-/connect y /api/mcp/oauth/consent. Son pasos que la persona da en el navegador con su sesión iniciada. Las respuestas de /mcp pueden llegar por partes, así que desactiva el buffering de respuestas en esa ruta y permite lecturas largas; el nginx incluido permite 300 segundos.",
    "Wiring it without Compose": "Configurarlo sin Compose",
    "If you run the services yourself, reproduce what the overlay does:":
      "Si ejecutas los servicios por tu cuenta, reproduce lo que hace el overlay:",
    "On the backend, set REMOTE_MCP_ENABLED=true, REMOTE_MCP_SERVICE_SECRET and FRONTEND_URL, the public https:// origin.":
      "En el backend, define REMOTE_MCP_ENABLED=true, REMOTE_MCP_SERVICE_SECRET y FRONTEND_URL, el origen público https://.",
    "Run backplane-mcp-remote from the mcp-server package of the same checkout; mcp-server/Dockerfile builds an image that runs it. Give it BACKPLANE_URL (the public origin), VALARIS_API_URL (where it reaches the backend privately) and the same REMOTE_MCP_SERVICE_SECRET. It listens on MCP_HOST and MCP_PORT, port 8001 by default.":
      "Ejecuta backplane-mcp-remote desde el paquete mcp-server del mismo checkout; mcp-server/Dockerfile compila una imagen que lo ejecuta. Dale BACKPLANE_URL (el origen público), VALARIS_API_URL (donde llega al backend de forma privada) y el mismo REMOTE_MCP_SERVICE_SECRET. Escucha en MCP_HOST y MCP_PORT, con el puerto 8001 de forma predeterminada.",
    "On the same public origin, route /mcp to the service, and the two discovery paths and /api/mcp/oauth/ to the backend. The bundled frontend image does this when MCP_UPSTREAM_URL points at the service.":
      "En el mismo origen público, dirige /mcp al servicio, y las dos rutas de descubrimiento y /api/mcp/oauth/ al backend. La imagen incluida del frontend lo hace cuando MCP_UPSTREAM_URL apunta al servicio.",
    "Environment for each process": "Entorno de cada proceso",
    "Never route the service channel publicly": "Nunca publiques el canal del servicio",
    "Do not expose /api/internal/ or /api/delegated/ at the public origin. Only the MCP service calls them, directly over your private network.":
      "No expongas /api/internal/ ni /api/delegated/ en el origen público. Solo el servicio MCP las llama, directamente por tu red privada.",
    "Troubleshooting": "Solución de problemas",
    "Compose stops with required variable REMOTE_MCP_SERVICE_SECRET is missing a value, or the same for BACKPLANE_URL: the variable is empty or absent in .env. An .env created before this release has no REMOTE_MCP_SERVICE_SECRET line at all; add it as shown in the upgrade steps, then run the overlay command again.":
      "Compose se detiene con required variable REMOTE_MCP_SERVICE_SECRET is missing a value, o con el mismo mensaje para BACKPLANE_URL: la variable está vacía o no existe en .env. Un .env creado antes de esta versión no tiene ninguna línea REMOTE_MCP_SERVICE_SECRET; agrégala como se muestra en los pasos de actualización y vuelve a ejecutar el comando con el overlay.",
    "The backend log says Refusing to start: REMOTE_MCP_ENABLED is on, followed by the reason. FRONTEND_URL (BACKPLANE_URL in Compose) must be a bare https:// origin with no path, and REMOTE_MCP_SERVICE_SECRET must have at least 32 characters.":
      "El log del backend dice Refusing to start: REMOTE_MCP_ENABLED is on, seguido del motivo. FRONTEND_URL (BACKPLANE_URL en Compose) debe ser un origen https:// sin ruta, y REMOTE_MCP_SERVICE_SECRET debe tener al menos 32 caracteres.",
    "mcp-remote keeps restarting and its log starts with backplane-mcp-remote: followed by the variable at fault. Check BACKPLANE_URL, VALARIS_API_URL and REMOTE_MCP_SERVICE_SECRET on the service.":
      "mcp-remote se reinicia una y otra vez y su log empieza con backplane-mcp-remote: seguido de la variable con el problema. Revisa BACKPLANE_URL, VALARIS_API_URL y REMOTE_MCP_SERVICE_SECRET en el servicio.",
    "Agents get 503 with the error temporarily_unavailable and a Retry-After header: mcp-remote could not get a verdict on their tokens from the backend. Agents keep their tokens and retry, so nobody has to connect again, but nothing works until the cause is fixed. The mcp-remote log names the cause, as in the next three entries.":
      "Los agentes reciben 503 con el error temporarily_unavailable y un encabezado Retry-After: mcp-remote no pudo obtener del backend un veredicto sobre sus tokens. Los agentes conservan sus tokens y reintentan, así que nadie tiene que volver a conectarse, pero nada funciona hasta corregir la causa. El log de mcp-remote indica la causa, como en las tres entradas siguientes.",
    "mcp-remote logs remote mcp: backend unreachable, followed by an error name: the backend is down, or VALARIS_API_URL does not reach it.":
      "mcp-remote registra remote mcp: backend unreachable, seguido del nombre de un error: el backend está caído o VALARIS_API_URL no llega a él.",
    "mcp-remote logs remote mcp: backend answered HTTP 401: the service and the backend hold different REMOTE_MCP_SERVICE_SECRET values. Compose passes the same value to both, so this happens only when you wire them yourself.":
      "mcp-remote registra remote mcp: backend answered HTTP 401: el servicio y el backend tienen valores distintos de REMOTE_MCP_SERVICE_SECRET. Compose pasa el mismo valor a ambos, así que esto solo ocurre cuando los configuras por tu cuenta.",
    "mcp-remote logs remote mcp: backend answered HTTP 404: the backend has the remote MCP switched off, or VALARIS_API_URL goes through the public edge, which refuses /api/internal/. Point VALARIS_API_URL at the backend directly.":
      "mcp-remote registra remote mcp: backend answered HTTP 404: el backend tiene desactivado el MCP remoto, o VALARIS_API_URL pasa por el borde público, que rechaza /api/internal/. Haz que VALARIS_API_URL apunte directamente al backend.",
    "Agents get 429 with the error rate_limited and a Retry-After header, and mcp-remote logs remote mcp: backend rate-limited token checks: the backend is limiting how often the service may check tokens. Agents wait for the Retry-After interval and retry with the same token.":
      "Los agentes reciben 429 con el error rate_limited y un encabezado Retry-After, y mcp-remote registra remote mcp: backend rate-limited token checks: el backend está limitando la frecuencia con la que el servicio puede comprobar tokens. Los agentes esperan el intervalo de Retry-After y reintentan con el mismo token.",
    "/mcp answers 404: the overlay is missing from the command, or the frontend was not recreated with it. Run the switch-on command again.":
      "/mcp responde 404: falta el overlay en el comando o el frontend no se recreó con él. Vuelve a ejecutar el comando de activación.",
    "The consent page shows an error instead of the workspace choice: the agent could not be verified. If the backend logs mcp oauth client metadata rejected, it could not read the agent's metadata document; check its outbound HTTPS.":
      "La página de consentimiento muestra un error en lugar de la elección del espacio de trabajo: no se pudo verificar el agente. Si el backend registra mcp oauth client metadata rejected, no pudo leer el documento de metadatos del agente; revisa su HTTPS saliente.",
    "An agent gets 401 invalid_token and then says its connection is no longer authorized: the person revoked it, lost access to every workspace it reached, or left it unused for longer than the refresh token lifetime. They connect again from the agent. Only a token the backend refuses gets 401; a backend that cannot answer gives 503 or 429 instead.":
      "Un agente recibe 401 invalid_token y después indica que su conexión ya no está autorizada: la persona la revocó, perdió el acceso a todos los espacios de trabajo a los que llegaba o no la usó durante más tiempo que la duración del refresh token. La persona vuelve a conectarse desde el agente. Solo un token que el backend rechaza recibe 401; un backend que no puede responder devuelve 503 o 429.",
    "Claude on the web, desktop or phone cannot connect: the origin is not reachable from the internet on port 443 with a valid certificate.":
      "Claude en la web, el escritorio o el teléfono no puede conectarse: el origen no es accesible desde internet en el puerto 443 con un certificado válido.",
  },
  "upgrading-backplane": {
    "Upgrading the production Compose deployment means choosing a reviewed source revision, rebuilding backend and frontend from that checkout, and recreating the services. Those application services are not currently upgraded by pulling published Backplane image tags.":
      "Actualizar el despliegue de Compose de producción significa elegir una revisión de código examinada, recompilar el backend y el frontend desde ese checkout y recrear los servicios. Actualmente, esos servicios de la aplicación no se actualizan descargando tags de imágenes publicadas de Backplane.",
    "Take a complete backup before changing the checkout": "Haz un respaldo completo antes de cambiar el checkout",
    "Follow Backup and Restore for the Postgres dump, uploaded files or GCS bucket, and .env secrets. A database dump alone is not a complete rollback point.":
      "Sigue Respaldo y restauración para el dump de Postgres, los archivos subidos o el bucket de GCS y los secretos de .env. Un dump de la base de datos por sí solo no es un punto de reversión completo.",
    "Build the reviewed revision": "Compila la revisión examinada",
    "Start from a clean deployment checkout. Fetch the repository, inspect the target commit or release, and check out that exact revision. Do not use an unreviewed moving branch as a production version.":
      "Parte de un checkout de despliegue limpio. Obtén el repositorio, inspecciona el commit o release de destino y selecciona esa revisión exacta. No uses como versión de producción una rama móvil que no haya sido examinada.",
    "Rebuild and recreate": "Recompila y recrea",
    "backend/start-prod.sh runs python -m alembic upgrade head before gunicorn. It tries the migration up to five times with a five-second pause. A backend that never reaches Starting production server... has not completed the upgrade.":
      "backend/start-prod.sh ejecuta python -m alembic upgrade head antes de gunicorn. Intenta la migración hasta cinco veces, con una pausa de cinco segundos. Un backend que nunca llega a Starting production server... no ha completado la actualización.",
    "If the remote MCP is switched on, add its overlay to each of these commands, as shown in":
      "Si el MCP remoto está activado, agrega su overlay a cada uno de estos comandos, como se muestra en",
    "Enable the Remote MCP": "Activación del MCP remoto",
    ". A command without the overlay switches the remote MCP off.":
      ". Un comando sin el overlay desactiva el MCP remoto.",
    "Compose recreation can interrupt requests": "La recreación con Compose puede interrumpir solicitudes",
    "This deployment is not documented as zero-downtime. Recreating the backend or frontend can cause a brief interruption, and a long migration can extend it. Schedule a maintenance window when downtime matters, especially for an old database or an untested migration gap.":
      "Este despliegue no está documentado como sin tiempo de inactividad. Recrear el backend o el frontend puede causar una interrupción breve, y una migración larga puede prolongarla. Programa una ventana de mantenimiento cuando el tiempo de inactividad importe, especialmente para una base de datos antigua o un salto de migraciones no probado.",
    "Alembic handles missing revisions in order": "Alembic aplica en orden las revisiones que faltan",
    "Alembic upgrades from the database's current revision to head through every missing migration. You do not need to boot every intervening application release. For a large version gap, rehearse the exact upgrade against a restored copy first so duration and data-dependent failures are known before production.":
      "Alembic actualiza desde la revisión actual de la base de datos hasta head aplicando cada migración pendiente. No necesitas iniciar todas las versiones intermedias de la aplicación. Ante un salto grande, ensaya primero la actualización exacta sobre una copia restaurada para conocer la duración y los fallos dependientes de los datos antes de producción.",
    "Verify the result": "Verifica el resultado",
    "Check services, readiness, and schema": "Comprueba servicios, disponibilidad y esquema",
    "Confirm the Alembic output marks the current revision as head. Then log in, open an existing board, reload it, and inspect backend logs for migration, startup, authentication, or WebSocket errors. If you operate a separately configured runner, verify it independently after the platform is healthy.":
      "Confirma que la salida de Alembic marque la revisión actual como head. Después inicia sesión, abre un tablero existente, recárgalo e inspecciona los logs del backend en busca de errores de migración, inicio, autenticación o WebSocket. Si operas un runner configurado por separado, verifícalo de forma independiente cuando la plataforma esté saludable.",
    "A forward migration is not undone by old source": "El código anterior no deshace una migración hacia delante",
    "Checking out an older commit does not reverse a schema migration and may start incompatible code against the newer schema. Recover by restoring the complete pre-upgrade backup into a controlled stack, or by applying a reviewed forward fix. Do not edit an applied migration or assume alembic downgrade is a safe production rollback.":
      "Seleccionar un commit anterior no revierte una migración del esquema y puede iniciar código incompatible contra el esquema más nuevo. Recupérate restaurando el respaldo completo previo a la actualización en un stack controlado o aplicando una corrección hacia delante examinada. No edites una migración aplicada ni supongas que alembic downgrade es una reversión segura en producción.",
    "Record the source SHA beside every backup": "Registra el SHA del código junto a cada respaldo",
    "Store the exact git commit, Compose project name, and backup timestamp together. A restore is reproducible only when the database, files, secrets, and source revision can be matched.":
      "Guarda juntos el commit exacto de git, el nombre del proyecto de Compose y la marca temporal del respaldo. Una restauración solo es reproducible cuando se pueden asociar la base de datos, los archivos, los secretos y la revisión del código.",
  },
  "backup-and-restore": {
    "A recoverable self-hosted backup includes the Postgres database, every uploaded resource, and the complete .env file. Record the source commit and Compose project name with those artifacts.":
      "Un respaldo recuperable de una instalación autoalojada incluye la base de datos Postgres, todos los recursos subidos y el archivo .env completo. Registra con esos artefactos el commit del código y el nombre del proyecto de Compose.",
    "Dump Postgres": "Crea un dump de Postgres",
    "Create a custom-format dump": "Crea un dump en formato personalizado",
    "The custom format is compressed and can be restored selectively. Running pg_dump against the live database is transactionally consistent; -T prevents a TTY from corrupting the binary stream.":
      "El formato personalizado está comprimido y permite una restauración selectiva. Ejecutar pg_dump contra la base de datos activa es transaccionalmente consistente; -T evita que una TTY corrompa el flujo binario.",
    "Back up the active resource store": "Respalda el almacenamiento de recursos activo",
    "When GCS_BUCKET is empty, uploads live in the backplane-storage named volume at /data/resources. Docker prefixes the volume with the Compose project name. Confirm the real name with docker volume ls before using it; do not copy the example prefix blindly.":
      "Cuando GCS_BUCKET está vacío, los archivos subidos residen en el volumen con nombre backplane-storage, en /data/resources. Docker antepone al volumen el nombre del proyecto de Compose. Confirma el nombre real con docker volume ls antes de usarlo; no copies a ciegas el prefijo del ejemplo.",
    "Archive local uploaded resources": "Archiva los recursos locales subidos",
    "GCS deployments need a bucket backup instead": "Los despliegues con GCS necesitan un respaldo del bucket",
    "When GCS_BUCKET is set, the bucket is the authoritative upload store; archiving the local named volume does not protect those objects. Use your cloud provider's versioning or backup procedure and verify that the bucket recovery point matches the database dump.":
      "Cuando GCS_BUCKET está definido, el bucket es el almacenamiento autoritativo de los archivos subidos; archivar el volumen local no protege esos objetos. Usa el versionado o procedimiento de respaldo de tu proveedor cloud y verifica que el punto de recuperación del bucket coincida con el dump de la base de datos.",
    "Protect .env as a credential backup": "Protege .env como un respaldo de credenciales",
    "Store .env in an encrypted secrets system away from the deployment disk. It contains database credentials, OAUTH_STATE_SIGNING_KEY, INTEGRATIONS_TOKEN_KEY, and any configured provider secrets.":
      "Guarda .env en un sistema de secretos cifrado y separado del disco del despliegue. Contiene credenciales de la base de datos, OAUTH_STATE_SIGNING_KEY, INTEGRATIONS_TOKEN_KEY y los secretos de proveedores que hayas configurado.",
    "Lost encryption and signing keys cannot be reconstructed": "Las claves de cifrado y firma perdidas no se pueden reconstruir",
    "INTEGRATIONS_TOKEN_KEY decrypts stored git-connection OAuth tokens; without it those database values are unusable. Changing OAUTH_STATE_SIGNING_KEY invalidates signed login sessions and OAuth or OIDC state. Restore the original keys deliberately instead of generating replacements during recovery.":
      "INTEGRATIONS_TOKEN_KEY descifra los tokens OAuth almacenados de conexiones git; sin ella, esos valores de la base de datos son inutilizables. Cambiar OAUTH_STATE_SIGNING_KEY invalida las sesiones de acceso firmadas y el estado de OAuth u OIDC. Restaura deliberadamente las claves originales en lugar de generar reemplazos durante la recuperación.",
    "Restore into a controlled stack": "Restaura en un stack controlado",
    "Put the backed-up .env and the intended source revision in place first. Keep backend and frontend stopped while replacing the database and files. The example below assumes local volume storage.":
      "Coloca primero el .env respaldado y la revisión de código prevista. Mantén detenidos el backend y el frontend mientras reemplazas la base de datos y los archivos. El ejemplo siguiente supone almacenamiento en un volumen local.",
    "Run the whole block as a Bash script. It stops on the first error. This example uses a separate project and localhost port; choose an unused port. Preserve archive ownership so the backend can write restored files.":
      "Ejecuta todo el bloque como un script de Bash. Se detiene ante el primer error. Este ejemplo usa un proyecto separado y un puerto de localhost; elige un puerto libre. Conserva los propietarios del archivo de respaldo para que el backend pueda escribir los archivos restaurados.",
    "Restore database and local resources": "Restaura la base de datos y los recursos locales",
    "Logical restores must reset timeline visibility metadata from the source PostgreSQL cluster. The normalization step preserves activity records and clears derived history caches before the application starts.": "Las restauraciones lógicas deben restablecer los metadatos de visibilidad de la cronología del clúster PostgreSQL de origen. El paso de normalización conserva los registros de actividad y borra las cachés de historial derivadas antes de iniciar la aplicación.",
    "Newer source automatically upgrades an older dump": "El código más nuevo actualiza automáticamente un dump anterior",
    "If you intentionally start a newer checkout, backend startup applies every missing Alembic revision before serving requests. To inspect the old schema unchanged, use the recorded source commit in an isolated environment and do not start a newer backend against it.":
      "Si inicias intencionalmente un checkout más nuevo, el backend aplica durante el inicio todas las revisiones pendientes de Alembic antes de servir solicitudes. Para inspeccionar el esquema antiguo sin modificarlo, usa el commit registrado en un entorno aislado y no inicies contra él un backend más nuevo.",
    "Test recovery regularly": "Prueba la recuperación con regularidad",
    "Restore into a separate Compose project and port. Verify readiness, login, an existing board and card, and at least one uploaded resource. For GCS, verify an object restored from the matching bucket recovery point. A backup is not proven until this drill succeeds.":
      "Restaura en un proyecto de Compose y un puerto separados. Verifica la disponibilidad, el acceso, un tablero y una tarjeta existentes y al menos un recurso subido. Para GCS, verifica un objeto restaurado desde el punto de recuperación correspondiente del bucket. Un respaldo no está probado hasta que este ejercicio funcione.",
    "Verify artifacts, retention, and source identity": "Verifica los artefactos, la retención y la identidad del código",
    "Automate size and checksum checks, retain more than one recovery point, and record git rev-parse HEAD. A fresh zero-byte dump or an unlabeled archive is not a usable backup.":
      "Automatiza las comprobaciones de tamaño y checksum, conserva más de un punto de recuperación y registra git rev-parse HEAD. Un dump reciente de cero bytes o un archivo sin identificar no es un respaldo utilizable.",
  },
} as const;
