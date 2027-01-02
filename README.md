# Wolf in the Barn

**An online party game where wolves hide among the sheep and the farmers hunt them.**

![Node.js](https://img.shields.io/badge/Node.js-WebSockets-339933?logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Canvas%202D-f7df1e?logo=javascript&logoColor=black)
![Version 0.1](https://img.shields.io/badge/version-0.1-b3261e)

![The farmer's view: sheep, pigs and chickens in a field. One of the sheep is a player.](docs/game.jpg)

It's for 2 to 10 players in a browser. When the bell rings, every animal freezes, sleeps, runs to the trough or scatters, and the wolves have to copy them. A 2-second warning tells everyone which bell is coming. The farmers watch for the sheep that gets it wrong. Everybody plays, and the teams change every round.

## Play it

**[Play online](https://wolfinthebarn.onrender.com/)**, with nothing to install. The free server naps when nobody is playing, so the first room can take about a minute to open.

To run it on your own computer, you need [Node.js](https://nodejs.org).

```
git clone https://github.com/edewemund/wolf-in-the-barn.git
cd wolf-in-the-barn
npm install
npm start
```

Open http://localhost:3000, create a room and send your friends the link (or let them scan the QR code). They type a name and they're in. On your own computer, friends on the same WiFi can join with the address printed in the terminal, and the 4-letter code works too.

| Role | Controls | Wins by |
| --- | --- | --- |
| Wolf | WASD or arrows to move, Shift to run, Space to sleep and wake up, hold F by a chicken to eat it | Eating enough chickens before time runs out, or the farmers running out of shells |
| Farmer | Move the mouse to aim, click to shoot | Finding every wolf, or keeping the chickens safe until time runs out |

It also works on a phone held sideways: a joystick and buttons for the wolf, a joystick (or dragging) to aim and a Shoot button for the farmer.

New to it? Press **Practise alone** on the first screen for a one-minute lesson.

The host picks the teams, for example 2 farmers against 4 wolves. The game then sets the shells and the number of chickens so both sides have a fair chance: with 3 farmers against 1 wolf, each farmer gets a single shell.

If your phone drops the connection, for example because you switched apps to share the link, you get your place back when you return.

## How it works

- The server runs the whole game 20 times a second. Browsers only send key presses and draw what they get back.
- Each player gets their own version of the game state. A farmer's version never says which sheep is a wolf, so reading the network traffic won't give it away.
- There's no build step and no game engine. The only dependency is `ws`, for WebSockets. One small library, bundled in `public/`, draws the QR codes.

| File | What it does |
| --- | --- |
| `game.js` | Rules, animal behaviour and all the tuning numbers |
| `server.js` | Web server, rooms and messages |
| `public/audio.js` | Music and sounds, all generated in code (see [credits](docs/CREDITS.md)) |
| `public/` | The game screen, controls and sound |
| `test/` | Automated tests, plus `balance.js`, which simulates rounds to check both sides can win |

Run the tests with `npm test`.

## Where it's at

Version 0.1 is playable. It's online at https://wolfinthebarn.onrender.com (after a quiet spell, the first room can take about a minute to open while the free server wakes up). The speeds and timings still need tuning with real groups of players.
