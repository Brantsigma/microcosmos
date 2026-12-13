# Experiment 001 — guia do observador

Estado: motor `0.4.0-g4`, 13/12/2026. Etapas G0 a G4 do [GENESIS](GENESIS.md) implementadas.

## Como começar

```bash
git pull
npm install
npm run dev
```

Na primeira abertura desta versão roda o **GENESIS PROTOCOL** de um universo novo
(`experiment-001.mcosmos`, semente nova, impossível de repetir). O universo de teste
da fundação (`genesis.mcosmos`, sem habitantes) fica guardado e não é mais aberto.

Fechar a janela não para o universo: ao reabrir, o tempo ausente é calculado
(1 dia real = 60 dias simulados) e o painel "Enquanto você esteve fora…" mostra os
marcos do período.

## O que você vê

- **Jardim 2.5D.** Câmera isométrica. Arraste para mover, roda do mouse para zoom,
  Q/E para girar. Clique numa célula para ver o terreno e as propriedades ocultas
  das plantas (só você vê).
- **Adam e Eve.** Humanoides low-poly com postura ligada à ação: andar, comer,
  beber, sentar, dormir, apontar. Quando emitem um som, aparece um balão com o som
  e, embaixo, a legenda do observador com interrogação (é interpretação, não tradução).
- **Animais.** O pequeno herbívoro (cinza) foge de quem se aproxima. O animal grande
  (marrom) vive na floresta, rosna para quem chega perto demais e ataca quem não se
  afasta.
- **Inspetor da mente.** Clique num habitante (ou no nome dele no topo do painel):
  - *Agora*: corpo, o que exibe (vocabulário de observador), objetivo atual e os
    fatores que mais pesaram na decisão.
  - *Conhecimento*: quanto do vale conhece, crenças sobre o que come e bebe, com a
    verdade do mundo em dourado ao lado. Linhas apagadas são generalizações por
    característica (cor, forma…), que podem estar erradas.
  - *Social*: vontade de companhia, como vê o outro (familiaridade, confiança, afeto),
    criaturas e o perigo associado, vocabulário e trocas recentes.
  - *Memória*: lembranças, mais nítidas quanto mais fortes.
  - *Capacidades*: exploração, memória, planejamento, aprendizagem social e
    comunicação, com a curva diária.
  - *mapa mental*: escurece no jardim o que aquele habitante ainda não viu.
- **Crônica.** Marcos automáticos por dia. "mostrar rotina" inclui eventos menores
  (cada gesto, cada rosnado).

## O que é real dentro do universo

Tudo o que os habitantes sabem entrou pela percepção ou pela experiência:

- Não sabem o que é comestível. Aprendem comendo, e generalizam pela aparência.
  A baga vermelha e o cogumelo vermelho pintado compartilham a cor de propósito.
- Mal-estar é atribuído ao que foi comido nas últimas horas (aversão aprendida).
- Perigo é aprendido com dor (uma tentativa basta), com um rosnado de perto, ou
  vendo o outro ser atacado. A área do ataque fica marcada e evitada, mesmo quando
  o animal sai de vista. Com medo não se dorme.
- Não sabem que existe outro ser. O encontro não está programado: acontece se as
  rotas se cruzarem.
- Os sons são sílabas sorteadas dentro do universo. Nenhuma palavra humana existe
  lá dentro. Um som vira "compartilhado" quando os dois o associam ao mesmo
  significado (medido, não declarado). Nomes próprios podem surgir assim.
- Capacidades só sobem quando a prática dá resultado (achar algo novo, lembrar
  certo, um plano que chega, ser entendido, aprender observando).
- Sem LLM. Toda a mente é mecanismo local e inspecionável.

Os rótulos "Adam", "Eve", "baga vermelha", "animal grande" e as emoções nomeadas
são do observador. A distinção entre comportamento simulado e experiência
consciente aparece no próprio inspetor.

## Calibração (universos de laboratório)

`npm run calibrate -- 8 14` (8 universos, 14 dias cada):

| Medida | Resultado |
|---|---|
| Sobrevivência | 16 de 16 habitantes vivos |
| Encontro (contato próximo) | 7 de 8 universos, entre o dia 1 e o dia 3 |
| Palavras compartilhadas ao fim | média 4,1 (de 0 a 8) |
| Vínculo forte (confiança e afeto altos) | 5 de 8; em 2 eles se viram e se afastaram; em 1 nunca se encontraram |
| Ataques do animal grande | 2 no total; depois do primeiro, o habitante passa a evitar a área |
| Refeições por dia | 8,7 |

Em 90 dias (3 universos), todos vivos; memória subiu para 0,65–0,91, planejamento
para 0,54–0,79 e comunicação para 0,73–1,0. A aprendizagem social quase não sobe:
num jardim abundante, cada um descobre a comida sozinho antes de precisar observar
o outro. Isso é um resultado, não um defeito.

Uma morte apareceu durante a calibração (Adam, por ataques repetidos à noite perto
da toca do animal). Ela levou a três mecanismos novos: área do ataque marcada como
perigosa, fuga para longe da última posição vista do animal e medo impedindo o sono.
Morte continua possível.

## O que ficou diferente do GENESIS

- Ações primitivas implementadas: mover, olhar, comer, beber, dormir, descansar,
  gesticular (apontar, tocar o peito) e vocalizar (alarme). Ficaram para depois:
  pegar, soltar, golpear, combinar, empilhar, seguir como ação própria (seguir
  surge de "aproximar-se" de quem anda).
- O "Livro do Conhecimento" é a tabela de crenças do inspetor.
- Ainda não há cavernas, peixes nem febre como estado visível.
- Bifurcação pelo Observatório ainda não existe (os snapshots diários existem).
- O corpo 3D detalhado (rosto, expressões) continua sendo a etapa seguinte.

## Comandos úteis

```bash
npm run calibrate -- 8 14                 # resumo de 8 universos de laboratório
npm run headless -- lab.mcosmos 30 --lab minha-semente   # um universo de laboratório, 30 dias, sem janela
```
