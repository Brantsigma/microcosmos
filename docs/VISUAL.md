# Direção de arte e renderização do jardim

Motor `0.6.0-diorama`, 13/12/2026. Este documento explica como o Observatório
desenha o jardim e por quê. Nada aqui muda a simulação: o renderizador só lê o
estado e desenha.

## A ideia

**O primeiro mundo, como um diorama vivo.** O jardim é uma ilha de terra
recortada, flutuando sobre um mar de névoa, vista por uma lente longa, como uma
maquete na mesa do criador. Por cima dela há um vale natural intocado: um rio que
desce do planalto, uma cachoeira, um lago com alagado, matas de densidades
diferentes, clareiras, um campo alto pedregoso e trilhas de bicho.

Três camadas de leitura, de longe para perto:

1. **Silhueta e manchas** (zoom aberto): massas de mata escuras, campos claros, a
   linha azul do rio e o lago. Dá para ler o mapa em um segundo.
2. **Transições** (zoom médio): bordas de mata com arbustos, árvores solitárias
   grandes no campo (pontos de foco), trilhas de terra estreitas, flores em manchas,
   juncos na beira d'água.
3. **Detalhe** (de perto): capim tingido pela cor do chão, pedrinhas, samambaias,
   troncos caídos, frutos nas plantas, a postura de Adam e Eve.

## O que é simulação e o que é cenário

| Elemento | Na simulação? |
|---|---|
| Relevo, rio, lago, alagado, mata, campo, rocha | sim (terreno v2) |
| Nível próprio da água, cachoeira | sim (o rio desce do planalto) |
| Trilhas | sim: andar nelas custa menos |
| Plantas com frutos (P1 a P5) e frutos | sim |
| Árvores, arbustos, capim, flores, pedras, troncos | não: cenário gerado da mesma semente |
| A moldura de colinas em volta do jardim e o recorte de terra | não: só cenário. Nada fora do jardim existe para Adam e Eve |
| Mar de névoa, partículas, vento, som | não |

## Terreno v2 e universos antigos

Universos novos nascem com o gerador v2 (`meta.terrainVersion = 2`). Universos
salvos antes ficam com o terreno com que nasceram (v1), bit a bit; há um teste que
garante isso. O Observatório desenha os dois.

Para ver o jardim novo com o universo atual guardado: **novo universo…** no rodapé.
O arquivo atual não é apagado: ele é renomeado com a data
(`experiment-001-arquivo-AAAAMMDD-HHMMSS.mcosmos`, na mesma pasta) e um universo
novo nasce com outra semente e o GENESIS PROTOCOL.

## Paleta e luz

- Cores pensadas como numa pintura (sRGB) e convertidas para luz linear antes do
  shader. Isso evita o aspecto lavado.
- Tom neutro (Khronos PBR Neutral), que preserva matiz e saturação.
- Tudo deriva da altura do sol: céu, névoa, luz direta, luz do céu, exposição e a
  cor da água mudam juntos, sem saltos. Pontos de controle: noite de lua (azul e
  legível), hora azul, nascer/pôr (luz rasante quente, sombra lilás), manhã e
  meio-dia.
- Nuvens deixam tudo mais cinza, enfraquecem o sol e projetam sombras que andam
  pelo chão.
- Névoa de distância proporcional ao zoom (perspectiva aérea sem apagar o jardim).
- Copas com normais "de volume" (a copa se ilumina como uma massa macia, não como
  facetas) e luz atravessando as folhas no contraluz.
- Oclusão de ambiente em duas camadas: calculada no relevo (vales e encostas) e em
  tela (GTAO) na qualidade alta.
- Acabamento final: brilho suave (sol na água, vaga-lumes), foco seletivo leve no
  alto e embaixo da tela (efeito de maquete), vinheta e um toque frio à noite.

## Vida ambiental

- Vento com rajadas lentas e direção que gira devagar; árvores, arbustos, capim e
  juncos balançam com pesos diferentes.
- Água: cor pela profundidade, transparência na beira, espuma na margem e na
  corredeira, ondulação na direção da correnteza, reflexo do céu e brilho do sol.
  A cachoeira tem lâmina animada e respingos.
- Partículas (calculadas na placa de vídeo, custo fixo): pólen ao sol, folhas
  caindo das copas, vaga-lumes à noite nos lugares úmidos, chuva inclinada pelo
  vento, névoa em lâminas que se acumula nos fundos de vale ao amanhecer.
- Som ambiente sintetizado (sem arquivos): vento, água perto do rio, cachoeira,
  pássaros de dia, grilos à noite, chuva. Botão ♪ liga e desliga.

## Câmera

Perspectiva com lente longa (30°), quase isométrica. Perto, a câmera desce e
mostra o horizonte; longe, sobe e mostra o mapa. Todo movimento é amortecido.

| Ação | Controle |
|---|---|
| Mover | arrastar com o botão esquerdo, ou WASD / setas |
| Girar e inclinar | arrastar com o botão direito (ou Shift + arrastar); Q / E giram 45° |
| Aproximar | roda do mouse, + / − |
| Centralizar | duplo clique num lugar |
| Acompanhar um habitante | clicar nele (ou no nome no painel) |

Ao acompanhar um habitante de perto, as copas entre a câmera e ele ficam vazadas
para ele não sumir na mata.

## Qualidade e desempenho

Seletor no canto superior direito (fica salvo). Medidas na cena típica (zoom médio
sobre os habitantes):

| | alta | média | baixa |
|---|---|---|---|
| Mapa de sombra | 4096 | 2048 | 1024 |
| Oclusão em tela (GTAO) | sim | não | não |
| Brilho suave | sim | sim | não |
| Antisserrilhado (MSAA 4×) | sim | sim | não |
| Densidade de capim e detalhes | 100% | 60% | 35% |
| Resolução máx. | 2× | 1,25× | 1× |

- Vegetação instanciada por blocos de 45×45 células: cada bloco é recortado pela
  câmera e troca árvores por versões simples longe dela. Capim, flores e pedrinhas
  somem com a distância.
- O canto inferior direito mostra quadros por segundo, chamadas de desenho e
  triângulos (somando sombra e oclusão).
- Na qualidade alta: cerca de 600 a 1.100 chamadas de desenho e 6 a 12 milhões de
  triângulos por quadro, somando todas as passadas. Para a RTX 4060 Laptop isso
  deve rodar a 60 fps em 1080p; se não rodar, a qualidade média tira a passada
  mais cara (GTAO) e reduz a densidade.

## Arquivos

`src/observatory/garden/`:

| Arquivo | O que faz |
|---|---|
| `renderer.ts` | monta a cena, luz por horário, sombras ajustadas ao zoom, entrada, qualidade |
| `space.ts` | campo estendido (jardim + moldura), recorte do diorama, alturas suaves, trilhas suavizadas |
| `terrain-view.ts` | chão pintado por shader, oclusão do relevo, paredes de terra do recorte, mapa mental |
| `water-view.ts` | água e cachoeira |
| `flora.ts` | árvores, arbustos, capim, flores, juncos, pedras e troncos; distribuição, blocos e LOD |
| `plants-view.ts` | plantas da simulação e frutos |
| `sky.ts` | paleta pela altura do sol, céu, estrelas, lua, mar de névoa |
| `atmosphere.ts` | partículas e névoa nos vales |
| `post.ts` | GTAO, brilho, tom e acabamento |
| `camera-rig.ts` | câmera amortecida |
| `ambience.ts` | som ambiente |
| `beings.ts` | Adam, Eve e os animais |
| `shaders.ts` | vento, sombra de nuvens, contraluz nas folhas, recorte de copas |
