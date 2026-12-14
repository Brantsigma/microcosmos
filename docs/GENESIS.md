# MICROCOSMOS — GENESIS
## Experiment 001: The Beginning

> Versão 0.2 · 13/12/2026 · com as decisões do Brant e o escopo enxuto da revisão (REVIEW.md)
> Marcadores: **[DECISÃO]** combinado · **[SUPOSIÇÃO]** revisável · **[ABERTO]** precisa de decisão

---

## 1. Objetivo do experimento

Observar dois indivíduos artificiais, sem conhecimento prévio do mundo, que:

1. Surgem (Genesis).
2. Desenvolvem identidade a partir de condições iniciais diferentes.
3. Exploram o ambiente.
4. Aprendem sobre ele (descobertas testáveis).
5. Criam objetivos próprios.
6. Registram experiências (memória persistente).
7. Mudam de comportamento ao longo do tempo, de forma mensurável.
8. Continuam existindo quando o programa é fechado, inclusive com risco de morte.
9. Eventualmente se encontram, sem que isso seja programado.

**Critério de sucesso:** cada um dos itens acima pode ser *mostrado* no Observatório com evidência (eventos, métricas, rastro de decisão), não apenas descrito.

## 2. Sequência de abertura

```
GENESIS PROTOCOL
Initializing artificial environment...
Generating initial conditions...      ← semente de entropia nova, registrada
Creating first entities...
```

Tela escura → texto → o jardim surge ao amanhecer do Dia 001. A semente e a versão do motor aparecem discretamente no canto (auditabilidade).

## 3. Os habitantes **[DECISÃO de conceito]**

Valores em 0–1. São **condições iniciais**, não destinos: traços derivam lentamente com a experiência.

| Traço | ENTITY 001 — ADAM | ENTITY 002 — EVE |
|---|---|---|
| Curiosidade | 0,55 (moderada) | 0,80 (elevada) |
| Tendência exploratória (raio, apetite por novidade espacial) | 0,75 | 0,45 |
| Tendência observadora (tempo de atenção, aprendizagem por observação) | 0,40 | 0,80 |
| Preferência por planejamento (profundidade de plano preferida) | 0,35 | 0,75 |
| Sociabilidade | 0,70 | 0,50 **[SUPOSIÇÃO]** |
| Capacidade de aprendizagem (taxa base) | 0,60 | 0,60 |

Para que não sejam cópias com nomes diferentes:
- Sementes de RNG individuais independentes.
- Pontos de surgimento distintos, separados por terreno (ex.: lados opostos de um rio ou de uma colina), a uma distância que torna o encontro provável em dias, não garantido.
- Pequena variação corporal (velocidade, resistência) **[SUPOSIÇÃO]**.
- Memória, crenças e histórico inteiramente separados desde o tick 0.

Os nomes "Adam" e "Eve" são **rótulos do criador**. Os habitantes não sabem esses nomes; se surgir protolinguagem, eles podem acabar se nomeando de outro jeito, e o Observatório mostra as duas coisas.

## 4. O Jardim de Genesis

**[SUPOSIÇÃO]** Área de ~1 km × 1 km em grade de 128 × 128 células de ~8 m. Pequeno o bastante para dois habitantes se encontrarem; grande o bastante para exploração ter valor. Grade menor = simulação e visualização mais simples no começo.

| Elemento | Função no experimento |
|---|---|
| Campos | deslocamento fácil, visibilidade alta |
| Floresta | frutas, madeira, sombra, abrigo; visibilidade baixa |
| Rio e lago | água; obstáculo que separa os pontos de surgimento; peixes |
| Montanha/colinas | ponto de observação (ver longe), pedras, cavernas como abrigo |
| Animais | 2 espécies: um herbívoro pequeno e inofensivo, e um animal grande que ataca se provocado ou se alguém chega perto demais. Ambos com comportamento simples por regras |
| Ciclo dia/noite | sono, consolidação de memória, frio e escuro à noite |
| Clima dinâmico | chuva e variação de temperatura (dia/noite e entre dias). Tempestades ficam para depois |

