# MICROCOSMOS — Revisão final da arquitetura (antes do código)

> 13/12/2026 · revisão dos documentos VISION 0.2, ARCHITECTURE 0.2 e GENESIS 0.2

## 1. Contradições encontradas e como foram resolvidas

| # | Tensão | Resolução |
|---|---|---|
| 1 | **Universos únicos** vs. **experimentos comparáveis** | Unicidade vem da semente (entropia nova a cada Genesis); o motor em si é determinístico dada a semente. Isso dá universos únicos e, ao mesmo tempo, permite depurar e bifurcar. |
| 2 | **Cognição sofisticada sem conhecimento prévio** vs. **LLM que sabe tudo** | Exp 001 sem LLM. Depois, fronteira epistêmica: dossiê com símbolos opacos, saída fechada, sugestões entram só como hipóteses a testar (ARCHITECTURE §5.5). |
| 3 | **Progressão offline com as mesmas regras** vs. **LLM lento na cognição** | Se o LLM fizesse parte do pensamento, o habitante pensaria diferente com o programa fechado (de dentro, isso seria uma falha da realidade). Mantendo o Exp 001 sem LLM, o cálculo offline é idêntico ao online. |
| 4 | **"A realidade é real para eles"** vs. **sondas cognitivas que testam os habitantes** | Sondas ativas sairiam do mundo canônico. No Exp 001, métricas só passivas, a partir do diário. Sondas ativas, quando vierem, rodam em cópias de laboratório. |
| 5 | **Morte possível** vs. **observar desenvolvimento longo** | Aceito como parte do realismo. Calibração em universos de laboratório antes do canônico; snapshots diários permitem bifurcar sem desfazer a história. |
| 6 | **Velocidade (1x / 100x)** vs. **consistência** | Passo fixo: um tick é sempre um minuto simulado, independentemente da velocidade. A velocidade só muda quantos ticks rodam por segundo real. |
| 7 | **Legenda em português** vs. **protolinguagem** | A legenda existe só no Observatório, marcada como interpretação. Risco: ela influenciar como você lê o comportamento. A tela mostra sempre o símbolo original ao lado. |
| 8 | **Personalidade "Big Five + extras"** (rascunho 0.1) vs. traços que você definiu | Simplificado: só os 6 traços que algum mecanismo usa de fato. Traço sem efeito mecânico é decoração. |
| 9 | **"Nada programado à mão"** vs. **instintos** | Inevitável haver um mínimo inato. Ele está listado explicitamente (GENESIS §6) para ficar claro o que é dado e o que é aprendido. |

## 2. Riscos técnicos (do maior para o menor)

1. **Comportamento pouco interessante.** Dois agentes que forrageiam podem parecer "nada acontece". Mitigação: crônica com marcos de "primeira vez", inspetor de mente e rastro de decisão desde G3. Muito do interesse está em *ver por que* eles fazem o que fazem.
2. **Calibração do jardim com morte.** Abundante demais, nada a aprender; perigoso demais, morrem no dia 2. Mitigação: parâmetros do mundo em arquivo de configuração, universos de laboratório rodando em lote em alta velocidade para medir taxa de sobrevivência antes do canônico.
3. **Aprendizagem que não generaliza.** Crenças por objeto ("esta árvore") em vez de por tipo/característica ("frutas vermelhas"). É o ponto mais difícil da cognição local. Mitigação: crenças indexadas por características percebidas (cor, forma, tamanho), não por ID de objeto.
4. **Jogo de nomeação não convergir** com só dois agentes e poucos encontros. É conhecido na literatura que converge, mas depende de frequência de interação. Aceitável: se não convergir, isso também é resultado.
5. **Crescimento do diário.** Com progressão offline a 60 dias por dia real, o diário cresce rápido. Mitigação: eventos de baixa relevância agregados por dia; crônica e snapshots guardados para sempre.
6. ~~**Electron + SQLite nativo.**~~ Resolvido em G0: usamos o `node:sqlite` embutido (Electron 45 traz Node 24), sem recompilação.
7. **3D com humanoides expressivos.** Grande volume de trabalho de arte. Fora do caminho crítico.

## 3. Dependências

```
G0 Fundação (núcleo, relógio, SQLite, Electron, offline)
 └─ G1 Mundo + visualização de cima
     └─ G2 Corpo, necessidades, morte, ações, decisão
         ├─ G3 Mente (memória, crenças, emoções, sono, inspetor)
         │   └─ G4 Eve, animais, relações, gestos, nomeação
         │       └─ Experiment 001 canônico
         └─ (paralelo, quando decidir) corpo 3D e expressões
Depois: LLM com fronteira epistêmica → criador e revelação → Experiment 002
```

O caminho crítico não passa por arte nem por LLM. Isso é intencional.

## 4. Simplificações aplicadas ao Experiment 001

| Antes (v0.1) | Agora (v0.2) |
|---|---|
| LLM em reflexão, impasses e interpretação | **Sem LLM** no Exp 001 |
| Evolution Engine completo | Proveniência e genealogia dentro do Livro do Conhecimento; motor completo depois |
| 6 capacidades com sondas ativas | 5 capacidades com métricas passivas; raciocínio graduado depois |
| Grade 256 × 256, 8 plantas, 3 animais, tempestades | 128 × 128, 5 plantas, 2 animais, chuva e temperatura |
| 3D na etapa G5 do caminho crítico | Vista de cima até G4; 3D em paralelo quando você decidir |
| Bifurcação, intervenções e revelação no Exp 001 | Depois do Exp 001 (o diário e os snapshots já guardam o necessário) |
| Tabelas derivadas no SQLite desde o início | `universe`, `events`, `snapshots` apenas; consultas derivadas quando precisarmos |
| Biblioteca ECS | Objetos TypeScript simples com dono por convenção |

## 5. Primeiro resultado concreto

O mais rápido que dá para ver algo vivo é o fim de **G2**: um mapa visto de cima, dia e noite passando, e Adam andando, com fome, procurando comida, às vezes comendo a fruta errada, e podendo morrer. A partir daí, cada etapa adiciona algo que se vê na tela.

## 6. Ainda em aberto (nenhum bloqueia G0)

- Direção gráfica final (3D) e pipeline de arte.
- Velocidade padrão de ausência (suposição: 1x, 60 dias simulados por dia real fechado).
- Forma da revelação do criador.
- Repositório Git para o código (ainda não há um conectado).
