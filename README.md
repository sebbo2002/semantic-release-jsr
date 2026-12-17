# semantic-release-jsr

[![License](https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square)](LICENSE)

Small `semantic-release` plugin, which adjusts the version in the `jsr.json` file (or
`deno.json`) and executes `jsr publish` to publish the module on jsr.io as well.

## 📦 Install

```bash
# Install via npm
$ npm install -D @sebbo2002/semantic-release-jsr
```

## 🔧 Usage

The plugin can be configured in the [**semantic-release** configuration file](https://github.com/semantic-release/semantic-release/blob/master/docs/usage/configuration.md#configuration):

```json
{
    "plugins": [
        "@semantic-release/commit-analyzer",
        "@semantic-release/release-notes-generator",
        "@sebbo2002/semantic-release-jsr"
    ]
}
```

Please do not forget to set the `id-token` permission in your GitHub action so that `jsr publish`
can access the OIDC ID token for authentication. Optionally, some options can be passed to the
plugin, which are documented [here](https://sebbo2002.github.io/semantic-release-jsr/develop/reference/interfaces/PluginConfig.html).

```json
{
    "plugins": [
        "@semantic-release/commit-analyzer",
        "@semantic-release/release-notes-generator",
        [
            "@sebbo2002/semantic-release-jsr",
            {
                "publishArgs": ["--no-check"]
            }
        ]
    ]
}
```

| Option        | Default              | Description                                                                                       |
| ------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| `allowDirty`  | `true`               | Adds `--allow-dirty` to `jsr publish`, as the version is usually bumped before publishing.        |
| `publishArgs` | `[]`                 | Additional arguments passed to `jsr publish`. `--verbose` is filtered out.                        |
| `cwd`         | `process.cwd()`      | Working directory for `jsr publish` and for resolving `jsr.json`, `deno.json` and `package.json`. |
| `pkgJsonPath` | `<cwd>/package.json` | Path to `package.json`; used when it exists, otherwise only `jsr.json` / `deno.json` are updated. |

## ⚙️ Steps

| Step               | Description                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `verifyConditions` | Runs `jsr publish --dry-run` to test your setup. The `jsr` CLI wrapper downloads and caches the `jsr` binary if required. |
| `prepare`          | Updates the `jsr.json` / `deno.json` files                                                                                |
| `publish`          | Run final `jsr publish` command                                                                                           |
| `fail` / `success` | Retained as no-op hooks for semantic-release compatibility; no longer removes a plugin-managed temporary folder           |

`publishArgs` are passed through to `jsr publish` (with `--verbose` filtered out). By default the plugin adds
`--allow-dirty` to `jsr publish`, as the version is usually bumped before publishing; set `allowDirty: false` to
prevent this (or include `--allow-dirty` in `publishArgs` explicitly).

## 🙆🏼‍♂️ Copyright and license

Copyright (c) Sebastian Pekarek under the [MIT license](LICENSE).
