# MICROCOSMOS — Arquitetura

> Versão 0.2 · 13/12/2026 · atualizada com as decisões do Brant e a revisão final (ver REVIEW.md)
> Marcadores: **[DECISÃO]** já combinado · **[SUPOSIÇÃO]** escolha minha, revisável · **[ABERTO]** precisa da sua decisão

---

## 1. Visão geral

```
┌──────────────────────── Electron ────────────────────────┐
│  Processo de renderização (React + TS + Three.js)        │
│  OBSERVATORY: cena 3D, linha do tempo, inspetor, métricas│
│        ▲ snapshots/deltas (somente leitura)   │ comandos │
│        │                                       ▼ do criador│
│  ─────────────── canal IPC (MessagePort) ───────────────  │
│        │                                       │          │
│  Processo de simulação (Node, utility process, headless) │
│  ┌──────────── Núcleo: Relógio · Estado · RNG · Eventos ─┐│
│  │ WORLD → ENTITY → COGNITIVE → (ação) → SOCIAL → EVOLUTION││
│  └────────────────────────────────────────────────────────┘│
│        │ diário de eventos + snapshots      │ fila LLM     │
│     SQLite (arquivo por universo)        Ollama (local)    │
└──────────────────────────────────────────────────────────┘
```

Três decisões estruturais sustentam tudo:

1. **A simulação roda separada da interface.** Ela é um processo headless que não sabe que existe Three.js. Isso permite rodar a 100x, rodar sem janela (progressão offline, testes, experimentos em lote) e trocar a visualização sem tocar na simulação.
2. **Os seis motores compartilham um único estado de mundo**, mas cada um só escreve nas partes que possui. A comunicação entre eles é por estado compartilhado (leitura) e por eventos (efeitos).
3. **O criador só afeta o universo por uma fila de comandos.** Cada comando vira um evento registrado. Não existe "atalho" que mude o estado sem deixar rastro.

## 2. Stack **[DECISÃO]**

| Camada | Tecnologia | Observação |
|---|---|---|
| Desktop | Electron | Simulação em *utility process*; UI no renderer |
| Interface | React + TypeScript | Painéis, inspetor, linha do tempo |
| 3D | Three.js (via react-three-fiber **[SUPOSIÇÃO]**) | Só visualização; nenhuma regra mora aqui |
| Simulação | TypeScript puro | Sem dependência de DOM; testável em Node |
| Persistência | SQLite via `node:sqlite` nativo **[DECISÃO de G0]** | Um arquivo `.mcosmos` por universo, modo WAL. Sem módulo compilado: funciona igual no Node 22.13+ e no Electron 45 |
| LLM local | Ollama | Chamado de forma assíncrona e com orçamento |
| Modelos | Pequenos, quantizados | Ver §10 sobre VRAM |

## 3. Núcleo compartilhado (`src/core/`)

Não é um sétimo motor; é a infraestrutura que os seis usam.

- **Estado (ECS leve, sem biblioteca).** Objetos TypeScript simples. Entidades são IDs; dados ficam em componentes (`Position`, `Body`, `Needs`, `Mind`, `Relations`…). Cada componente tem um **motor dono**: só ele escreve; todos podem ler. Isso evita que dois sistemas disputem o mesmo dado.
- **Relógio.** Tempo simulado em ticks fixos. **[SUPOSIÇÃO]** 1 tick = 1 minuto simulado; 1 dia simulado = 1440 ticks. A 1x (1 tick por segundo real), um dia leva 24 minutos reais; a 100x, ~14 segundos. **Passo fixo:** o resultado de um tick nunca depende da velocidade, da janela estar aberta ou de quanto tempo real passou. 1x, 100x e o cálculo offline produzem o mesmo tipo de história. Motores podem rodar em frequências diferentes (mundo a cada tick, evolução cultural a cada dia).
- **RNG com fluxos separados.** Um gerador por domínio (clima, percepção, decisões de cada habitante…), todos derivados da semente do universo. Assim, mudar o clima não altera "por tabela" as escolhas de Adam.
- **Barramento de eventos.** Eventos tipados (`ResourceConsumed`, `EntityPerceived`, `FirstContact`, `CreatorIntervention`…). Todo evento tem tick, autor, causas (IDs de eventos anteriores) e relevância. É daqui que saem a linha do tempo, o diário e a rastreabilidade.

