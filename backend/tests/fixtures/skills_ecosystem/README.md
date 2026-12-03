# Skill bundle fixtures (SKX-5)

Two kinds of fixture live here. `.gitattributes` in this folder turns off
line-ending conversion, because `synthetic-crlf/SKILL.md` must stay CRLF.

Do not edit these files. A test that needs a variant builds it in memory.

## Real skills (third-party, licence included)

Copied byte for byte from public repositories. A third-party skill is kept
here only if its own licence file sits in its folder. Text files only.

| Folder | Upstream repo @ commit | Path in repo | Licence | Hard case |
| --- | --- | --- | --- | --- |
| `canvas-design` | anthropics/skills @ e4bb5d96 | `skills/canvas-design` | Apache-2.0 (`LICENSE.txt`) | plain one-line description |
| `docx` | anthropics/skills @ e4bb5d96 | `skills/docx` | Apache-2.0 (`LICENSE.txt`) | double-quoted description, depth-5 paths |
| `claude-api` | anthropics/skills @ e4bb5d96 | `skills/claude-api` | Apache-2.0 (`LICENSE.txt`) | `\|-` block description of 1,068 characters, 105 KB SKILL.md |
| `web-artifacts-builder` | anthropics/skills @ e4bb5d96 | `skills/web-artifacts-builder` | Apache-2.0 (`LICENSE.txt`) | two 100755 shell scripts |
| `linear` | openai/skills @ 49f948fa | `skills/.curated/linear` | Apache-2.0 (`LICENSE.txt`) | `metadata` map, `agents/openai.yaml` |

Left out of the real skills, to keep the set small:

- `canvas-design`: only `SKILL.md` and `LICENSE.txt` (81 files omitted, mostly fonts).
- `docx`: `SKILL.md`, `LICENSE.txt` and four small files, one at depth 5 (55 files omitted, including a 237 KiB `.xsd`; the cap tests build a file of that size in memory).
- `claude-api`: only `SKILL.md` and `LICENSE.txt` (94 files omitted).
- `web-artifacts-builder`: `scripts/shadcn-components.tar.gz` omitted (binary).
- `linear`: `assets/linear.png` omitted (binary).

## Synthetic skills

Written from scratch for these tests, under this repository's licence. The
subject matter is invented and the prose is original; none of it is taken
from a published skill. Each one reproduces a shape seen in the wild.

| Folder | What it exercises |
| --- | --- |
| `synthetic-quoted-fields` | double-quoted `name` and `description`, with escaped quotes inside the description |
| `synthetic-same-name-first`, `synthetic-same-name-second` | two different skills whose frontmatter carries the same `name` |
| `synthetic-executable-scripts` | a shell and a Python script, each with a shebang, that need mode 0755 |
| `synthetic-display-name` | a display-style `name` (`Lanternfish`) that is not a slug |
| `synthetic-invalid-slug-name` | a `name` that can never be a slug (leading hyphen) and an unknown `requires` map |
| `synthetic-many-files` | 157 files with nested `SKILL.md` files and a `name` that differs from the directory |
| `synthetic-next-line-description` | a plain `description` written on the lines after the key, plus `license` and `metadata` |
| `synthetic-crlf` | CRLF line endings on every line |

`synthetic-many-files` holds only its root `SKILL.md` and `file-list.tsv`, a
generated list of 157 invented paths with a byte size each (745,509 bytes in
total, 11 nested `SKILL.md`). Tests rebuild the bundle from the list with
placeholder content of the listed size.

The two scripts in `synthetic-executable-scripts/scripts/` are mode 0755 on
disk. Tests name these paths explicitly and never read the mode from disk.
