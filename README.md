# MICROCOSMOS

**Create a universe. Introduce life. Observe evolution.**

MICROCOSMOS is an experimental artificial civilization simulator focused on exploring autonomy, learning, communication, social interaction, and emergent behavior.

Inside a persistent virtual world, autonomous inhabitants begin with no knowledge of their environment. Through exploration, experimentation, memory, and interaction, they gradually develop an understanding of the world around them.

The goal is to observe how individual experiences can lead to discoveries, relationships, shared knowledge, communication systems, and eventually the emergence of an artificial civilization.

### Core Concepts

- **Autonomous Agents** — inhabitants with individual identities, memories, motivations, and decision-making systems.
- **Emergent Behavior** — complex social phenomena arising from simple interactions and underlying rules.
- **Learning & Discovery** — inhabitants acquire knowledge through experience rather than receiving predefined information.
- **Social Evolution** — communication, relationships, cooperation, and collective knowledge develop over time.
- **Persistent Worlds** — each universe maintains its own history and continues evolving beyond individual observation.
- **Experimental Observation** — tools to inspect inhabitants, analyze decisions, compare timelines, and study different evolutionary outcomes.

MICROCOSMOS is not designed simply as a conventional game. It is an ongoing experiment in artificial life, autonomous intelligence, and the possibilities of emergent virtual civilizations.

**The ultimate goal is to create a world that doesn't simply follow a story, but develops its own.**

---

## Desenvolvimento

Projeto privado e experimental. Documentos de base em [`docs/`](docs/):
[VISION](docs/VISION.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [GENESIS](docs/GENESIS.md) · [REVIEW](docs/REVIEW.md).

**Etapa atual: G0 — Fundação.** Um universo vazio cujo relógio avança, que é salvo
em disco e continua vivendo com o programa fechado (progressão offline).

### Requisitos

- Node.js 22.13 ou mais novo (recomendado: 24)
- Windows, macOS ou Linux

### Comandos

```bash
npm install          # instala dependências (inclui o Electron)
npm run dev          # abre o MICROCOSMOS em modo de desenvolvimento
npm test             # testes do motor
npm run typecheck    # checagem de tipos
npm run build        # build de produção em out/
npm run headless -- universo.mcosmos 30 --lab minha-semente   # roda 30 dias sem janela
```

### Onde fica o universo

O universo canônico é salvo em `universes/genesis.mcosmos`, dentro da pasta de
dados do aplicativo (no Windows, `%APPDATA%/microcosmos`). Apagar esse arquivo
encerra aquele universo para sempre; o próximo Genesis cria outro, com semente nova.

### Estrutura

```
app/            Electron: processo principal e preload
src/core/       relógio de passo fixo, aleatoriedade por domínio, eventos, estado, laço da simulação
src/world/      WORLD ENGINE (G0: ciclo de dia e noite)
src/persistence SQLite: diário, snapshots, metadados do universo
src/simulation/ Genesis, runner (tempo real → ticks), progressão offline
src/sim-host/   processo de simulação (utility process, sem janela)
src/observatory Observatório (React)
tests/          testes do motor
```