### Ordem de um tick

```
1. Comandos do criador aplicados          (fila → eventos)
2. WORLD      clima, luz, crescimento, física simples, animais
3. ENTITY     corpo: fome, sede, energia, saúde; percepção do entorno
4. COGNITIVE  avaliação emocional → memória → decisão → intenção
5. WORLD      resolve intenções em ações (mover, comer, pegar, construir)
6. SOCIAL     comunicação, atualização de relações (quando há contato)
7. EVOLUTION  (frequência baixa) consolidação de conhecimento e cultura
8. Diário     eventos relevantes → SQLite; deltas → Observatory
```

A separação entre *intenção* (passo 4) e *ação* (passo 5) é importante: o habitante decide o que tentar; o mundo decide o que acontece. É assim que ele pode errar, ser surpreendido e aprender.

## 4. Os seis motores

### 4.1 WORLD ENGINE (`src/world/`)
**Dono de:** terreno, água, vegetação, recursos, clima, ciclo dia/noite, animais simples, objetos físicos.

- Mapa em grade de alturas (heightmap) com camadas: bioma, umidade, fertilidade, recursos.
- Recursos têm **propriedades ocultas** (nutrição, toxicidade, dureza, inflamabilidade) que os habitantes não conhecem: só descobrem testando. Isso é o que torna "aprender o mundo" possível.
- **Affordances, não scripts.** O mundo expõe ações primitivas genéricas (mover, tocar, pegar, morder, golpear, combinar, empilhar, soltar, emitir som, gesticular). Não existe ação "fazer fogueira": existe combinar objetos com propriedades que, sob as regras da física simplificada, produzem um resultado. É a base para descoberta tecnológica real.
- Regras físicas são dados configuráveis, para que o criador possa "modificar as regras do ambiente".

### 4.2 ENTITY ENGINE (`src/entities/`)
**Dono de:** existência, corpo, necessidades, traços de personalidade, percepção, ciclo de vida.

- **Corpo:** fome, sede, energia, temperatura, dor/saúde. Necessidades geram pressão, não ações.
- **Personalidade:** vetor de traços contínuos **[SUPOSIÇÃO: Big Five adaptado + curiosidade + sociabilidade]**. Traços são *pesos iniciais* que modulam outros sistemas; podem derivar lentamente com a experiência (identidade em desenvolvimento).
- **Percepção:** cone de visão, alcance auditivo, atenção limitada. O habitante só sabe o que percebeu. Ele nunca lê o estado do mundo diretamente.
- **Identidade:** ID permanente, nome, data de surgimento, história pessoal (ponteiro para as memórias).

### 4.3 COGNITIVE ENGINE (`src/cognition/`, `src/memory/`, `src/emotions/`)
**Dono de:** memória, emoções, crenças, objetivos, decisões, capacidades cognitivas.

Este é o coração do projeto e tem arquitetura própria, detalhada em §5. Na estrutura de pastas, `memory/` e `emotions/` ficam separadas porque crescerão bastante, mas fazem parte deste motor.

### 4.4 SOCIAL ENGINE (`src/social/`)
**Dono de:** relações, comunicação, reputação, grupos.

- **Relações** como vetores por par: familiaridade, confiança, afeição, respeito, dívida/reciprocidade, histórico de interações.
- **Modelo do outro (teoria da mente simples):** cada habitante mantém uma estimativa do que o outro sabe, quer e sente. Começa vazia.
- **Comunicação** em camadas: gestos e sons → protolinguagem → linguagem (ver §6).
- Grupos, papéis e liderança são *derivados* das relações, não definidos de cima.