### Desafios dentro da abundância
- **Propriedades ocultas:** 5 tipos de planta/fruta: dois nutrem bem, um nutre pouco, **um causa mal-estar** (perigoso só em quantidade) e **um é venenoso** (raro, pode matar). O efeito depende da dose, então provar pouco é uma estratégia que eles podem descobrir.
- **Sazonalidade curta:** recursos de uma área se esgotam e regeneram; obriga a lembrar onde há comida e quando.
- **Frio noturno e chuva:** incentivam encontrar ou montar abrigo.
- **Animal grande:** ensina cautela por experiência. Um ataque fere; ataques repetidos podem matar.
- **Morte possível [DECISÃO]:** causas no Exp 001: fome, sede, frio extremo, ferimentos e envenenamento. Antes da morte há estados intermediários perceptíveis (fraqueza, lentidão, febre), o que dá chance de reação e aprendizagem. Envelhecimento fica fora do Exp 001.

### Se alguém morrer
- O corpo permanece no mundo; o outro habitante pode encontrá-lo. A reação vem dos mecanismos existentes (percepção de um agente que não se move mais, vínculo, avaliação emocional), sem roteiro de luto.
- O universo continua. Não há renascimento.
- Snapshots diários permitem ao criador **bifurcar** a partir de antes da morte para investigar. O ramo original continua sendo a história canônica.
- Durante a calibração (G2–G3), testes rodam em universos de laboratório marcados como tal, para ajustar o equilíbrio sem "gastar" o Experiment 001 canônico.

## 5. Ações disponíveis (primitivas)

Mover, olhar/observar, tocar, pegar, soltar, comer, beber, golpear, combinar dois objetos, empilhar, dormir, emitir som, gesticular, apontar, seguir outro agente.

Nenhuma ação é específica de um objeto. "Comer fruta" é *comer* aplicado a um objeto com propriedades; o resultado é decidido pelo mundo.

## 6. O que cada habitante sabe no tick 0

**Sabe** (inato, equivalente a instinto):
- Sentir as próprias necessidades (fome, sede, cansaço, frio, dor).
- Executar as ações primitivas.
- Que comer reduz a fome *de algum modo* e beber reduz a sede *de algum modo* (sem saber o que é comestível ou potável).
- Reconhecer que algo se move por conta própria (detecção de agência).

**Não sabe:** o que é comestível, onde há água, que existe outro ser como ele, o que é abrigo, nada sobre o criador, nenhuma palavra.

## 7. O encontro **[DECISÃO]**

Nada no código busca o encontro. Ele acontece se, e quando, as rotas de exploração se cruzarem. O que esperamos que os mecanismos produzam, sem garantir:

- Primeira percepção: *agente desconhecido* → surpresa + cautela ou interesse, conforme personalidade e emoção do momento.
- Aproximação ou afastamento decidido pelo ciclo normal de decisão.
- Primeiras trocas: gestos, imitação, seguir, apontar para comida.
- Construção gradual de familiaridade e confiança, ou de evitação.
- Aprendizagem social: um adquire uma descoberta do outro observando.

Comunicação começa do zero: sons com tom emocional, gestos (apontar, oferecer, afastar) e associação som↔coisa pelo jogo de nomeação. Nenhuma palavra humana existe dentro do universo.

Marcos automáticos na crônica: *primeira percepção mútua*, *primeiro contato próximo*, *primeiro gesto respondido*, *primeira imitação bem-sucedida*, *primeiro símbolo compartilhado*, *primeira vez que dormem perto um do outro*.

## 8. Crônica esperada (exemplo de formato)

```
GENESIS — DAY 001
06:00  Entidade 001 (Adam) inicializada · Campos do Norte
06:00  Entidade 002 (Eve) inicializada · Margem Sul
07:12  Eve: primeira descoberta ambiental — água do lago reduz sede (conf. 0,6)
09:40  Adam: comeu fruta violeta → mal-estar. Memória de saliência alta criada
...
GENESIS — DAY 004
16:05  Primeira percepção mútua (Adam viu Eve a 40 m; Eve não viu Adam)
16:20  Primeiro contato próximo. Adam: interesse 0,7 · Eve: cautela 0,6
```

## 9. Métricas do Experiment 001

