<p align="center"><img src="pictures/hero.png" alt="RoPals: an alert for a friend request, a lost friend and a favorite who started playing" width="100%"></p>

# RoPals: Friend Alerts for Roblox

Somebody sends you a friend request, or quietly drops you, and Roblox tells you whenever it feels like it. RoPals tells you in seconds.

It's a free browser extension for Chrome, Edge, Brave, Opera and Firefox. No account, no ads, nothing to pay for.

## What you get

| Alert or tool | What it does |
|---|---|
| **Friend requests** | An alert with Accept and Decline right on it |
| **New friends** | Know when they said yes, or when an old friend came back |
| **Lost friends** | Who left, how long you were friends, and whether the account was banned or deleted |
| **Name changes** | Who a friend used to be, so nobody turns into a stranger on your list |
| **Private notes** | Write down who somebody is. Only you see it, and it shows up in their alerts |
| **Favorites** | Star a friend and hear when they come online or start a game, with a Join button |
| **Your other accounts** | New and lost friends on accounts you've used in this browser before |
| **History** | The last 500 changes, and you can save them as a file |

### See everything that changed

<img src="pictures/activity.png" alt="The Activity tab with requests, new friends and lost friends" width="640">

### See who's on and join them

Sort by who's online, oldest, newest or name, and search by name or note.

<img src="pictures/friends.png" alt="The Friends tab with online friends first, Join buttons and favorites" width="640">

### Answer requests without opening Roblox

<img src="pictures/requests.png" alt="The Requests tab with Accept and Decline buttons" width="640">

### Quiet when you want it

<img src="pictures/settings.png" alt="The Settings tab" width="640">

Turn off the kinds you don't care about, pick how often it checks, snooze for an hour, or hold alerts until you leave your game.

## Install

**Firefox**: [get RoPals from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ropals/) and press **Add to Firefox**.

**Chrome, Edge, Brave, Opera** (the Opera store page is on its way):

1. Press the green **Code** button above, then **Download ZIP**, and unpack it somewhere it can stay.
2. Open `chrome://extensions` (`edge://`, `brave://` and `opera://` work the same) and turn on **Developer mode**.
3. Press **Load unpacked** and pick the `extension` folder.

Then sign in to Roblox in the same browser. That's the whole setup.

## Good to know

- Your browser has to be running. When it was closed, you see what changed as soon as it opens. In Chrome, Edge and Brave you can allow background apps in the browser's system settings, and then alerts keep coming with the window closed.
- It looks every 10 seconds. A slider in Settings changes that to anything from every second to once a minute. When Roblox says it's too much, RoPals drops to every 10 seconds for a while. When the top says "Live", Roblox sends friend news itself, and the slider only counts for favorites. Those are looked up a bit less often, every 5 seconds at most.
- Friend requests are only checked for the account you're signed in to. Roblox shows them to nobody else.
- With "Hold while I play" on, friend news waits for you. Favorites who came online in the meantime are skipped, since that's old news by then.
- Firefox can't put buttons on alerts. Click the alert to open the right Roblox page.
- Names are compared every 3 hours, for the account you're signed in to.
- Friends who hide their online status stay hidden. Roblox decides that, not me.
- Roblox doesn't say who ended a friendship, so removing somebody yourself also shows up as a lost friend.
- "Friends since" comes from Roblox. When it has no date, you won't see one.

## Something wrong?

| You see | Do this |
|---|---|
| **No alerts at all** | Press **Send a test alert** in Settings. If nothing shows, your system is blocking your browser's notifications. |
| **Sign in to Roblox to start** | Sign in on roblox.com in the same browser. |
| **Needs access to Roblox** | Press **Allow** next to it. |
| **Roblox is limiting checks** | Wait a few minutes. Roblox limits how often anyone may ask. |

## Privacy

Everything stays in your browser. It talks to Roblox and nobody else. The [privacy page](PRIVACY.md) has the details.

## For developers

Plain JavaScript, no build step for `extension/`. With Node 22 or newer:

```
npm install
npx puppeteer browsers install firefox
npm run build
npm test
```

The tests run the extension in hidden Chromium and Firefox against a fake Roblox. They need `openssl` on your PATH.

## Credits

Made by **Pops** · [GitHub](https://github.com/LostMorality)

## License

Copyright (c) 2026 Pops. Free to use, change and share under the [MIT License](LICENSE), as long as the copyright notice stays in.

Not made by or connected to Roblox Corporation. The accounts in the pictures are well-known Roblox accounts used as examples. They have nothing to do with RoPals.