### 4.5 EVOLUTION ENGINE (`src/evolution/`)
**Dono de:** conhecimento coletivo, técnicas, cultura, tecnologia.

- **Unidade de conhecimento** = uma afirmação testável sobre o mundo (ex.: "fruta vermelha + comer → fome diminui, confiança 0,8, testada 12 vezes, descoberta por Eve no dia 3"). Cada habitante tem as suas; o motor rastreia como elas se copiam e mudam.
- **Técnica** = sequência de ações primitivas com resultado conhecido (procedimento). Pode ser observada, imitada, modificada.
- **Cultura** = conhecimentos e técnicas compartilhados por vários habitantes e transmitidos sem redescoberta. O motor mede isso, não declara.
- **Genealogia do conhecimento:** quem descobriu, quem ensinou quem, quais variantes surgiram. É o que permite contar "a história da técnica X".
- Futuro: desafios do Laboratório de Descobertas plugáveis como "problemas do ambiente" com métricas e exportação.

### 4.6 OBSERVATORY (`src/observatory/`)
**Dono de:** nada no universo. Só lê e envia comandos.

- Cena 3D com câmera livre e de acompanhamento.
- **Linha do tempo** filtrável (por habitante, tipo de evento, relevância, "primeiras vezes").
- **Inspetor de mente:** necessidades, emoções, memórias recentes e mais salientes, crenças, objetivos atuais, *por que* tomou a última decisão (traço da decisão).
- **Métricas** ao longo do tempo (ver §7) e comparação entre universos/ramos.
- **Painel do criador:** intervenções, velocidade, pausa, bifurcação, revelação.
- **Legenda do observador:** tradução para português do que os habitantes comunicam, *marcada como interpretação*.

## 5. Arquitetura cognitiva

### 5.1 Ciclo de decisão (local, sem LLM)

```
percepção → avaliação (emoção) → recuperação de memória → atualização de crenças
→ geração de objetivos → seleção de objetivo (utilidade) → plano → intenção
→ (mundo resolve) → resultado → erro de previsão → aprendizagem
```

Mecanismos **[SUPOSIÇÃO de combinação; todos clássicos e baratos]**:

| Função | Mecanismo |
|---|---|
| Escolher o que fazer | **Utility AI**: cada objetivo candidato recebe pontuação de necessidade × expectativa de sucesso × modulação emocional × traços |
| Como fazer | **Planejador** (GOAP/busca em grafo) sobre o *modelo de mundo aprendido* do habitante, não sobre o mundo real |
| Aprender o que funciona | **Aprendizagem por reforço tabular/bandits** sobre estados abstratos; atualização de crenças por contagem (estilo bayesiano) |
| Explorar | **Curiosidade** = recompensa intrínseca por erro de previsão e novidade. Habitantes curiosos ganham mais com o desconhecido |
| Imitar | **Aprendizagem social**: observar ação + resultado de outro gera hipótese própria, com confiança ponderada pela relação |

O modelo de mundo de cada habitante é um grafo de conceitos e regras causais que ele construiu. Começa quase vazio. É por isso que "cognição sofisticada sem conhecimento prévio" é viável: o aparato de aprender é rico, o conteúdo começa em branco.

### 5.2 Memória

- **Episódica:** eventos vividos com tick, local, participantes, emoção no momento e saliência. Decai com o tempo; memórias emocionalmente intensas decaem menos.
- **Semântica:** crenças e conceitos com grau de confiança ("água do lago mata a sede").
- **Procedural:** técnicas e habilidades, com proficiência que melhora com prática.
- **Consolidação no sono:** à noite, episódios semelhantes são comprimidos em conhecimento semântico; o resto perde detalhe. O ciclo dia/noite ganha função cognitiva, não só visual.
- **Recuperação** por similaridade de pista + recência + saliência, com número limitado de itens (memória de trabalho).

### 5.3 Emoções que afetam decisões

