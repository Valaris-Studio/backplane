// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Content verified against backend/app/services/skills/skill_service.py
// (limits, save, restore, archive, discard semantics), skills/manifest.py
// (frontmatter), skills/import_service.py + import_sources.py + export.py,
// services/skills_policy.py (who can manage skills),
// repositories/skills/skill.py (effective set),
// runner/internal/workloop/kind_skills_setup.go + skills_materialize.go +
// loopmode.go (materialization contract), runner/internal/llm/skills_locator.go
// (provider discovery paths), mcp-server/src/valaris_mcp/tools/skills.py +
// toolsets.py (the MCP surface and default hand), and the Skills page UI in
// frontend/src/features/skills (library, import, update check, guide).

import { SectionPage } from "../shell/SectionPage";
import {
  CodeExample,
  HonestRemark,
  ImportantNote,
  ProTip,
} from "../callouts";

export function CoreConceptsSkills() {
  return (
    <SectionPage title="Skills" eyebrow="Core Concepts">
      <p>
        A <strong>skill</strong> is a method your agents can follow, written
        once and reused: a debugging routine, a release checklist, a set of
        conventions. Each skill is a folder with a <code>SKILL.md</code> file
        and optional support files. The file opens with YAML frontmatter:{" "}
        <code>name</code> and <code>description</code> give the skill its
        identity, and <code>toolsets:</code> names the toolset ids its
        guidance assumes are loaded. The body is plain markdown, the same open
        convention coding agents already discover in project directories. The
        platform stores every file verbatim and never parses, rewrites or
        summarizes a skill body.
      </p>

      <CodeExample language="markdown" title="A minimal SKILL.md">
        {`---
name: release-checklist
description: How to cut a release without missing the changelog or the tag.
toolsets: [cards, notes]
---

# Release checklist

1. Update CHANGELOG.md with every merged PR since the last tag.
2. Run the verification script with \`bash scripts/verify.sh\`.
3. Tag, push, and paste the verification output into the release card.`}
      </CodeExample>

      <h2 id="the-skills-page">The Skills page</h2>
      <p>
        The Skills page lists everything in one place, under three headings:{" "}
        <strong>In this workspace</strong>, <strong>Built-in catalog</strong>{" "}
        and <strong>Suggested sources</strong>. One search box, focused with{" "}
        <code>/</code>, filters all three by name, slug, description and
        declared toolsets; a suggested source also matches through the skills
        it contains. Paste a GitHub repository, such as{" "}
        <code>owner/repo</code>, and the list offers to look for skills in it.
        The selected skill, catalog entry or source is part of the page
        address, so a link opens the same one for someone else.
      </p>
      <p>A chip on a workspace skill shows where it stands:</p>
      <ul>
        <li>
          <strong>Draft</strong>: saved but not published. No agent receives
          a draft.
        </li>
        <li>
          <strong>New draft</strong>: published, with a newer draft waiting
          to be published.
        </li>
        <li>
          <strong>Proposed</strong>: saved by an agent and waiting for a
          person to approve it.
        </li>
        <li>
          <strong>Archived</strong>: hidden from the list unless you turn on
          Show archived.
        </li>
      </ul>
      <p>
        A skill imported from GitHub carries a GitHub mark, and its{" "}
        <strong>Origin</strong> names the repository and, for each import, the
        commit and the branch or tag it came from. Activating a catalog entry
        copies it into the workspace and publishes it. From then on it is
        workspace content, versioned like any other skill, and editing it does
        not change the catalog.
      </p>
      <p>
        <strong>How skills work</strong>, at the top of the page, opens a
        short guide with two tracks: in your own agent sessions and in
        automated runs. Each step comes with a prompt you can copy into your
        agent. The guide opens by itself while the workspace has no skills,
        and you can collapse it or hide it.
      </p>
      <p>
        Each skill has a <strong>Use this skill</strong> panel with the same
        choices for that one skill: a prompt that asks your agent to install
        it, the .zip to unpack into your agent&apos;s skills folder, a link to
        bind it on a board, and a prompt that improves it with what a session
        taught your agent. A skill with no published version says so instead,
        because agents cannot use it yet.
      </p>

      <h2 id="who-can-manage-skills">Who can manage skills</h2>
      <p>
        The workspace setting <strong>Who can manage skills</strong> decides
        who can create, edit, publish, restore, archive and bind skills, and
        approve what agents propose. With{" "}
        <strong>Admins and owners only</strong>, the default, members can read
        skills and import drafts, which an admin or owner has to publish. With{" "}
        <strong>Members, admins and owners</strong>, members can do all of it.
        Viewers can only read. Under either setting, agents never publish on
        their own. An admin or owner changes the setting in workspace
        settings, from a signed-in browser session; an API key cannot change
        it.
      </p>
      <p>
        Retiring a skill is a <strong>soft archive</strong>, never a delete.
        An archived skill keeps serving the boards already bound to it, so a
        working pipeline does not change because someone tidied the library.
        Until it is unarchived it cannot be bound to another board, take new
        proposals or be checked for updates.
      </p>

      <h2 id="versions-and-bindings">Versions and bindings</h2>
      <p>
        Versions are integers, each carrying a content hash over the
        bundle&apos;s files. A published version is immutable: fixing a typo
        means publishing the next version, and the hash is what lets you prove
        byte-for-byte which method an agent was given. Drafts and pending
        proposals exist alongside published versions but are never served.
      </p>
      <p>
        Every skill keeps its history: who saved each version, with which
        kind of credential and why, and a per-file diff between two versions.
        Restoring an earlier published version publishes its files as a new
        version, so history only grows. A change names the version it was
        made on. If a newer version has been published since, the change is
        refused with a 409 and nothing is overwritten. Any version can be
        downloaded as a zip of exactly the stored files.
      </p>
      <p>A board&apos;s relationship to a skill has three states, set in the board&apos;s settings:</p>
      <ul>
        <li>
          <strong>Unbound</strong>, the default: the skill does not reach the
          board.
        </li>
        <li>
          <strong>Bound</strong>: agents on this board receive the skill.
        </li>
        <li>
          <strong>Bound, turned off</strong>: the binding and its pin stay on
          the board, but nothing is sent to agents.
        </li>
      </ul>
      <p>
        A binding either follows <strong>Latest published</strong>, which
        moves to each new version as it is published, or is pinned to one
        version, which does not change until someone changes it in the board
        settings.
      </p>
      <p>
        The board&apos;s <em>effective set</em>, what agents actually receive,
        follows from three rules: only bindings that are turned on count; the
        pinned version is used when there is a pin, otherwise the latest
        published version; and a binding that resolves to no published
        version drops out. A skill that only has drafts, or a pin at a version
        that is not published, reaches no run.
      </p>

      <h2 id="how-skills-reach-agents">How skills reach agents</h2>
      <p>
        The runner <strong>pre-materializes</strong> the board&apos;s
        effective set into the working tree before the LLM launches, at each
        coding agent&apos;s own discovery path:{" "}
        <code>{"<repo>"}/.claude/skills/</code> for Claude Code,{" "}
        <code>{"<repo>"}/.codex/skills/</code> for Codex. Files are written
        verbatim; the agent finds them the way it finds any project-local
        skill. Nothing is spliced into a prompt, and the runner has no opinion
        about what a skill says.
      </p>
      <p>
        In a pipeline, that copy happens in the <code>skills_setup</code>{" "}
        lifecycle step: after <code>git_setup</code>, because it needs the
        clone, and before the <code>llm</code> step, because the agent must
        see the files at launch. In{" "}
        <a href="../documentation/loop-mode">loop mode</a> no step is needed:
        the effective set is fetched again at the top of every iteration, so a
        newly bound skill or a version change is live on the next iteration
        with no restart, and a skill that was unbound or turned off is removed
        from the loop working directory before the next session starts.
      </p>
      <ImportantNote title="Stored pipelines predating skills need the step added">
        A pipeline config saved before the skills registry existed has no{" "}
        <code>skills_setup</code> step, and the platform does not inject one.
        Bind all the skills you want: nothing materializes until you add the
        step to each role&apos;s lifecycle in the{" "}
        <a href="../documentation/pipeline-builder">pipeline builder</a>.
      </ImportantNote>
      <p>
        Materialized skills never land in diffs or PRs. The runner appends the
        skills directory to <code>.git/info/exclude</code> before writing the
        first file, refuses to overwrite any path the repository already
        tracks, and removes exactly the directories it wrote during cleanup. A
        skill leaking into a commit would put workspace content into a
        customer PR.
      </p>
      <p>
        Your own agent sessions skip materialization: <code>list_skills</code>{" "}
        returns the workspace library, or with a board id that board&apos;s
        effective set, and <code>get_skill</code> returns each file, with long
        text files truncated and binary files listed without their content;
        called again with a file&apos;s <code>file_path</code>, it returns that
        file whole. Your agent installs a skill by fetching every file whole
        and writing it into its own skills folder unchanged; the guide and Use
        this skill give you the prompt that asks it to.
      </p>

      <h2 id="toolsets-enforce-skills-guide">Toolsets enforce, skills guide</h2>
      <p>
        No client can scope an MCP listing from a skill. A skill&apos;s{" "}
        <code>allowed-tools</code> is a pre-approval hint some agents honour;
        it never removes a tool from what the server lists. The toolset is
        what the server lists and allows: <code>VALARIS_MCP_TOOLSETS</code>{" "}
        decides the hand, and a tool outside it cannot be listed or called.
        See the <a href="../documentation/mcp-toolsets">MCP Toolsets</a>{" "}
        reference.
      </p>
      <p>
        A skill declares the hand it plays in. <code>toolsets:</code> in the
        frontmatter names the toolset ids the skill was written for, so a
        reader, and the platform, can tell whether the guidance and the
        session&apos;s hand agree. The platform warns in two places: the
        Skills page flags a skill whose text names tools outside its declared
        toolsets, and board settings flag a bound skill that expects tools the
        board&apos;s loop does not allow. Neither warning changes what is
        served.
      </p>
      <p>
        The runner never parses <code>SKILL.md</code>. It materializes the
        files verbatim; the declaration is validated when a version is stored
        and read from SKILL.md whenever the skill is served, shown to people,
        never enforced on an agent.
      </p>

      <h2 id="writing-and-saving-skills">Writing and saving skills</h2>
      <p>
        On the Skills page, <strong>New skill</strong> opens the editor: write
        SKILL.md, add text files beside it if the method needs them, and
        create the skill. <strong>New version</strong> starts from the latest
        version&apos;s files, and <strong>Save draft</strong> keeps your edits
        as a new draft. Either way the result is a draft: publish it from the
        skill&apos;s history when it is ready. Both need someone who can
        manage skills.
      </p>
      <p>
        Over MCP, <code>save_skill</code> creates a skill or saves a new
        version in one call. For a new skill, send the whole bundle. For an
        existing one, send the <code>base_version</code> you read, the files
        to add or replace, and <code>delete_paths</code> for the files to
        drop. What happens next depends on the key. A person who can manage
        skills publishes at once, and a person who cannot is refused; a
        runner&apos;s key never publishes, and its save becomes a proposal.
      </p>
      <p>
        <code>restore_skill</code> republishes an earlier version,{" "}
        <code>get_skill</code> returns history and diffs, and{" "}
        <code>import_skill</code> brings in a skill from GitHub. The prompts{" "}
        <code>skill_from_thread</code> and <code>improve_skill</code> take an
        agent from a conversation to a saved skill. Reading and{" "}
        <code>save_skill</code> are in the default hand. The other skill tools
        sit in the <code>skills</code> toolset, so enable it first; among them
        are <code>restore_skill</code>, <code>import_skill</code> and the
        binding tools.
      </p>

      <h2 id="import-from-github">Import from GitHub</h2>
      <p>
        <strong>Import</strong>, on the Skills page, copies a skill from a
        public GitHub repository into an unpublished draft. Paste{" "}
        <code>owner/repo</code>, <code>owner/repo@ref</code> or a github.com
        link to a repository, a folder or a <code>SKILL.md</code>, or pick one
        of the suggested sources. The dialog reads the repository at one
        commit and lists the skills it finds; choose one and import it as a
        draft. Nothing is cloned and nothing is run. Members can import under
        either setting, because a draft reaches no agent until someone who
        can manage skills publishes it.
      </p>
      <p>
        The draft has already landed when the review opens. The review shows
        the files that were kept and those left out, with the reason; the
        license, when the source states one; the links and shell commands
        found in the skill&apos;s text, which nothing has opened or run; and
        any frontmatter fields outside the Agent Skills format, which are kept
        as they are. From there, <strong>Publish</strong> (offered only to
        people who can manage skills), <strong>Keep as draft</strong> and
        publish it later from the skill&apos;s history, or{" "}
        <strong>Discard draft</strong>.
      </p>
      <p>
        Discarding removes the unpublished draft, and its version number is
        never issued again. When the draft was the skill&apos;s first import,
        the skill goes with it and its name is free to import again; a later
        draft leaves the earlier versions as they are. You can discard a draft
        you imported yourself even if you cannot manage skills. The last
        version of an archived skill cannot be discarded.
      </p>
      <p>
        A skill over the bundle limits below is not refused outright: the
        dialog lets you leave files out and import the rest. Files over
        the per-file limit are left out and listed, and the draft says it is
        missing files the original has. A <code>SKILL.md</code> over that
        limit is refused, and so are file names a Windows runner cannot write
        until you leave them out. Private repositories, symbolic links,
        submodules and Git LFS files are refused. Listing a repository,
        importing a skill and checking for updates each count toward a limit
        of 10 requests a minute and 60 an hour per person, and a large
        repository can take up to a minute to read.
      </p>
      <p>
        The suggested sources are a list the server provides. A self-hosted
        instance can replace it with its own file through{" "}
        <code>SKILLS_IMPORT_SOURCES_FILE</code>, or turn import off with{" "}
        <code>SKILLS_IMPORT_ENABLED</code>; see{" "}
        <a href="../documentation/environment-variables">
          Environment Variables
        </a>
        .
      </p>

      <h2 id="updates-from-the-source">Updates from the source</h2>
      <p>
        An import is a copy: nothing changes when the source repository does,
        and nothing checks it on its own. On an imported skill,{" "}
        <strong>Check for updates</strong> asks GitHub once, when pressed, and
        the answer stays on the skill for everyone who opens it, with who
        checked and when. The answer is one of three: up to date with the
        branch or tag the skill came from; the source has changed since the
        import; or the source is gone, because the repository is missing or
        private, the branch or tag no longer exists, or the skill is no longer
        at its path. A skill whose source is gone keeps working; it just
        receives no updates.
      </p>
      <p>
        When the source has changed, <strong>Get update as draft</strong>{" "}
        imports it again as a new draft version and opens the same review,
        with the changes since the earlier version. The published version
        stays published until you publish the new one, and boards pinned to a
        version do not move. A skill imported from a fixed commit has nothing
        to check: import it again from a branch or tag to follow the source.
        Anyone who may import may check; everyone else reads the last answer.
      </p>

      <h2 id="the-self-improvement-loop">The self-improvement loop</h2>
      <p>
        Skills are the platform&apos;s mechanism for compounding what agents
        learn. The loop runs like this: a runner-bound agent works a card and,
        along the way, works out something durable, such as a debugging method
        that actually found the bug, a migration recipe that survived review
        or a convention the codebase enforces the hard way. Instead of letting
        that die with the session, the agent distills the method into a bundle
        and calls <code>save_skill</code>. A runner never publishes, so the
        save becomes a proposal.
      </p>
      <p>
        The proposal opens a scored request in the{" "}
        <a href="../documentation/approvals">approvals queue</a> under the{" "}
        <code>skill_publication</code> category, base risk 60. That is far
        above the auto-approve threshold by design, because skill content
        steers every future agent session that receives it. It can
        never auto-approve. Someone who can manage skills reads the proposed files
        and decides, on the skill or in Approvals, and approving is the act
        that publishes the version. Approvals offers Decide on these requests
        only to people who can manage skills under the workspace&apos;s
        setting; everyone else sees that the request needs someone who can.
        Once published, boards that follow the latest version receive it on
        their next run, and pinned boards do not change. Rejecting keeps the
        currently published version, or nothing, in place.
      </p>
      <p>
        <strong>
          Runners propose; people who can manage skills decide what is
          published.
        </strong>{" "}
        That split is the whole design: a runner can suggest as often as it
        learns, but the knowledge that steers future sessions only changes
        with a person&apos;s name on the decision.
      </p>
      <p>
        <code>propose_skill</code>, the older call that only proposes, still
        works for runner keys. The platform refuses it from any other key with
        a 403. From backplane-mcp 0.10.1, a person&apos;s session that calls{" "}
        <code>propose_skill</code> is handed over to <code>save_skill</code>,
        which publishes at once for someone who can manage skills.
      </p>
      <p>
        Boards can opt out: <code>skills_proposal_enabled</code>, shown as
        Skill proposals in the board&apos;s loop settings, is on by default.
        Switch it off and the backend refuses runner proposals for that board
        and removes <code>save_skill</code> and <code>propose_skill</code>{" "}
        from the loop&apos;s tool allowlist. Use it for boards whose loops
        should consume skills but never suggest new ones.
      </p>
      <ProTip title="Tell the prompt what qualifies as a skill">
        The proposals worth approving are methodologies: reusable procedure
        that would help a different agent on a different card next month. If
        your loop prompt asks for skill proposals, say what does not qualify:
        status updates, card-specific context, and anything the board
        definition already covers belong on the board, not in the library.
      </ProTip>

      <h2 id="files-and-limits">Files and limits</h2>
      <p>
        A bundle holds at most 128 files, 512 KiB per file and 8 MiB in
        total. A <code>SKILL.md</code> folder written for another agent is
        accepted as it is: the manifest needs readable frontmatter with a{" "}
        <code>name</code> and a <code>description</code>, and anything else
        unusual is reported as a warning, not refused. Binary files are
        stored and delivered byte for byte. The executable bit is kept: the
        runner writes an executable file as <code>0755</code> and every other
        file as <code>0644</code>. A script stored without the bit still needs
        an interpreter: <code>bash scripts/check.sh</code>.
      </p>
      <HonestRemark title="What the editor and older clients cannot do">
        The browser editor writes text files and keeps or removes the binary
        files a version already has. Binary files can only arrive through an
        import or an agent&apos;s save_skill. Runners and MCP clients released
        before binary files are refused on any skill that contains one, and
        must be updated before they can receive it.
      </HonestRemark>
    </SectionPage>
  );
}