| Pergunta | Métrica |
|---|---|
| Está aprendendo o mundo? | precisão das crenças vs. propriedades reais; erro de previsão médio por dia |
| Está ficando mais eficiente? | energia gasta por unidade de necessidade atendida; tempo para achar água/comida |
| A memória é usada? | % de decisões influenciadas por memória recuperada; retorno a locais lembrados |
| O comportamento mudou? | distribuição de ações por semana; raio de exploração; tempo em abrigo |
| As emoções importam? | comparação com ramo sem emoções (ablação) |
| As capacidades cresceram? | no Exp 001, medidas passivamente a partir do diário para exploração, memória, planejamento, aprendizagem social e comunicação. Raciocínio graduado e sondas ativas ficam para depois |
| Há transmissão? | conhecimentos adquiridos por observação vs. por descoberta própria |
| Personalidades divergem? | diferença entre trajetórias de Adam e Eve nas métricas acima |

## 10. Plano de construção por etapas **[SUPOSIÇÃO de ordem]**

Cada etapa termina com algo visível e testável. **O Experiment 001 não usa LLM** (ver ARCHITECTURE §5.5).

> **Estado em 13/12/2026:** G0 a G4 implementados, mais vida diária e o jardim em diorama (motor `0.6.0-diorama`, ver [VISUAL.md](VISUAL.md)). O que ficou diferente deste plano está em [EXPERIMENT-001.md](EXPERIMENT-001.md).

| Etapa | Entrega | Visível |
|---|---|---|
| **G0 — Fundação** | núcleo (estado, relógio de passo fixo, RNG, eventos), SQLite com diário e snapshot, Electron com processo de simulação, progressão offline | um mundo vazio cujo relógio avança, inclusive com o programa fechado |
| **G1 — Mundo** | heightmap, biomas, água, plantas com propriedades ocultas, dia/noite, chuva/temperatura, visualização de cima | mapa navegável com recursos crescendo e o dia passando |
| **G2 — Um habitante** | corpo, necessidades, saúde, morte, percepção, ações primitivas, decisão por utilidade | Adam sozinho tentando sobreviver (e podendo morrer) |
| **G3 — Mente** | memória episódica/semântica, Livro do Conhecimento, aprendizagem de crenças, curiosidade, emoções, sono, inspetor de mente, métricas | Adam aprendendo o que comer e mudando de comportamento |
| **G4 — Eve e o encontro** | segundo habitante, animais, relações, gestos, jogo de nomeação, aprendizagem social | primeiro contato emergente na crônica |
| **Exp 001 canônico** | Genesis com semente nova, rodando em continuidade | o experimento de verdade |

**Visual [ABERTO, sem pressa]:** G0–G4 usam visualização simples vista de cima, que é ferramenta de depuração de qualquer jeito. A simulação não depende do 3D, então o corpo 3D (antigo G5) pode entrar a qualquer momento depois de G2, em paralelo, quando você decidir.

**Depois do Exp 001:** corpo 3D e expressões; LLM atrás da fronteira epistêmica; o criador (intervenções, bifurcação no Observatório, revelação); Experiment 002.

## 11. Direção visual (para o corpo 3D)

- Anatomia inspirada na humana, proporções relativamente realistas, estilização suave.
- Traços artificiais sutis (ex.: padrões luminescentes discretos na pele, olhos com íris incomum) para marcar uma espécie nova, sem parecer robô.
- Expressões faciais por *blend shapes* dirigidas diretamente pelo estado emocional (valência, ativação, emoção dominante). O rosto mostra o estado funcional; não é animação decorativa.
- Animações corporais ligadas às ações primitivas (andar, pegar, comer, gesticular, dormir) e à postura emocional (encolhido com medo, ereto com interesse).
- Pipeline de arte **[ABERTO]**: base humanoide com rig pronta (licença livre a verificar) e personalização, ou modelagem própria. Vale decidir quando o 3D entrar.

## 12. Fora do escopo do Experiment 001

Reprodução e genética, envelhecimento, construção de estruturas complexas, economia, mais de dois habitantes, LLM, revelação do criador, Laboratório de Descobertas, linguagem além de gestos e nomeação.
