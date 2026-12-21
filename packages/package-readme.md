# OMA CLI

This package installs the `oma` command, the CLI for [Open Marketing Agency (OMA)](https://openmarketing.agency).

```sh
npm install -g openmarketing.agency    # npm
pipx install openmarketing.agency      # PyPI (or: uv tool install openmarketing.agency)
oma --version
```

The package includes prebuilt binaries for Linux and macOS (macOS 13 or later) on x64 and arm64. To upgrade, use the package manager you installed it with. `oma cli upgrade` manages only standalone installs in `~/.local/bin`.

OMA also needs Docker Engine with Compose v2. Run `oma install` and then `oma start` from a project directory. See the [OMA CLI guide](https://github.com/openmarketing-agency/openmarketing.agency/blob/main/oma-cli/README.md) for setup and hosting.
