# MICROCOSMOS — Visão do Projeto

> Versão 0.2 · 13 de dezembro de 2026 · projeto privado, experimental
> *Crie um universo. Introduza a vida. Observe a evolução.*

## 1. O que é

MICROCOSMOS é um simulador local de civilização artificial. Não é um jogo: é um ambiente onde o criador define condições iniciais, introduz habitantes e observa o que surge das interações entre eles, o mundo e o tempo.

O objetivo não é fabricar NPCs convincentes. É construir **mecanismos** (percepção, memória, emoção, aprendizagem, comunicação, transmissão cultural) e deixar que relações, conhecimentos, tradições e tecnologias apareçam como consequência desses mecanismos, sem que cada acontecimento seja escrito à mão.

## 2. Princípios

| Princípio | O que significa na prática |
|---|---|
| **Autonomia** | Cada habitante tem objetivos e um ciclo de decisão próprios. O criador não dá ordens diretas; ele altera o mundo. |
| **Continuidade** | O universo tem história persistente. Nada é descartado sem registro: habitantes, memórias, relações e eventos sobrevivem ao fechamento do programa. |
| **Evolução** | Conhecimento, capacidades cognitivas, estruturas sociais e técnicas podem se acumular e mudar. |
| **Emergência** | Programamos regras e primitivas, não resultados. Se um comportamento surgiu, deve ser possível rastrear de quais mecanismos ele veio. |
| **Observabilidade** | O criador precisa ver e entender o que acontece: linha do tempo, inspeção de mentes, métricas, comparação entre universos. |

Princípios complementares, derivados dos cinco acima:

6. **Transparência mecanística.** Todo comportamento observado pode ser explicado pelo sistema que o produziu ("Eve evitou o rio porque a memória #412 tem saliência negativa alta e a emoção medo estava em 0,7"). Isso é o que torna a emergência verificável, e não apenas impressionante.
7. **Local-first, LLM opcional.** O universo precisa funcionar completo com o modelo de linguagem desligado. O LLM enriquece; nunca sustenta.
8. **Fronteira epistêmica.** O conhecimento geral do LLM e o conhecimento que cada habitante adquiriu no universo são coisas separadas por arquitetura. Nada entra na mente de um habitante sem ter sido percebido, descoberto, ensinado por outro habitante ou testado no mundo.
9. **Realidade interna íntegra.** Para os habitantes, o universo é a realidade. Nenhum mecanismo interno revela que é uma simulação: não há renascimento, desfazer, teletransporte nem regras diferentes quando o programa está fechado. Pausa congela tudo por igual, então não é perceptível de dentro. A única exceção é a revelação, que é uma escolha do criador.
10. **Consequências reais.** Os habitantes podem adoecer, se ferir e morrer. A morte é permanente dentro do universo. O experimento busca ser o mais próximo do real possível dentro de regras simplificadas.

## 3. A distinção filosófica (parte da identidade do projeto)

O MICROCOSMOS simula **comportamentos**, **estados internos funcionais** e **relatos**. Ele não afirma, e o software nunca deve sugerir, que os habitantes têm experiência subjetiva, fé ou consciência.

Isso aparece concretamente no produto:

- **Vocabulário do Observatório.** A interface diz "Eve *exibe* medo (0,72)", "Adam *relata* que o céu mudou por vontade de alguém", "comportamento compatível com crença". Nunca "Eve sente medo" como afirmação de fato.
- **Três camadas separadas** em qualquer inspeção: (1) o que o habitante *fez*; (2) o estado interno *funcional* que causou isso (números, memórias, regras); (3) o que ele *relatou* (fala ou narrativa gerada). A camada 3 é a mais sedutora e a menos confiável como evidência.
- **Experimentos com controle.** Afirmações como "eles aprenderam" ou "desenvolveram uma crença" precisam ser testáveis: métricas antes/depois, ablação (desligar um mecanismo e ver se o comportamento some), comparação entre universos.
- **Pergunta aberta, não resposta.** O projeto pode investigar onde ficam os limites entre simulação convincente e algo mais. Ele não presume a resposta em nenhuma direção.

## 4. O criador

O usuário ocupa uma posição externa ao universo:

- **Observa** tudo, em qualquer escala de tempo (pausa a 100x).
- **Intervém** no ambiente: cria montanhas, desvia rios, muda o clima, introduz espécies ou habitantes, altera regras.
- **Não comanda** habitantes. Eles reagem ao mundo, não ao criador.
- **Não protege** habitantes. Se um deles morre, a morte faz parte da história daquele universo.
- **Pode se revelar** quando quiser. Até lá, os habitantes não têm conceito de criador; o que acontece quando percebem eventos inexplicáveis é parte do experimento.

Toda intervenção é registrada como evento do universo, com autoria "Criador", para que a história fique completa e auditável.

## 5. Cada universo é único

Por padrão, cada universo nasce de entropia nova e nunca se repete ao apertar o mesmo botão. Ao mesmo tempo, o projeto quer comparar experimentos. A conciliação (detalhada em ARCHITECTURE.md §8):

- **Único por padrão:** semente gerada de entropia real a cada Genesis.
- **Auditável sempre:** tudo que entra no universo (semente, intervenções, respostas do LLM) fica no diário, então a história pode ser *revista* fielmente.
- **Comparável por bifurcação:** para experimentar, salva-se um ponto da história e cria-se ramos a partir dele com entropia nova. "O que aconteceria se eu me revelasse agora?" vira dois ramos comparáveis.
- **Modo protocolo (opcional, explícito):** semente fixa para testes científicos, marcado como universo de laboratório e não canônico.

## 6. Trajetória de longo prazo

1. **Genesis.** Dois habitantes, um jardim, aprendizagem individual, primeiro contato, primeiros sinais compartilhados. *(Experiment 001)*
2. **Comunidade.** Mais habitantes, protolinguagem compartilhada, confiança, troca, divisão de tarefas.
3. **Cultura.** Conhecimento que sobrevive a quem o criou, tradições, interpretações coletivas de eventos.
4. **Gerações.** Descendentes, transmissão entre gerações, genética simplificada.
5. **Laboratório de descobertas.** Desafios do ambiente que espelham problemas reais (transporte, distribuição, produção, problemas matemáticos), com soluções exportáveis para avaliação externa. Sem presumir que a sociedade artificial superará métodos humanos: o valor está em testar.

## 7. Prioridades de desenvolvimento

1. Simulação funcional antes de complexidade.
2. Arquitetura modular (seis motores com contratos claros).
3. Execução local, sem dependência de APIs pagas.
4. Dados persistentes e inspecionáveis.
5. Entregas incrementais com resultado visível a cada marco.
6. Projeto privado; divulgação só se e quando o criador decidir.

## 8. Comunicação

Os habitantes não começam com idiomas humanos, palavras ou conceitos linguísticos prontos. A comunicação é desenvolvida por eles: sons, gestos, sinais e associações simples, que podem convergir para símbolos compartilhados conforme suas experiências e interações. O que o criador lê em português é uma **legenda do observador**, sempre marcada como interpretação, nunca o que eles "disseram".

## 9. O tempo não para

Quando o programa fecha, o universo continua. Ao reabrir, o tempo que passou é calculado com as mesmas regras e na velocidade escolhida para ausência. Adam e Eve continuam vivendo enquanto o criador está fora, como na vida real, e isso inclui o risco de algo grave acontecer sem ninguém olhando.