Modelo de **avaliação (appraisal)** simplificado: cada evento é avaliado contra os objetivos do habitante (ajuda/atrapalha, esperado/inesperado, controlável/não) e produz um estado emocional (valência, ativação, e emoções discretas como medo, alegria, raiva, surpresa, tristeza, interesse), que decai com o tempo e é colorido pela personalidade.

O estado emocional **altera parâmetros reais** da decisão:

| Emoção | Efeito mecânico |
|---|---|
| Medo | aumenta peso de segurança, reduz exploração, marca memórias com saliência negativa alta |
| Interesse/curiosidade | aumenta temperatura de exploração e bônus de novidade |
| Alegria | reforça a ação recente, aumenta tendência a aproximação social |
| Raiva | reduz custo percebido de confronto, reduz confiança no causador |
| Tristeza | reduz energia para objetivos ativos, aumenta busca por companhia (se houver vínculo) |
| Surpresa | dispara atenção e busca de explicação (alimenta o sistema de interpretação) |

Teste de validade: com emoções desligadas (ablação), o comportamento precisa ficar mensuravelmente diferente. Se não ficar, as emoções são decorativas.

### 5.4 Cognitive Development (capacidades que melhoram)

Separar **conhecimento** (o que se sabe) de **capacidade** (quão bem se aprende/age). Cada capacidade é um parâmetro de um mecanismo real, que muda por uso e tem custo:

| Capacidade | Parâmetro mecânico | Como melhora | Como medir |
|---|---|---|---|
| Exploração | eficiência de varredura, preferência por áreas de maior ganho de informação | reforço quando exploração rende descobertas | descobertas por unidade de energia |
| Comunicação | tamanho do vocabulário, taxa de sucesso em ser entendido | sucesso/fracasso em trocas | taxa de entendimento no jogo de nomeação |
| Memória | capacidade de trabalho, qualidade da consolidação | uso frequente de recuperação bem-sucedida | precisão de recuperação em sondas |
| Planejamento | profundidade máxima de plano, nº de nós de busca | planos longos que deram certo | taxa de sucesso por profundidade |
| Raciocínio | complexidade de regras causais que consegue induzir (1, 2, 3 condições) | resolver problemas que exigem regra mais complexa | desafios graduados do ambiente |
| Aprendizagem social | peso dado à observação, precisão da imitação | imitações que funcionaram | tempo até adquirir técnica observada vs. descoberta sozinha |

Regras para não virar "subir de nível":
- **Nenhuma capacidade cresce só com o tempo.** Só com uso bem-sucedido.
- **Capacidades custam:** planejar fundo consome energia mental e tempo simulado. Há pressão para *não* usar mais do que o necessário.
- **Sondas padronizadas:** o Observatório roda testes periódicos (invisíveis aos habitantes, sem alterar o mundo, em cópia do estado) para medir capacidades de forma comparável entre habitantes e universos.

### 5.5 Onde entra o LLM, e a fronteira epistêmica **[DECISÃO]**

**No Experiment 001 o LLM não é usado.** Toda a cognição é local. Isso simplifica o primeiro marco, deixa a progressão offline idêntica à execução com janela aberta e dá a linha de base sem contaminação para comparar depois.

Quando entrar (etapa G6 ou Experiment 002), ele é uma **ferramenta cognitiva ocasional** atrás de uma fronteira epistêmica:

```
 Conhecimento do LLM (mundo humano)      ║      Conhecimento do habitante (universo)
 ────────────────────────────────────    ║    ───────────────────────────────────────
 sabe o que é fruta, fogo, deus, roda    ║    Livro do Conhecimento: só o que ele percebeu,
                                         ║    descobriu, testou ou aprendeu de outro habitante
                       ▲                 ║                 │
                       │ resposta        ║   dossiê opaco  │
                       └──── VALIDADOR ◄─╫─────────────────┘
                              │          ║
                              ▼          ║
                hipótese "não testada" → precisa ser testada no mundo antes de virar conhecimento
```

