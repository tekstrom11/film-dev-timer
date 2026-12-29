# Film Dev Timer

A step-by-step timer for developing color negative film at home with the CineStill Cs2 two-bath kit. It runs in the browser on a phone, tablet or computer, works offline, and needs no account. Unofficial; not affiliated with CineStill.

## Using it

1. On **Chemistry**, set the volume and the date you mixed it.
2. On **This batch**, set rolls, exposures and push. The developer time updates as you go.
3. Tap **Test sound**, then **Start pre-bath**.
4. The pre-bath is untimed. Tap **Developer is in. Start** once the developer is in the tank.
5. At each chemical change the timer waits until you tap to say it's done.

| Screen | Sound | Meaning |
|---|---|---|
| Dark | Low tone as it begins | Leave the tank alone |
| Amber | Ding | An action is 5 seconds away |
| Red, blue, teal or gray | Two rising notes | Agitate or invert now |
| Cream | Three notes, then two reminders | The step is over; the app is waiting for you |

The low tone only follows continuous agitation. After a set of four inversions you stop when you've done four.

## The rules it follows

`developer time = 3:30 × push × (1 + 3% × rolls already processed × 1000 / volume in ml)`

- Push: +1 stop ×1.30, +2 stops ×1.75, +3 stops ×2.50.
- Recommended capacity: 8 rolls of 36 exposures per liter. You can go past it, with a warning.
- Other lengths count as exposures ÷ 36. The sheet doesn't state this rule for reuse, but its capacity chart follows it.
- An inversion that would fall in the last 10 seconds of a step is skipped.
- Blix is always 6:00 and the wash 3:00.

These live in `js/process.js`.

## Your chemistry record

It is stored on the device and doesn't sync. **Save chemistry file** makes a copy you can keep or load on another device. Safari can clear stored data if the app isn't used for a while, so save the file after each session.

## Running it on a computer

    python3 -m http.server 8000

Open http://localhost:8000. Opening `index.html` directly won't work. Add `?speed=20` to the address to rehearse a batch at 20 times normal speed. Practice batches count toward the chemistry record, so correct it afterwards.

Run the tests with `npm test` (needs Node; nothing to install).

## Putting it online with GitHub Pages

1. On github.com, create an empty **public** repository named `film-dev-timer`, with no README.
2. In this folder, run the following with your GitHub username:

       git remote add origin https://github.com/USERNAME/film-dev-timer.git
       git push -u origin main

   Git asks you to sign in. GitHub needs a personal access token here instead of your password. GitHub Desktop handles sign-in for you if you'd rather avoid that.
3. In the repository, open **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or so, open `https://USERNAME.github.io/film-dev-timer/` in Safari on each device, then **Share → Add to Home Screen**.

Open the home screen app once while online before relying on it offline. It may keep a separate record from the Safari tab, so always use the same one.

### Publishing a change

Raise `VERSION` in `sw.js`, commit and push. Devices then show **Update ready. Reload** on the first screen. Without the new version number they keep the old files.

If this folder is inside OneDrive or another syncing service and git reports odd errors, move it somewhere that isn't synced.
