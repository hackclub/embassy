# Hardware projects

Hardware counts, and it counts the same hours as software. The difference is that the evidence looks different: photos, schematics and build notes instead of a commit history.

## What you can make

Any original hardware project. A keyboard, a small robot, a weather station, LED art, a PCB badge. Adapting an open-source design is allowed if you make it yours: new case, new firmware, a real change to the circuit.

Double-dipping with another Hack Club hardware program (Blueprint, Stasis, Fallout, and so on) is not allowed. One project, one program.

## Logging build time

- **Firmware and code**: Hackatime, linked to the project, as usual.
- **CAD, PCB design and assembly**: log it by hand in the journal with photos and the time you spent.
- **Sessions**: one journal entry per sitting, with what you did and what is in front of you on the desk.

A journal entry that says "worked on the case" is not enough. "Second version of the case, moved the USB port to the left because the first version blocked the battery: 2h" is.

## Journal template

Put this at the top of `JOURNAL.md` in your repo:

```md
---
title: "Your project name"
author: "Your name"
description: "One sentence about the project"
created_at: "2026-11-01"
---
```

And for each session:

```md
## November 8th: second case revision

Printed the new case, the USB port clears the battery now. Still 2mm too
tight around the display, so the next version widens the bezel.

![case](photos/case-v2.jpg)

**Total time: 2h**
```

## What to include in the repo

- firmware source and the board pinout
- CAD files (STL/STEP), not only screenshots
- schematics and PCB design files if you made a board
- a bill of materials with links to the parts
- photos of the build, including the ugly middle stages

## What you can submit

One of:

- a working prototype that does the thing
- a finished build
- for larger projects, a polished design package: clean code, CAD, schematics, wiring diagram, BOM, and a plan you could hand to a fab

The third option is for projects that do not fit in a shipping box. Say so in the README if that is what you are submitting.

## Before submitting

- the firmware builds from the repo, with the pin map in the README
- the journal has photos for each session
- the hours in Hackatime plus the hand-logged CAD/assembly time match the journal
- no AI-generated journal entries or README prose
- the project is not a direct copy of a kit or another program's project