1. **Livro do Conhecimento** por habitante: a única fonte do que ele sabe. Cada item tem proveniência (percepção, descoberta, ensino por habitante X, sugestão do LLM) e confiança.
2. **Dossiê opaco:** o LLM recebe conceitos por símbolos neutros (`C17`, `A3`) com as propriedades que o habitante observou ("C17: objeto, vermelho, na árvore C4, comer→fome −0,2"). Nunca recebe rótulos humanos como "fruta" ou "maçã", que puxariam o conhecimento do modelo.
3. **Saída fechada:** JSON com esquema fixo que só pode citar símbolos do dossiê e ações primitivas. Qualquer termo fora disso descarta a resposta.
4. **Hipótese, não conhecimento:** o que o LLM sugere entra como hipótese com confiança baixa e proveniência "LLM". Só vira conhecimento depois de testado no mundo pelo próprio habitante.
5. **Medição da contaminação:** métricas contam quanto do conhecimento nasceu de sugestão do LLM, e um ramo sem LLM serve de controle.
6. **Nunca fala por eles:** o LLM não gera falas dos habitantes. A comunicação deles é a protolinguagem (§6). O LLM pode, no máximo, ajudar a escrever a *legenda do observador*, do lado de fora.

Usos previstos quando ativado: reflexão noturna, impasse do planejador, hipóteses sobre eventos inexplicáveis, diálogo após a revelação. Sempre assíncrono, com orçamento de chamadas, e com prompt e resposta no diário.

Limite honesto: mesmo com símbolos opacos, o modelo traz vieses de raciocínio humano. A fronteira reduz a contaminação, não a elimina, e isso deve constar em qualquer conclusão.

## 6. Comunicação e linguagem **[DECISÃO: opção A, 13/12/2026]**

Adam e Eve começam sem conhecimento cultural, logo sem língua comum. Duas opções foram consideradas; a escolhida foi a A:

- **A. Protolinguagem emergente (escolhida).** Comunicação começa com gestos, apontar e sons. Um *jogo de nomeação* (mecanismo bem estudado em linguística computacional) faz símbolos arbitrários convergirem para significados compartilhados. Os habitantes "falam" tokens próprios (ex.: `ka-tu` = fruta vermelha); o Observatório mostra a legenda em português, marcada como interpretação. Linguagem passa a ser algo que *surge*, e é observável e mensurável.
- **B. Português desde o início.** Mais rico de assistir, mas a língua carrega séculos de conhecimento humano e contradiz "sem conhecimento prévio".

No Experiment 001 isso se resume a: gestos (apontar, oferecer, afastar), sons com tom emocional e um **jogo de nomeação** simples, em que um habitante emite um som enquanto aponta algo e o outro associa. Vocabulários são por habitante; "palavra compartilhada" é medida, não declarada.

## 7. Observabilidade e métricas

- **Diário de eventos** completo (append-only) + **crônica** (eventos acima de um limiar de relevância, com marcos automáticos de "primeira vez": primeiro contato, primeira descoberta, primeira palavra compartilhada).
- **Métricas contínuas** por habitante e por universo: necessidades atendidas, eficiência de forrageamento, nº de crenças e sua precisão (comparadas à verdade do mundo), erro de previsão médio, capacidades (§5.4), vocabulário compartilhado, força das relações, conhecimento transmitido vs. redescoberto.
- **Rastro de decisão:** para cada ação relevante, os 3 principais fatores que a causaram.

## 8. Persistência, unicidade e experimentos

### 8.1 Armazenamento
Um arquivo SQLite por universo com:
- `universe` (metadados, semente, versão do motor, configuração)
- `events` (diário append-only; fonte da verdade histórica)
- `snapshots` (estado completo serializado a cada N dias simulados + ao fechar)
- tabelas consultáveis derivadas: `entities`, `memories`, `beliefs`, `relations`, `knowledge`, `interventions`, `metrics`, `llm_calls`
- `branches` (árvore de bifurcações)

