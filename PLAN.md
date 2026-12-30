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

## Stage 2: Clear goals (built and tested locally 2026-12-31)
Feedback: the user did not understand what "eat chickens" means, and asked for a goal so a pig can win if never caught. They later said "I meant the wolves", so there is no pig role; this stage makes the wolf's goal clear.
- [x] Goal always on screen ("Eat 3 chickens: 1/3", "Catch the wolf: 0/1").
- [x] "Hold F to eat" with a progress ring when a chicken is close enough, sent only to that wolf.
- [x] Role card explains that you are a wolf dressed as a sheep. 8 seconds to read it before the round starts (no clock, shots or eating).
- [x] Practice alone (about a minute): walk, sleep, wake up, eat. From the first screen or the lobby.

## Stage 3: Sound (built and tested locally 2026-12-31)
- [x] Wind, birds, quiet sheep, pig and chicken noises.
- [x] Soft music that turns fast and tense in the last 30 seconds, and dips under the bell warning.
- [x] Volume slider and mute (button at the bottom left, or the M key). The browser remembers the setting.
- Decision: every sound is generated in `public/audio.js`, so no sound files were downloaded and there is nothing to license. Recorded CC0 sounds could replace the animal voices later if they sound too electronic. See `docs/CREDITS.md`.

## Stage 4: Phones (built 2026-12-31, tested with an emulated phone and emulated touch, not on a real phone)
- [x] Same link, played sideways, no install. Held upright during a round, it asks you to turn the phone.
- [x] Wolf: thumb joystick (any direction) plus Eat, Sleep and Run buttons, in the empty strips beside the field.
- [x] Farmer: drag anywhere to push the crosshair, separate Shoot button. Tapping the field never fires.
- [ ] Try it on a real iPhone and a real Android phone.
