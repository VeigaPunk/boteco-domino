# Boteco Dominó

Dominó de duplas, do jeito que se joga em mesa de bar, para Android. Você e sua dupla contra a outra dupla: sozinho com o computador, com a turma passando um celular de mão em mão, ou online com um código de sala. Em português ou inglês. Irmão do Boteco Presidente e do Bluff Harbour: mesma estrutura, outro jogo.

**[Instalar com um toque](https://github.com/VeigaPunk/boteco-domino/raw/downloads/boteco-domino.apk)** (Android 8 ou mais novo). Abra o arquivo no celular e permita instalar desta fonte. Todas as versões ficam em [Releases](https://github.com/VeigaPunk/boteco-domino/releases/latest).

*Partnership dominoes as played in Brazilian bars, for Android: solo with computer players, several people sharing one phone, or online with a room code. Portuguese and English. Tap the link above to install.*

Curtiu? Apoie o autor: [assine o Open Design](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_043&ref=88c238593f8e430784a0777a6ea27868) (link de afiliado, o autor ganha comissão).

## iPhone e iPad

O mesmo jogo, na mesma mesa online, em `ios/` (iOS 16 ou mais novo). Não está na App Store: o arquivo `.ipa` se instala com SideStore, AltStore ou Sideloadly, que o assinam com o seu Apple ID. Com um Apple ID gratuito a assinatura vale 7 dias e o SideStore e o AltStore a renovam.

O GitHub Actions (`.github/workflows/ios.yml`) compila num Mac, confere o `.ipa` e joga uma rodada inteira no simulador de iPhone; o arquivo sai no artefato `boteco-domino-ipa`. Ainda não foi testado num iPhone de verdade. A música é Ogg Vorbis: iPhones com iOS antigo, sem suporte a esse formato, ficam só com os efeitos. Em segundo plano o iOS mantém uma mesa online por cerca de 30 segundos.

## Regras

- 28 pedras, do duplo zero ao duplo seis. Quatro jogadores, sete pedras cada, duas duplas: quem senta na sua frente joga com você.
- Na primeira rodada sai quem tem a carroça de sena (o duplo seis), e ela abre a mesa. Depois sai quem bateu a rodada anterior, com a pedra que quiser. Se o jogo fechou, sai a dupla que ganhou a rodada (quem tinha menos pontos na mão); no empate, sai o mesmo jogador de novo.
- Na sua vez, encoste uma pedra com o mesmo número de uma das duas pontas. Sem pedra que sirva, você passa: não há compra.
- Bate quem fica sem pedras. A batida vale pontos para a dupla:
  - **Batida simples**, 1 ponto.
  - **Carroça**, 2 pontos: bater com uma carroça.
  - **Lá e lô**, 3 pontos: a última pedra servia nas duas pontas.
  - **Cruzada**, 4 pontos: bater com uma carroça que servia nas duas pontas.
- Jogo fechado (ninguém tem pedra que sirva): ganha 1 ponto a dupla com menos pontos nas mãos. Empate não dá ponto a ninguém e a próxima rodada vale um a mais.
- A partida vai até 6 pontos (ou 3, ou 10).
- Regras da casa em "Montar a mesa": batidas especiais (ligada; desligada, toda batida vale 1), empate acumula, três níveis de mesa, pedras com pintas coloridas, lembrete de quem passou em quê.

## Como se joga junto

- **Mesa neste celular**: de duas a quatro pessoas no mesmo aparelho. O jogo esconde as pedras e pede para passar o celular a cada vez.
- **Criar mesa online / Entrar numa mesa**: o anfitrião manda o código de seis letras, até quatro pessoas entram, o computador joga nos lugares vazios. O primeiro convidado senta de dupla com o anfitrião, e "Trocar lugares" muda as duplas. O celular do anfitrião comanda a mesa; ninguém recebe as pedras dos outros.
- **O garçom**: na sua vez, "Perguntar ao garçom" sugere uma jogada.

## Código

| Onde | O quê |
| --- | --- |
| `logic.js` | Regras, pontuação, computador e conselho do garçom. Puro e determinístico, sem DOM. |
| `client.js` | Telas, entrada e sessões (sozinho, celular compartilhado, anfitrião, convidado). |
| `src/board.js`, `src/layout.js`, `src/tiles.js`, `src/render.js` | A linha de pedras na mesa, as pedras da mão, o desenho das pedras e o cenário em canvas. |
| `src/room.js`, `src/net.js` | Salas online: o anfitrião comanda; PeerJS só apresenta os aparelhos. |
| `src/i18n.js` | Todos os textos, PT e EN. |
| `android/` | O aplicativo: uma WebView com os arquivos deste repositório. |
| `ios/` | O aplicativo para iPhone e iPad: uma WKWebView com os mesmos arquivos. |
| `showcase/` | Vídeos de divulgação, cartão, roteiros de narração e o texto do post. |

```sh
node tests/rules.mjs && node tests/room.mjs && node tests/layout.mjs   # testes
python3 -m http.server                                                 # jogar no navegador
tools/build-apk.sh                                                     # APK assinado (JDK 17+, Android SDK 36)
```

O APK leva só arquivos versionados no git. A chave de assinatura fica fora do repositório (`~/.config/boteco-domino/`, ou o arquivo apontado por `BOTECO_SIGNING`). Sem ela não dá para atualizar um aplicativo já instalado.

As fontes são SIL OFL 1.1 (`assets-src/fonts/`) e o PeerJS é MIT (`vendor/peerjs/LICENSE`). Dominó é um jogo tradicional; este aplicativo é original e não tem ligação com nenhum outro.
