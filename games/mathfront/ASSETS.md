# Asset credits

## Characters and animations
Quaternius, "Universal Animation Library" 1 and 2 [Standard] (CC0 1.0), https://quaternius.com — the male and
female mannequins and the run, sprint, crouch, jump, slide, climb, roll, hit and death clips.

## Weapons (poly.pizza, CC0 1.0)
Rifle https://poly.pizza/m/K2lXTYFSLC · SMG https://poly.pizza/m/7ehatxr7FY · Shotgun https://poly.pizza/m/ZmPTnh7njL ·
Sniper https://poly.pizza/m/XCIC2Ae4Rb · Launcher https://poly.pizza/m/eJNzLpBsEt

The first-person arm is the same mannequin's right arm with its finger joints kept; the left is its mirror image.
Both are converted to `assets/runner.bin` by `tools/build-assets.mjs`. CC0: no attribution required.

## Map and textures
The SKYLINE city map (`core.js`) and every surface texture (`render.js`, generated on a canvas at load) are
original to this game. No image files are shipped for the map.

## Audio
- Footsteps, wall steps, hand grabs and slides are generated in `game.js` (no files).
- Rifle: Tabasco, Gunshot Sounds (CC0), https://opengameart.org/content/gunshot-sounds
- Reload: SpringySpringo (CC0), https://opengameart.org/content/gun-reload-sounds
- Explosion, low explosion, bounce, pin: Kenney Sci-Fi Sounds (CC0), https://kenney.nl/assets/sci-fi-sounds
- Footsteps are synthesised in the browser.
Original licenses are in `assets/audio/`.
