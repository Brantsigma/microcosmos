# Experiment 001 — guia do observador

Estado: motor `0.6.0-diorama`, 13/12/2026. Etapas G0 a G4 do [GENESIS](GENESIS.md)
implementadas, mais o bloco "vida diária" e o jardim novo em diorama
([VISUAL](VISUAL.md)).

## Como começar

No Windows, o jeito mais simples é o executável, que se atualiza sozinho pelo
GitHub: veja [EXECUTAVEL.md](EXECUTAVEL.md). A partir do código:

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

O universo que já existe continua com o jardim em que nasceu. Para começar outro
com o jardim novo (vales, rio com meandros, cachoeira, lago, alagado, trilhas):
**novo universo…** no rodapé. O atual é guardado num arquivo com a data no nome,
nunca apagado.

## O que você vê

- **Jardim em diorama.** Uma ilha de terra recortada sobre um mar de névoa, com
  luz que segue a hora do dia, vento, água viva, partículas e som ambiente
  (detalhes em [VISUAL](VISUAL.md)). Arraste para mover, botão direito para girar,
  roda do mouse para zoom, WASD/setas para andar, Q/E para girar, duplo clique para
  centralizar. Clique num lugar para ver o terreno e as propriedades ocultas das
  plantas (só você vê). Qualidade gráfica e som no canto superior direito.
- **Adam e Eve.** Humanoides low-poly com postura ligada à ação: andar, comer,
  beber, sentar abraçando os joelhos, deitar de costas acordado no escuro, dormir,
  apontar, chamar. Parados, respiram, trocam o peso de perna e olham ao redor.
  Quando emitem um som, aparece um balão com o som e, embaixo, a legenda do
  observador com interrogação (é interpretação, não tradução).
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

## Vida diária (motor 0.5)

Depois de 33 dias do primeiro universo, eles passavam ~90% do dia parados, só se
procuravam quando o outro estava à vista e o sono "piscava" a cada minuto de
madrugada. Mudou:

- **Sono contínuo**: dormem com o escuro e acordam com a luz, descansados. Frio
  demais acorda; dormir encostado no outro esquenta (+3 °C).
- **Inquietação**: ficar parado acordado de dia gera vontade de se mexer (mais em
  quem é curioso). Andam para rever lugares com frutos, subir para ver longe ou
  voltar a lugares bons.
- **Procura e chamado**: quem sente falta do outro vai aonde o viu por último, ao
  lugar onde ele dorme ou de onde veio o chamado, e chama. Se já há um som para o
  nome do outro, chama pelo nome; quem ouve o próprio nome reconhece.
- **Resumo do dia** na crônica, à meia-noite: tempo juntos, trocas de sinais,
  chamados, distância andada e refeições de cada um.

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

Depois da vida diária, no jardim novo (v2), `npm run calibrate -- 8 14`: 16 de 16
vivos, encontro nos 8 universos (dia 1 ou 2), média de 8,8 palavras
compartilhadas, nenhum ataque, 7 refeições por dia. Em 33 dias, eles andam metade
do dia claro e passam cerca de 9 horas por dia juntos (4 universos, todos vivos).

## O que ficou diferente do GENESIS

- Ações primitivas implementadas: mover, olhar, comer, beber, dormir, descansar,
  gesticular (apontar, tocar o peito) e vocalizar (alarme). Ficaram para depois:
  pegar, soltar, golpear, combinar, empilhar, seguir como ação própria (seguir
  surge de "aproximar-se" de quem anda).
- O "Livro do Conhecimento" é a tabela de crenças do inspetor.
- Ainda não há cavernas, peixes nem febre como estado visível.
- Bifurcação pelo Observatório ainda não existe (os snapshots diários existem).
- O corpo 3D detalhado (rosto, expressões) continua sendo a etapa seguinte.
- O jardim do G1 foi refeito (terreno v2 e diorama, motor 0.6). Universos antigos
  continuam com o terreno v1.

## Comandos úteis

```bash
npm run calibrate -- 8 14                 # resumo de 8 universos de laboratório
npm run headless -- lab.mcosmos 30 --lab minha-semente   # um universo de laboratório, 30 dias, sem janela
```