Ao reabrir: carrega o último snapshot e continua. Migrações versionadas em `database/`.

### 8.2 Único por padrão, comparável por bifurcação
- **Genesis** gera semente com entropia do sistema operacional. Duas execuções nunca são iguais.
- O diário registra *todas as entradas externas* (semente, comandos do criador, respostas do LLM, tempo de chegada delas). A história pode ser **revista** passo a passo, mas não "re-sorteada".
- **Bifurcação:** a partir de qualquer snapshot, cria-se um ramo com semente nova. Ramos compartilham o passado e divergem depois. É o instrumento de experimento ("revelar vs. não revelar", "com vs. sem emoções").
- **Modo protocolo:** semente fixa e LLM desligado (ou temperatura zero com cache) para testes reprodutíveis do motor. Marcado como universo de laboratório.
- Registro de experimentos: cada universo/ramo guarda nome, hipótese, versão do motor, configuração e métricas resumidas, para comparar execuções.

Observação honesta: com LLM e processamento assíncrono, determinismo total é difícil mesmo que quiséssemos. Esse desenho transforma isso numa característica, não num defeito.

## 9. Eventos inexplicáveis e a revelação do criador

### 9.1 Interpretação (emergente, não roteirizada)
Quando o mundo muda de forma que viola o modelo de mundo do habitante (erro de previsão grande sem causa percebida), dispara-se **busca de explicação**:

1. Procura causas no próprio repertório: natural conhecida ("chuva faz rio subir")? agente conhecido (o outro habitante, um animal)?
2. Se nada explica, gera hipóteses a partir do que tem. Um mecanismo já existente faz o resto: o habitante modela *agentes* (para entender o outro); eventos com aparência de intenção e sem agente visível tendem a gerar a hipótese de **agente invisível**. Isso não é programado como "religião"; é uma consequência de detecção de agência + ausência de causa.
3. Hipóteses viram crenças com confiança, podem ser comunicadas, e habitantes diferentes podem discordar.

O LLM pode ajudar a formular hipóteses (§5.5), sempre dentro do repertório do habitante.

### 9.2 Modo observador
Padrão. Intervenções acontecem no mundo e são percebidas como eventos do mundo.

### 9.3 Revelação **[DECISÃO de conceito; forma ABERTA]**
O criador pode, quando quiser, se manifestar como presença perceptível: uma forma (avatar, luz, voz). A partir daí:
- A manifestação é uma entidade especial percebida pelos sistemas normais; a reação (surpresa, medo, curiosidade, aproximação, fuga) vem do mesmo ciclo emocional e cognitivo de qualquer evento. Nada é roteirizado.
- O criador pode se comunicar. Sem língua comum, começa por gestos e pela protolinguagem deles; o LLM pode intermediar depois.
- **Irreversível dentro do ramo.** Os habitantes lembram. Por isso o Observatório sugere bifurcar antes de revelar, para manter um ramo "nunca revelado" como controle.

## 10. Hardware e orçamento (RTX 4060 Laptop, 8 GB VRAM; 16 GB RAM)

| Recurso | Uso previsto |
|---|---|
| VRAM 8 GB | Three.js (~1–2 GB numa cena estilizada) + LLM. Isso limita o modelo a ~3–4B parâmetros em Q4 (~2,5–3,5 GB) com folga, ou ~7–8B em Q4 (~5 GB) com a renderização apertada |
| RAM 16 GB | Electron + simulação + SQLite cabem bem; centenas de habitantes com memória compacta são viáveis |
| CPU | A simulação local é barata: 2 habitantes rodam muito acima de 100x; centenas exigem decisão escalonada (nem todos decidem em todo tick) |

**[SUPOSIÇÃO]** Começar com modelo de ~3–4B, escolher o candidato concreto na hora de implementar, testando latência e qualidade de JSON estruturado. Opção de descarregar o modelo da VRAM quando não está em uso.

