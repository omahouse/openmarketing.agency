# OMA CLI packages

This directory builds the `oma` command (the compiled [oma-cli](../oma-cli/)) as npm and PyPI packages named `openmarketing.agency`. Both run the same native binary that the standalone CLI release ships.

| Path | Purpose |
| --- | --- |
| `platforms.json` | Release platforms, their npm `os`/`cpu` values, and their wheel tags. |
| `package-readme.md` | README shown on npm and PyPI. |
| `npm/build.mjs` | Builds `openmarketing.agency` plus one `openmarketing.agency-<os>-<cpu>` package per platform. |
| `npm/oma/` | The main npm package: `bin/oma.js` finds the platform package npm installed and runs its binary. |
| `pypi/build.py` | Builds one `py3-none-<platform>` wheel per platform. The binary installs as the `oma` script, with no Python wrapper. |

Both builders take binaries laid out as `DIR/<platform>/oma`, where `<platform>` is `linux-amd64`, `linux-arm64`, `darwin-amd64`, or `darwin-arm64`. Pass the version from `oma-cli/package.json`. Use `--platform` to build a subset. The wheel builder refuses a binary that needs a newer glibc or macOS than its wheel tag claims.

```sh
make build-cli
mkdir -p /tmp/oma-bin/darwin-arm64 && cp oma-cli/dist/oma /tmp/oma-bin/darwin-arm64/
node packages/npm/build.mjs --version 0.2.10 --bin-dir /tmp/oma-bin --out /tmp/oma-npm --platform darwin-arm64
python3 packages/pypi/build.py --version 0.2.10 --bin-dir /tmp/oma-bin --out /tmp/oma-wheels --platform darwin-arm64
```

## Releasing

Pushing an `oma-cli-vX.Y.Z` tag runs `release-npm.yml` and `release-pypi.yml` alongside `release-cli.yml`. Each builds the four binaries on native runners through `cli-binaries.yml`, installs the result, checks that `oma --version` matches, and then publishes. A manual run (`workflow_dispatch`) does everything except publish. Reruns skip versions that are already published.

Registry setup, once:

- **PyPI:** add a trusted publisher (a pending publisher before the first release) for project `openmarketing.agency`, repository `openmarketing-agency/openmarketing.agency`, and workflow `release-pypi.yml`.
- **npm:** the first publish of each of the five packages needs an `NPM_TOKEN` Actions secret with publish rights. After that, add a trusted publisher for workflow `release-npm.yml` on each package and remove the secret. Packages publish with provenance.
