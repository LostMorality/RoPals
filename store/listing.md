# Store texts

Copy these into the store forms. Pictures are in this folder. `firefox/` has the ones for Firefox (no buttons on alerts) and `opera/` the ones for Opera (three at most).

## Name
RoPals: Friend Alerts for Roblox

## Short description (from the manifest)
Tells you right away when you get a friend request, make a new friend, lose one, or a favorite starts playing.

## Description
RoPals tells you when something changes on your Roblox friends list, within seconds and not the next day.

ALERTS FOR
• Friend requests, with Accept and Decline on the alert
• New friends, and old friends who came back
• Lost friends: who left, how long you were friends, and whether the account was banned or deleted
• Name changes: who a friend used to be
• Favorites: star a friend and hear when they come online or start a game, with a Join button

ALSO IN IT
• A list of the last 500 changes that you can save as a file
• Your friends list with search and sorting, who is online and what they are playing
• Private notes, so you remember who somebody is. Only you can see them
• All waiting friend requests in one place
• New and lost friends on the other accounts you've used in this browser
• You choose how often it checks, from every second to once a minute
• Snooze for an hour, or hold alerts until you leave your game
• Dark and light look

PRIVATE
Everything stays in your browser. It has no server, no ads and no tracking, and it only talks to Roblox. It never reads your password or login cookie.

GOOD TO KNOW
Your browser has to be running. What you missed while it was closed shows up when you open it. Friends who hide their online status stay hidden. In Firefox alerts have no buttons, so click the alert instead.

Free and open source: https://github.com/LostMorality/RoPals

Not made by or connected to Roblox Corporation.

## Category
Chrome: Social Networking. Edge: Social. Firefox: Alerts & Updates, Social & Communication.

## Links
- Website: https://github.com/LostMorality/RoPals
- Privacy policy: https://github.com/LostMorality/RoPals/blob/main/PRIVACY.md

## Single purpose (Chrome)
Tells the user about changes to their own Roblox friends list: requests, new friends, lost friends, and chosen friends coming online.

## Why each permission (Chrome, Edge)
- **alarms**: keeps the checks going, also after the browser put the extension to sleep.
- **background**: keeps alerts coming when the last window is closed, if the user allowed background apps in the browser.
- **notifications**: shows the alerts. This is the main job of the extension.
- **storage**: keeps the last known friends list to compare with, plus history, favorites, notes and settings, on this computer.
- **friends.roblox.com**: friends list, friend requests, online friends, and accepting or declining when the user presses the button.
- **users.roblox.com**: which account is signed in, names, and name changes.
- **thumbnails.roblox.com, rbxcdn.com**: profile pictures.
- **presence.roblox.com**: whether the user is in a game, for "Hold while I play".
- **apis.roblox.com/profile-insights-api**: when a friendship began.
- **realtime-signalr.roblox.com**: Roblox's live feed, for faster alerts when it is available.
- **Remote code**: none. Everything is in the package.

## Data questions
- It handles usernames, user IDs and friends lists (Chrome: tick "Personally identifiable information"). They are stored only on the user's computer and exchanged only with Roblox.
- Not sold, not used for anything else, not used for credit.
- Firefox: the manifest says no data collection, because nothing goes to the developer or anyone but Roblox.

## Notes for reviewers
Needs a signed-in Roblox account in the same browser. Open the extension, go to Settings and press "Send a test alert" to see an alert without waiting for a friend. Friend changes show up within about 10 seconds. The slider under Settings, Checking makes that 1 to 60 seconds. The code is not minified. A test account can be provided on request.