Escala futura: **nível de detalhe cognitivo**. Habitantes em foco (perto da câmera, em evento importante) rodam o ciclo completo; os demais rodam versão reduzida. Nunca um LLM por habitante em tempo real.

## 11. Dificuldades técnicas principais

1. **Contaminação por conhecimento prévio.** Qualquer LLM já "sabe" que frutas se comem e o que é um deus. Mitigação: fora do Exp 001, e depois atrás da fronteira epistêmica (§5.5). Ainda assim é uma limitação a declarar em qualquer conclusão.
2. **Emergência real vs. aparente.** Fácil fazer algo parecer emergente. A defesa é o desenho por primitivas (affordances genéricas, propriedades ocultas) e a rastreabilidade de cada comportamento.
3. **Medir aprendizagem de verdade.** Exige sondas, métricas e ablações desde o primeiro marco, senão "ele aprendeu" vira impressão.
4. **Equilíbrio do jardim.** Abundante demais: nada a aprender. Hostil demais: morrem antes de aprender. Precisa de ajuste fino de recursos, propriedades ocultas e perigos.
5. **Tempo acelerado vs. LLM lento.** Resolvido com chamadas assíncronas e orçamento, mas afeta o que "pensar" significa em tempo simulado.
6. **Humanoides com expressões.** Modelagem, rig, animações e expressões faciais são trabalho de arte considerável. Não deve bloquear a simulação; ver GENESIS.md.
7. **Progressão offline com morte possível:** o criador pode voltar e encontrar um habitante morto. É intencional; snapshots diários permitem bifurcar para investigar, sem desfazer a história canônica.
8. **Crescimento dos dados.** Diário completo de um universo longo cresce muito. Política de retenção: eventos detalhados por N dias, depois só crônica + snapshots.

## 12. Progressão offline **[DECISÃO]**

O universo continua vivendo com o programa fechado.

- Ao fechar: snapshot + registro da hora real.
- Ao reabrir: tempo ausente × **velocidade de ausência** (configurável; **[SUPOSIÇÃO]** padrão 1x, ou seja, 60 dias simulados por dia real fechado) = ticks a recuperar. A simulação roda esses ticks sem janela, **com as mesmas regras e a mesma cognição** (possível porque o Exp 001 não usa LLM).
- Custo: com 2 habitantes, o motor deve passar de 10 mil ticks por segundo; um dia simulado (1440 ticks) leva frações de segundo. Ausências longas mostram barra de progresso.
- Ao terminar: tela "Enquanto você esteve fora…" com a crônica do período, incluindo morte, se houver.
- Proteção contra relógio do sistema alterado: tempo negativo é ignorado; saltos enormes pedem confirmação.
- Não é processo em segundo plano: nada roda no notebook com o programa fechado. Para os habitantes, a diferença é imperceptível.

## 13. Estrutura de pastas (refinamento da sua proposta)

```
MICROCOSMOS/
├── docs/                 VISION, ARCHITECTURE, GENESIS, decisões (ADRs)
├── src/
│   ├── core/             estado ECS, relógio, RNG, barramento de eventos  ← novo
│   ├── world/
│   ├── entities/
│   ├── cognition/        decisão, planejamento, aprendizagem, crenças
│   ├── memory/           (parte do Cognitive Engine)
│   ├── emotions/         (parte do Cognitive Engine)
│   ├── social/
│   ├── evolution/
│   ├── llm/              fila, orçamento, cliente Ollama, validação  ← novo
│   ├── persistence/      SQLite, snapshots, diário, bifurcação       ← novo
│   └── observatory/      React + Three.js (processo de interface)
├── app/                  Electron main/preload                        ← novo
├── simulation/           configurações de experimentos e cenários (ex.: genesis-001.json)
├── database/             esquema e migrações
├── tests/                testes de motor, sondas cognitivas
└── README.md
```

Regra de dependência: `observatory` nunca é importado pela simulação; motores dependem de `core`, não uns dos outros diretamente (falam por estado e eventos).
