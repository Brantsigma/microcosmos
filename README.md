<p align="center">
  <img src="branding/cosmicchoice-logo.webp" alt="CosmicChoice" width="160"><br>
  Um projeto <b>CosmicChoice</b>
</p>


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
[VISION](docs/VISION.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [GENESIS](docs/GENESIS.md) · [VISUAL](docs/VISUAL.md) · [EXECUTÁVEL](docs/EXECUTAVEL.md) · [REVIEW](docs/REVIEW.md).

**Etapa atual: Experiment 001 completo (motor 0.6.0-diorama).** Adam e Eve vivem
num jardim em diorama 2.5D (vale com rio, cachoeira, lago, alagado, matas,
clareiras e trilhas), com plantas de propriedades ocultas, clima e dois animais. Mente local (sem LLM): percepção, crenças, aversão aprendida, emoções,
memória, decisão, capacidades que melhoram com a prática, relações e uma
protolinguagem que surge do jogo de nomeação. Como observar:
[docs/EXPERIMENT-001.md](docs/EXPERIMENT-001.md).

### Abrir sem mexer no código

No Windows, instale o executável a partir das
[releases](https://github.com/Brantsigma/microcosmos/releases): ele se atualiza sozinho
a cada versão nova publicada pelo GitHub Actions. Passo a passo em
[docs/EXECUTAVEL.md](docs/EXECUTAVEL.md).

### Requisitos (para desenvolver)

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
npm run calibrate -- 8 14     # 8 universos de laboratório por 14 dias, com resumo
```

### Onde fica o universo

O Experiment 001 é salvo em `universes/experiment-001.mcosmos`, dentro da pasta de
dados do aplicativo (no Windows, `%APPDATA%/microcosmos`). Apagar esse arquivo
encerra aquele universo para sempre; o próximo Genesis cria outro, com semente nova.
O universo de teste da fundação (`genesis.mcosmos`, sem habitantes) fica guardado
e não é mais aberto.

### Estrutura

```
app/            Electron: processo principal e preload
src/core/       relógio de passo fixo, aleatoriedade por domínio, eventos, estado, laço da simulação
src/world/      WORLD ENGINE: terreno, plantas, clima, luz, fauna
src/entities/   ENTITY ENGINE: corpo, percepção, execução de ações
src/cognition/  COGNITIVE ENGINE: crenças, decisão, planejamento, capacidades, parte social da mente
src/emotions/   avaliação emocional
src/memory/     memória episódica e consolidação
src/social/     SOCIAL ENGINE: relações, jogo de nomeação, marcos do encontro
src/persistence SQLite: diário, snapshots, metadados do universo
src/simulation/ Genesis, população, runner, progressão offline, visões do observador
src/sim-host/   processo de simulação (utility process, sem janela)
src/observatory Observatório (React + Three.js)
scripts/        headless e calibração
tests/          testes do motor
```

---
