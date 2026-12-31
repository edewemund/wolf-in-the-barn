# Wolf in the Barn

**An online party game where wolves hide among the sheep and one farmer hunts them.**

![Node.js](https://img.shields.io/badge/Node.js-WebSockets-339933?logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Canvas%202D-f7df1e?logo=javascript&logoColor=black)
![Version 0.1](https://img.shields.io/badge/version-0.1-b3261e)

![The farmer's view: sheep, pigs and chickens in a field. One of the sheep is a player.](docs/game.jpg)

It's for 2 to 10 players in a browser. When the bell rings, every animal freezes, sleeps, runs to the trough or scatters, and the wolves have to copy them. A 2-second warning tells everyone which bell is coming. The farmer watches for the sheep that gets it wrong. Everyone else can see who the wolves are, but the farmer can't.

## Play it

You need [Node.js](https://nodejs.org).

```
git clone https://github.com/edewemund/wolf-in-the-barn.git
cd wolf-in-the-barn
npm install
npm start
```

Open http://localhost:3000, create a room and share the 4-letter code. Friends on the same WiFi can join with the address printed in the terminal.

| Role | Controls | Wins by |
| --- | --- | --- |
| Wolf | WASD or arrows to move, Shift to run, Space to sleep and wake up, hold F by a chicken to eat it | Eating enough chickens before time runs out, or the farmer running out of shells |
| Farmer | Move the mouse to aim, click to shoot | Finding every wolf, or keeping the chickens safe until time runs out |

It also works on a phone held sideways: a joystick and buttons for the wolf, a joystick (or dragging) to aim and a Shoot button for the farmer.

New to it? Press **Practise alone** on the first screen for a one-minute lesson.

The farmer changes every round, and the host picks 1 to 3 wolves.

## How it works

- The server runs the whole game 20 times a second. Browsers only send key presses and draw what they get back.
- Each player gets their own version of the game state. The farmer's version never says which sheep is a wolf, so reading the network traffic won't give it away.
- There's no build step and no game engine. The only dependency is `ws`, for WebSockets.

| File | What it does |
| --- | --- |
| `game.js` | Rules, animal behaviour and all the tuning numbers |
| `server.js` | Web server, rooms and messages |
| `public/audio.js` | Music and sounds, all generated in code (see [credits](docs/CREDITS.md)) |
| `public/` | The game screen, controls and sound |
| `test/` | Automated tests, plus `balance.js`, which simulates rounds to check both sides can win |

Run the tests with `npm test`.

## Where it's at

Version 0.1 is playable. It's online at https://wolf-in-the-barn.onrender.com (the first visit can take about a minute while the free server wakes up). The speeds and timings still need tuning with real groups of players.
