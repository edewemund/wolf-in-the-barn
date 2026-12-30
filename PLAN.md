# Improvement plan (approved 2026-12-30)

Based on the user's feedback after playing v0.1. Finish and check one stage before starting the next. The user tries each stage locally before it is pushed, because pushing to `main` redeploys the live game.

## Stage 1: Fair hiding (built and tested locally 2026-12-30, waiting for the user's try-out before pushing)
Feedback: "the movement is too obvious", bells need a 2-second warning, show the keys for moves such as sleep.

Causes found in `game.js`:
- Direction: bots walk at any angle, the player has 8 directions and turns instantly.
- Rhythm: bots walk, then graze 1 to 4.5 s; the player moves whenever a key is held.
- Trough bell: bots walk at 36 x 1.4 = 50, the player only has 36 (walk) or 83 (run), so it cannot be matched.

To do:
- [x] Players and bots use the same movement code: same speeds, smooth turning, gradual starts and stops. Fix the trough speed mismatch.
- [x] Bots look less robotic: curved paths, varied pauses.
- [x] 2-second warning before every bell ("Sleep in 2... 1..."), with a sound, shown to everyone.
- [x] Key buttons on screen (`SPACE Sleep`, `F Eat`, move, run). The right one lights up during the warning; Sleep becomes "Wake up" while lying down.
- [x] Check the balance: better hiding makes the farmer's job harder, so the farmer gets one more shell (wolves + 3, was + 2). Pure guessing with 1 wolf among 12 sheep now works 4 in 12 times, was 3 in 12. Still needs a real playtest.

## Stage 2: Clear goals (two answers needed first)
Feedback: the user did not understand what "eat chickens" means, and asked for a goal so pigs can win if never caught before doing it.
- [ ] Goal on screen ("Eat 3 chickens: 1/3"), "Hold F to eat" when close enough, short practice before a player's first round.
- [ ] Playable pigs for extra players (needs 3+): dig up 3 hidden truffles without being shot. A pig that does so wins alongside whoever else wins. Digging looks suspicious, so it can bait the farmer into wasting shells.
- Ask the user: did they mean a new pig role, or the wolves? Should extra players choose pig or spectator (suggested), or always be pigs?

## Stage 3: Sound
- [ ] Birds, wind, quiet animal noises, soft music that gets tense in the last 30 seconds, volume slider and mute.
- Use clearly licensed free sounds. Ask before downloading any.

## Stage 4: Phones (last, because the buttons depend on the final actions)
- [ ] Same link, played sideways, no install.
- [ ] Wolf and pig: thumb joystick plus Sleep, Run and Eat/Dig buttons.
- [ ] Farmer: drag to aim, separate Shoot button so a finger does not cover the target.
