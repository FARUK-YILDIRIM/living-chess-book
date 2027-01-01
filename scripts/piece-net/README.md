# The network that reads pieces

`src/vision/pieceNetWeights.ts` holds a small network that names what is printed on one square. These
scripts made it. Nobody needs them to build or change the app: see
[ADR-0028](../../docs/adr/0028-reading-diagrams-with-a-small-network.md) for what it does and why.

`boards.py` draws positions the way books print them, with pieces from many sets, and then spoils them the
way scanners do. `train.py` teaches the network from that, and `export.py` packs it for the app.

```bash
pip install numpy scipy pillow jax optax
python train.py --sets SETS/train --unseen SETS/test --out net.pkl
python export.py net.pkl ../../src/vision/pieceNetWeights.ts
```

A set is a folder of twelve pictures with a clear background: `K.png` to `P.png` for White, and `k_.png` to
`p_.png` for Black. None are kept in this repository.

## What it learned from

Only sets that may be used freely, 32 in all:

| Source | Sets | Licence |
|---|---|---|
| [Lichess](https://github.com/lichess-org/lila/blob/master/COPYING.md) | cburnett, merida, mpchess | GPL |
| | chessnut | Apache 2.0 |
| | fantasy, spatial, celtic | MIT |
| | rhosgfx | CC0 |
| | chess7, companion, leipzig | freeware fonts |
| [PyChess](https://github.com/pychess/pychess) | alfonso, chessicons, chessmonk, freestaunton, kilfiger, kosal, magnetic, maya, merida_new, regular | GPL-3.0, as part of the program |
| Knights, from KDE | gray, plain, xboard2 | GPL |
| XBoard | its own set | GPL |
| Fonts with chess characters | DejaVu, FreeSerif and FreeMono, Noto, Symbola | Bitstream Vera, GPL with the font exception, OFL, free for any use |

It also saw every other diagram of a scanned book from 1921 that is in the public domain, since no set drawn
for a screen looks like metal type on old paper. Twenty more sets, whose licences limit their use, were only
used to test how well it reads designs it never saw. No picture of any of them is in the app.
