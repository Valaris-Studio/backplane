// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Runtime contract: docker-compose.remote-mcp.yml, frontend/nginx.conf,
// backend/app/core/remote_mcp.py and mcp-server/src/valaris_mcp/remote.py.

import { SectionPage } from "../shell/SectionPage";
import { CodeExample, ImportantNote } from "../callouts";

export function InstallingEnableTheRemoteMcp() {
  return (
    <SectionPage title="Enable the Remote MCP" eyebrow="Installing Backplane">
      <p>
        The remote MCP lets people connect their own AI agent, such as Codex,
        Claude or Claude Code, to this instance over HTTPS. Each person signs
        in as themselves in the browser and chooses which workspaces and boards
        the agent may reach, and what it may change. It is off by default, and
        one Compose overlay, docker-compose.remote-mcp.yml, switches it on.
      </p>

      <h2 id="off-by-default">Off until you add the overlay</h2>
      <p>
        The base stack has no MCP service. With docker-compose.prod.yml alone,
        /mcp and the OAuth discovery paths answer 404 and the backend serves
        none of the authorization routes. If you do not want the remote MCP,
        there is nothing to configure.
      </p>

      <h2 id="what-it-exposes">What it adds at your public origin</h2>
      <ul>
        <li>
          /mcp is the MCP resource, served over Streamable HTTP. The bundled
          nginx routes it to the mcp-remote service, which publishes no port of
          its own.
        </li>
        <li>
          /.well-known/oauth-authorization-server and
          /.well-known/oauth-protected-resource/mcp are the discovery documents
          an agent reads before it has a credential.
        </li>
        <li>
          /api/mcp/oauth/authorize, /api/mcp/oauth/token and
          /api/mcp/oauth/revoke are where an agent obtains, renews and ends its
          connection.
        </li>
        <li>
          /-/connect is the consent page: a normal app page, behind the
          person's sign-in, where they choose the workspaces and boards the
          agent may reach and what it may change. It saves their choice through
          /api/mcp/oauth/consent.
        </li>
      </ul>
      <p>
        The service's private channel to the backend, /api/internal/ and
        /api/delegated/, is never offered at the public edge. The bundled nginx
        answers 404 there, and the service reaches the backend directly on the
        Compose network.
      </p>

      <h2 id="requirements">Before you switch it on</h2>
      <ul>
        <li>
          BACKPLANE_URL must be the instance's public https:// origin with no
          path, for example https://backplane.example.com. Agents reach the
          remote MCP at that origin's /mcp. The OAuth issuer and the MCP
          resource are both derived from it; nothing is taken from request
          headers.
        </li>
        <li>
          REMOTE_MCP_SERVICE_SECRET must have at least 32 characters. It proves
          the MCP service to the backend, never a person.
        </li>
        <li>
          OAUTH_STATE_SIGNING_KEY, already required by the base stack, also
          signs consent requests.
        </li>
        <li>
          People sign in through the instance's existing login, such as local
          password or OIDC. There is no separate identity provider to set up and
          no client secret to hand out.
        </li>
      </ul>
      <CodeExample language="bash" title="Generate the service secret">
        {`openssl rand -hex 32   # REMOTE_MCP_SERVICE_SECRET`}
      </CodeExample>
      <CodeExample language="bash" title="Set both values in .env">
        {`BACKPLANE_URL=https://backplane.example.com
REMOTE_MCP_SERVICE_SECRET=<paste the generated value>`}
      </CodeExample>
      <p>
        Change the existing lines rather than adding duplicates. An .env created
        before this release has no REMOTE_MCP_SERVICE_SECRET line; add it once,
        as shown in the upgrade steps below.
      </p>
      <p>
        Hosted agents, such as Claude on the web, desktop and phone, connect
        from the internet and only to port 443. For them the origin must be
        publicly reachable over HTTPS on port 443 with a valid certificate.
        Codex CLI and Claude Code connect from the person's own machine, so
        an https origin that machine can reach is enough.
      </p>
      <ImportantNote title="Compose and the backend refuse an incomplete configuration">
        Compose stops before starting anything when BACKPLANE_URL or
        REMOTE_MCP_SERVICE_SECRET is empty, with a message that names the
        variable. With the switch on, the backend then refuses to start unless
        the origin is a bare https:// origin, the secret has at least 32
        characters and OAUTH_STATE_SIGNING_KEY is set.
      </ImportantNote>
      <p>
        The variables, their defaults and the token lifetimes are described
        in{" "}
        <a href="../documentation/environment-variables#backend">
          Environment Variables
        </a>
        .
      </p>

      <h2 id="switch-on">Switch it on</h2>
      <CodeExample language="bash" title="Start the stack with the remote MCP overlay">
        {`docker compose -f docker-compose.prod.yml -f docker-compose.remote-mcp.yml up -d`}
      </CodeExample>
      <p>
        This one command turns on the backend switch, REMOTE_MCP_ENABLED,
        builds and starts the mcp-remote service from mcp-server/, and points
        the frontend's /mcp route at it. The three change together:
        mcp-remote waits for a healthy backend, and the frontend waits for a
        healthy mcp-remote.
      </p>
      <ImportantNote title="Keep the overlay in every Compose command">
        From now on, pass both files to every docker compose command for this
        deployment, including ps, logs and build. Running up with
        docker-compose.prod.yml alone recreates the backend and frontend with
        the remote MCP off.
      </ImportantNote>

      <h2 id="verify">Verify it</h2>
      <p>Replace backplane.example.com with the host of your BACKPLANE_URL.</p>
      <CodeExample language="bash" title="Check discovery, the resource and the service">
        {`curl https://backplane.example.com/.well-known/oauth-protected-resource/mcp
curl -i -X POST https://backplane.example.com/mcp
docker compose -f docker-compose.prod.yml -f docker-compose.remote-mcp.yml ps`}
      </CodeExample>
      <ul>
        <li>
          The discovery request returns JSON whose resource is
          https://backplane.example.com/mcp.
        </li>
        <li>
          The POST returns 401 with a WWW-Authenticate header that contains
          resource_metadata=. The service is up and refuses callers without a
          token.
        </li>
        <li>
          ps shows mcp-remote as healthy. Its healthcheck passes only while /mcp
          refuses anonymous callers.
        </li>
      </ul>
      <p>
        Then each person connects their own agent from the app. Connect your
        agent, on the workspace dashboard, shows the exact URL and the steps for
        each agent. The person signs in, chooses the workspaces and boards the
        agent may reach, and approves.
      </p>

      <h2 id="what-a-connection-can-do">What a connection can do</h2>
      <p>
        One connection can reach several workspaces. In each one the person
        chooses some boards, or All boards. All boards also covers boards
        created there later, without asking the person again. They can change
        all of this at any time under Connected agents in the account menu:
        add or remove workspaces, turn All boards off, and allow or stop
        changes.
      </p>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border">
              <th className="text-muted-foreground text-xs uppercase tracking-wide py-2 pr-4">
                Permission
              </th>
              <th className="text-muted-foreground text-xs uppercase tracking-wide py-2 pr-4">
                Scope
              </th>
              <th className="text-muted-foreground text-xs uppercase tracking-wide py-2 pr-4">
                Remote tools
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border align-top">
              <td className="py-3 pr-4">Read the chosen boards and their cards and notes</td>
              <td className="py-3 pr-4">
                <code>boards:read</code>
              </td>
              <td className="py-3 pr-4">
                <code>whoami</code>, <code>list_workspaces</code>,{" "}
                <code>list_boards</code>, <code>get_board</code>,{" "}
                <code>search_cards</code>, <code>get_card</code>,{" "}
                <code>list_notes</code>, <code>get_note</code>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-3 pr-4">Leave notes on cards</td>
              <td className="py-3 pr-4">
                <code>notes:write</code>
              </td>
              <td className="py-3 pr-4">
                <code>create_note</code>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-3 pr-4">
                Create, edit and move cards, and add the person to cards
              </td>
              <td className="py-3 pr-4">
                <code>cards:write</code>
              </td>
              <td className="py-3 pr-4">
                <code>create_card</code>, <code>update_card</code>,{" "}
                <code>move_card</code>, <code>add_card_participant</code>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-3 pr-4">
                Read the person's resolution center in the chosen workspaces
                and boards: the asks they track and the approvals waiting for
                them
              </td>
              <td className="py-3 pr-4">
                <code>resolution:read</code>
              </td>
              <td className="py-3 pr-4">
                <code>get_my_resolution_center</code>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-3 pr-4">
                Ask a workspace member for a decision as the person, and read
                the decision requests they sent or received
              </td>
              <td className="py-3 pr-4">
                <code>decisions:request</code>
              </td>
              <td className="py-3 pr-4">
                <code>request_decision</code>, <code>get_decision_request</code>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Reading the chosen boards is part of every connection. Everything else
        starts off: the agent has to ask for it and the person has to tick it.
      </p>
      <p>
        Changes work only in the workspaces where the person's role allows
        them. Where they can only read, the agent can only read too, and the
        consent page and Connected agents mark that workspace Read only here.
        Backplane records every change as made by the person, through the
        agent.
      </p>
      <p>
        The resolution center is read only, and reading it works whatever the
        person's role. The agent sees the asks the person tracks from mentions
        and the approvals waiting for them, only in the connection's
        workspaces and boards. Where the person chose some boards, items that
        belong to no board, such as workspace notes and workspace approvals,
        are left out; with All boards, everything in the workspace counts.
        Tracking an ask, closing it and deciding an approval stay in
        Backplane.
      </p>
      <p>
        The permission Ask for decisions as you lets the agent send a decision
        request as the person, in one call and with no confirmation in
        Backplane. Backplane records that the person's agent sent it and
        through which connection, and the person asked sees that too: the
        request shows that the person's agent asked and the name of the
        connection it used. A person's own agent may also ask that same person.
        Only the person asked can answer, signed in to Backplane: no connection
        or API key answers, declines or closes a request. Sending a request
        approves nothing and starts no work. Every request over a connection
        carries a request id, <code>client_request_id</code>, so a retry
        returns the same request and the person is notified once.
      </p>
      <p>
        Every role may grant it. The agent sends and reads decision requests
        only on cards, and on notes that are on a card, of the boards the
        connection reaches; it sends only where the person's role allows
        changes. Requests about a board note that is on no card, or about a
        workspace note, stay in the app and with a personal API key. With{" "}
        <code>resolution:read</code> as well,{" "}
        <code>get_my_resolution_center</code> also lists those requests. A
        connection that has <code>resolution:read</code> without it stays read
        only and shows no decision requests. To add it to a connection made
        earlier, the person opens Connected agents in the account menu, chooses
        Edit access and ticks Ask for decisions as you.
      </p>
      <p>
        Some work stays with people and with local connections that use an API
        key: deleting anything, changing columns and boards, runs and
        approvals. Moving accepted work to Done stays with people: a remote
        agent cannot do it on its own. For the rest, connect the local MCP
        server as described in{" "}
        <a href="../documentation/installing-the-mcp-server">
          Installing the MCP Server in Your Agent Client
        </a>
        .
      </p>

      <h2 id="clients">Nothing to register in advance</h2>
      <p>
        Agents identify themselves with a Client ID Metadata Document: their
        client id is an https URL that the backend reads when a person
        authorizes the connection. There is no client to pre-register, and
        dynamic client registration is not offered. A client that requires a
        pre-registered client id is not supported in this release.
      </p>
      <p>
        Because the backend reads that document itself, it needs outbound HTTPS
        to the internet. It reads only public addresses and does not follow
        redirects.
      </p>

      <h2 id="upgrade">Upgrade with the overlay</h2>
      <p>
        Follow{" "}
        <a href="../documentation/upgrading-backplane">Upgrading Backplane</a>{" "}
        and add the overlay to each command, so mcp-remote is rebuilt from the
        same checkout as the backend and frontend. Volumes and connections are
        kept. The remote MCP's migrations are additive: they create its own
        tables and change no existing ones.
      </p>
      <p>
        An instance installed before this release has an .env copied from the
        older .env.example, which has no REMOTE_MCP_SERVICE_SECRET line.
        Upgrading with the base command works unchanged and the remote MCP
        stays off. Running the overlay without that line stops with
        Compose's message required variable REMOTE_MCP_SERVICE_SECRET is
        missing a value. Add the line once, then run the overlay commands below.
      </p>
      <CodeExample language="bash" title="Add the secret line if .env has none">
        {`grep -q '^REMOTE_MCP_SERVICE_SECRET=' .env ||
  printf '\\nREMOTE_MCP_SERVICE_SECRET=%s\\n' "$(openssl rand -hex 32)" >> .env`}
      </CodeExample>
      <p>
        If the line is already there but empty, paste the output of openssl
        rand -hex 32 into it instead.
      </p>
      <CodeExample language="bash" title="Rebuild and recreate with the overlay">
        {`docker compose -f docker-compose.prod.yml -f docker-compose.remote-mcp.yml build --pull backend frontend mcp-remote
docker compose -f docker-compose.prod.yml -f docker-compose.remote-mcp.yml up -d
docker compose -f docker-compose.prod.yml -f docker-compose.remote-mcp.yml logs backend mcp-remote`}
      </CodeExample>

      <h2 id="switch-off">Switch it off</h2>
      <CodeExample language="bash" title="Return to the base stack">
        {`docker compose -f docker-compose.prod.yml up -d --remove-orphans`}
      </CodeExample>
      <p>
        This recreates the backend with the switch off and the frontend with
        /mcp pointing back at the backend. --remove-orphans removes the old
        mcp-remote container. Even if one were left running, nothing could
        reach it: /mcp goes to the backend, which answers 404, and the backend
        no longer resolves tokens.
      </p>
      <p>
        Connections stay in the database. While the remote MCP is off, people
        can still see and revoke theirs under Connected agents in the account
        menu. When you switch it on again, connections that were not revoked
        and have not expired work again.
      </p>

      <h2 id="older-release">Going back to an older release</h2>
      <p>
        Switching the remote MCP off needs no rollback. Returning to a release
        that predates it is an ordinary rollback: switch it off first, then
        restore the complete pre-upgrade backup as described in{" "}
        <a href="../documentation/upgrading-backplane">Upgrading Backplane</a>.
        An older backend does not recognize the newer migration revisions, so
        its startup migration fails and it does not start against the upgraded
        database.
      </p>

      <h2 id="identity-aware-proxy">Behind an identity-aware proxy</h2>
      <p>
        With Google IAP, oauth2-proxy, Cloudflare Access or a similar gateway in
        front of Backplane, agents cannot pass the proxy's login: they call
        some paths machine to machine, without a browser session. Let these
        paths through to Backplane without the proxy's login. Backplane
        authenticates them itself with OAuth.
      </p>
      <CodeExample language="text" title="Paths agents call without a browser session">
        {`/mcp
/.well-known/oauth-authorization-server
/.well-known/oauth-protected-resource/mcp
/api/mcp/oauth/token
/api/mcp/oauth/revoke`}
      </CodeExample>
      <p>
        Keep the proxy in front of the pages a person uses, including
        /api/mcp/oauth/authorize, /-/connect and /api/mcp/oauth/consent. Those
        are browser steps the person takes while signed in. Responses from /mcp
        may stream, so turn off response buffering on that path and allow long
        reads; the bundled nginx allows 300 seconds.
      </p>

      <h2 id="outside-compose">Wiring it without Compose</h2>
      <p>If you run the services yourself, reproduce what the overlay does:</p>
      <ul>
        <li>
          On the backend, set REMOTE_MCP_ENABLED=true, REMOTE_MCP_SERVICE_SECRET
          and FRONTEND_URL, the public https:// origin.
        </li>
        <li>
          Run backplane-mcp-remote from the mcp-server package of the same
          checkout; mcp-server/Dockerfile builds an image that runs it. Give it
          BACKPLANE_URL (the public origin), VALARIS_API_URL (where it reaches
          the backend privately) and the same REMOTE_MCP_SERVICE_SECRET. It
          listens on MCP_HOST and MCP_PORT, port 8001 by default.
        </li>
        <li>
          On the same public origin, route /mcp to the service, and the two
          discovery paths and /api/mcp/oauth/ to the backend. The bundled
          frontend image does this when MCP_UPSTREAM_URL points at the service.
        </li>
      </ul>
      <CodeExample language="bash" title="Environment for each process">
        {`# Backend
REMOTE_MCP_ENABLED=true
REMOTE_MCP_SERVICE_SECRET=<same value on both>
FRONTEND_URL=https://backplane.example.com

# MCP service (backplane-mcp-remote)
BACKPLANE_URL=https://backplane.example.com
VALARIS_API_URL=http://<private-backend-address>:8000
REMOTE_MCP_SERVICE_SECRET=<same value on both>
MCP_HOST=0.0.0.0
MCP_PORT=8001`}
      </CodeExample>
      <ImportantNote title="Never route the service channel publicly">
        Do not expose /api/internal/ or /api/delegated/ at the public origin.
        Only the MCP service calls them, directly over your private network.
      </ImportantNote>

      <h2 id="troubleshooting">Troubleshooting</h2>
      <ul>
        <li>
          Compose stops with required variable REMOTE_MCP_SERVICE_SECRET is
          missing a value, or the same for BACKPLANE_URL: the variable is empty
          or absent in .env. An .env created before this release has no
          REMOTE_MCP_SERVICE_SECRET line at all; add it as shown in the upgrade
          steps, then run the overlay command again.
        </li>
        <li>
          The backend log says Refusing to start: REMOTE_MCP_ENABLED is on,
          followed by the reason. FRONTEND_URL (BACKPLANE_URL in Compose) must
          be a bare https:// origin with no path, and REMOTE_MCP_SERVICE_SECRET
          must have at least 32 characters.
        </li>
        <li>
          mcp-remote keeps restarting and its log starts with
          backplane-mcp-remote: followed by the variable at fault. Check
          BACKPLANE_URL, VALARIS_API_URL and REMOTE_MCP_SERVICE_SECRET on the
          service.
        </li>
        <li>
          Agents get 503 with the error temporarily_unavailable and a
          Retry-After header: mcp-remote could not get a verdict on their tokens
          from the backend. Agents keep their tokens and retry, so nobody has to
          connect again, but nothing works until the cause is fixed. The
          mcp-remote log names the cause, as in the next three entries.
        </li>
        <li>
          mcp-remote logs remote mcp: backend unreachable, followed by an error
          name: the backend is down, or VALARIS_API_URL does not reach it.
        </li>
        <li>
          mcp-remote logs remote mcp: backend answered HTTP 401: the service and
          the backend hold different REMOTE_MCP_SERVICE_SECRET values. Compose
          passes the same value to both, so this happens only when you wire them
          yourself.
        </li>
        <li>
          mcp-remote logs remote mcp: backend answered HTTP 404: the backend has
          the remote MCP switched off, or VALARIS_API_URL goes through the
          public edge, which refuses /api/internal/. Point VALARIS_API_URL at
          the backend directly.
        </li>
        <li>
          Agents get 429 with the error rate_limited and a Retry-After header,
          and mcp-remote logs remote mcp: backend rate-limited token checks: the
          backend is limiting how often the service may check tokens. Agents
          wait for the Retry-After interval and retry with the same token.
        </li>
        <li>
          /mcp answers 404: the overlay is missing from the command, or the
          frontend was not recreated with it. Run the switch-on command again.
        </li>
        <li>
          The consent page shows an error instead of the workspace choice: the
          agent could not be verified. If the backend logs mcp oauth client
          metadata rejected, it could not read the agent's metadata document;
          check its outbound HTTPS.
        </li>
        <li>
          An agent gets 401 invalid_token and then says its connection is no
          longer authorized: the person revoked it, lost access to every
          workspace it reached, or left it unused for longer than the refresh
          token lifetime. They connect again from the agent. Only a token the backend
          refuses gets 401; a backend that cannot answer gives 503 or 429
          instead.
        </li>
        <li>
          Claude on the web, desktop or phone cannot connect: the origin is not
          reachable from the internet on port 443 with a valid certificate.
        </li>
      </ul>
    </SectionPage>
  );
}
