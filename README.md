# forum

Local development runs through [`devctl`](https://github.com/hkyss/devctl) + Docker Compose.

## Quick Start

```bash
cp .env.example .env
devctl make setup   # install dependencies
devctl up           # boot the stack
```

```text
http://forum.localhost
```

## Commands

Lifecycle is owned by `devctl`; the Makefile keeps project-specific commands:

```text
devctl up | down | restart | status | logs | exec | open

devctl make help              Full command surface
devctl make setup             Create .env, install dependencies
devctl make verify            smoke + lint + format check + typecheck + test
devctl make skeleton.update   Pull skeleton improvements into this project (to=<tag>)
devctl make qa                verify + audits
devctl make fix               Apply automatic formatting
```

## Docs

- [docs/README.md](docs/README.md)
