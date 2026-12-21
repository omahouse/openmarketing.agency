# OMA CLI packages

This directory builds the `oma` command (the compiled [oma-cli](../oma-cli/)) as npm and PyPI packages named `openmarketing.agency`. Both run the same native binary that the standalone CLI release ships.

| Path | Purpose |
| --- | --- |
| `platforms.json` | Release platforms, their npm `os`/`cpu` values, and their wheel tags. |
| `package-readme.md` | README shown on npm and PyPI. Images use their path in this repository; `readme.py` serves them from R2. |
| `readme.py` | Renders `package-readme.md` with each image at a content-addressed R2 URL under `oma-cli/readme/`; `--upload` uploads the images first (release CI). |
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

Without `--readme`, both builders ship `package-readme.md` as is, with repository image paths. To ship what a release ships, render it first and pass `--readme /tmp/README.md` to each builder:

```sh
python3 packages/readme.py --out /tmp/README.md
```

## Releasing

Running `release-cli.yml` by hand on an `oma-cli-vX.Y.Z` tag (`gh workflow run release-cli.yml --ref oma-cli-vX.Y.Z`) releases the CLI; pushing the tag starts nothing. Its `npm` and `pypi` jobs package the four binaries that its `build` job compiled and tested on native runners, install the result, checks that `oma --version` matches, and then publishes. A run on a branch does everything except publish. Reruns skip versions that are already published.

Registry setup, once:

- **PyPI:** add a trusted publisher (a pending publisher before the first release) for project `openmarketing.agency`, repository `useoma/openmarketing.agency`, and workflow `release-cli.yml`.
- **npm:** the first publish of each of the five packages needs an `NPM_TOKEN` Actions secret with publish rights. After that, add a trusted publisher for workflow `release-cli.yml` on each package and remove the secret. Packages publish with provenance.
