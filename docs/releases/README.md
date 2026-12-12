# Release artifacts

Backplane versions its distributions independently:

| Distribution | Tag | Artifacts |
| --- | --- | --- |
| Platform | `platform-v<VERSION>` | Source archive, `release.json`, `SHA256SUMS` |
| Runner | `v<version>` | Native binaries, checksums, GHCR image |
| MCP server | `mcp-server-v<version>` | PyPI wheel and source distribution |

The root `VERSION` identifies the platform distribution. Package metadata inside the monorepo describes individual packages and need not share that version. A platform release does not automatically republish runner or MCP packages.

Advance the runner’s generated `uvx` pin in a separate PR after a clean installation of the published MCP package from PyPI succeeds. Update the qualified runner version in the MCP release test in that PR.

Platform bundles contain the exact tracked source at a public commit. The manifest records that commit, its tree, and the archive's SHA-256. Production Compose builds the frontend and backend from this source. No prebuilt platform container images are implied by the source release.

To prepare an archive from a clean public checkout, using Python 3.12 or later:

```sh
python3 scripts/platform-release.py package --tag "platform-v$(cat VERSION)" --output /tmp/backplane-release
cd /tmp/backplane-release
sha256sum --check SHA256SUMS
```

On macOS, use `shasum -a 256 -c SHA256SUMS`. Packaging excludes untracked files and does not create a tag, publish a release, or claim that tests passed. Keep qualification results for the exact commit separately.

## Changelog and release notes

[`CHANGELOG.md`](../../CHANGELOG.md) is the one record of public changes for all three distributions. Each release has an entry whose anchor is its tag (`#platform-v0.1.3-preview.1`, `#v0.8.5`, `#mcp-server-v0.9.1`), and the MCP server keeps its detailed per-tool history in [`mcp-server/CHANGELOG.md`](../../mcp-server/CHANGELOG.md). Release workflows refuse a tag without a dated entry and render the GitHub release body from that entry plus the component footer in this directory, with links pinned to the tag:

```sh
python3 scripts/platform-release.py check-changelog --tag v0.8.5
python3 scripts/platform-release.py release-notes --tag v0.8.5 --output /tmp/notes.md
```

A tagged release still awaiting publication carries `TODO(publish-date)` instead of its date; `check-changelog` refuses it until the date is filled in. A runner or MCP release is dated when its downloads or PyPI package go live, which can precede its public tag; the entry may come before the tag, but a public component tag never lacks an entry (release preparation refuses that).

## Recommended MCP server version

`backend/app/data/mcp_release.json` names the `backplane-mcp` version a platform release recommends. The connection wizard writes that version into new configurations, and the platform tells older installations to update to it. It must name a version that is already on PyPI: a recommendation for a package nobody can install breaks new connections and sends agents to a version that does not resolve.

So an MCP release takes two steps. First publish the package (`mcp-server-v<version>` tag, PyPI). Then raise `recommended_version` to it in a following change, which the next platform release carries. A test in `mcp-server/tests/` keeps the value at the current MCP version or the one before it.

Operators can override the value with `MCP_RECOMMENDED_VERSION`, or set it to `off` to recommend nothing.

## Tags

Release tags must identify commits already included in public `main`. Platform tag workflows run CI and the fresh-clone Quickstart before packaging. A permitted publication creates a draft GitHub release for review; maintainers publish that draft separately.

Publishing requires the repository variable `PUBLIC_RELEASES_ENABLED=true` and a configured environment: `platform-release`, `runner-release`, or `pypi`. Before enabling publication, maintainers must configure required reviewers, restrict each environment to its component's tags, protect release tags from replacement/deletion, and align PyPI's trusted publisher with the `pypi` environment. Merely naming an environment in YAML does not configure its protections. See [GitHub's environment setup](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) and [PyPI trusted publishing setup](https://docs.pypi.org/trusted-publishers/adding-a-publisher/).

Tags and published package versions are immutable release identities. Fixes ship as new versions; do not replace an existing version's artifacts. Reverting an application version must also account for database migration compatibility and backups.
