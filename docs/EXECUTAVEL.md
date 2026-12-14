# Executável do Microcosmos

O Microcosmos pode ser usado sem abrir o código: um instalador para Windows é
gerado no GitHub a cada atualização, e o programa instalado se atualiza sozinho.

## Instalar (uma vez)

1. Abra as [releases do repositório](https://github.com/Brantsigma/microcosmos/releases).
2. Na release mais recente, baixe `Microcosmos-Setup-<versão>.exe` e abra.
3. O instalador não pede administrador: instala só para o seu usuário, cria o
   atalho **Microcosmos** na área de trabalho e no menu Iniciar e abre o programa.

O instalador não tem assinatura digital, então o Windows pode mostrar "O Windows
protegeu o computador" (ou "o seu PC"). Clique em **Mais informações** e depois no
botão **Executar** (assim mesmo). Isso só acontece na primeira instalação.

Antes de abrir o executável pela primeira vez, feche o Microcosmos que estiver
aberto pelo terminal (`npm run dev`), para os dois não usarem o mesmo universo
ao mesmo tempo.

## Atualizações

Com o repositório público, o programa encontra as versões novas sozinho, sem
nenhuma configuração.

### Se o repositório voltar a ser privado

Aí o programa precisa de uma chave de leitura do GitHub (um *fine-grained
personal access token*) para enxergar as versões novas, e o rodapé mostra
**receber atualizações…**.

1. No rodapé do Observatório, clique em **receber atualizações…**.
2. Clique em **Abra a página do GitHub**. O nome, a validade (1 ano) e a
   permissão **Contents: Read-only** já vêm preenchidos.
3. Em **Repository access**, escolha **Only select repositories** e marque
   **microcosmos**.
4. Clique em **Generate token**, copie a chave, cole no Observatório e clique em
   **Conectar**.

A chave fica guardada cifrada só nesse computador (com a proteção de dados do
Windows) e só permite ler o repositório. Quando ela expirar, o rodapé mostra
**reconectar ao GitHub…** e basta repetir os passos.

## Como as atualizações chegam

- Cada atualização do código nos ramos `main` e `experimento-001` dispara o
  workflow **Executável** no GitHub Actions: testes, build do Windows e uma
  release nova (`v0.6.N`).
- O programa procura versões novas ao abrir e depois a cada hora. Quando acha,
  baixa em segundo plano (só as partes que mudaram) e avisa: **Reiniciar agora**
  salva o universo, instala e reabre. Se preferir, a versão nova entra sozinha
  quando você fecha o programa.
- O rodapé mostra a versão instalada e o estado: procurando, atualizado,
  baixando, pronta.

## O universo continua o mesmo

O executável usa a mesma pasta de dados do `npm run dev`
(`%APPDATA%\microcosmos`), então abre o mesmo universo. Atualizar ou desinstalar
não apaga os universos. Só um Microcosmos abre por vez: abrir o atalho com o
programa já aberto apenas traz a janela para a frente, porque dois programas no
mesmo arquivo de universo o corromperiam.

## Se algo der errado

O programa registra o que acontece em `%APPDATA%\microcosmos\logs\main.log`
(abertura, falhas da simulação, buscas e instalações de versões). Esse arquivo
diz o que houve.

## Para quem mexe no código

```bash
npm run dist:win   # gera o instalador em dist/ (no Windows)
npm run dist:dir   # gera o programa desempacotado em dist/, para testar
```

A configuração do pacote está em `electron-builder.yml` e o ícone em
`build/icon.svg` (`build/icon.png` é a versão em 512×512 usada pelo pacote).
A atualização automática fica em `app/updater.ts`.
