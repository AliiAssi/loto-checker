# Loto Checker (فحص اللوتو)

Take a photo of a Lebanese Loto ticket and find out if it won.

The app reads the numbers from the photo, compares them with the draw results and shows the result in plain Arabic: which numbers matched, the prize, and the Zeed result. If the draw hasn't happened yet, the ticket is saved and the Android app sends a notification once the result is out.

It was built for people who find small print and complicated apps hard to use, so the text is large, the buttons are big and each screen asks for one thing.

[![Deploy](https://github.com/AliiAssi/loto-checker/actions/workflows/deploy.yml/badge.svg)](https://github.com/AliiAssi/loto-checker/actions/workflows/deploy.yml)

**Website:** https://loto-checker.ticket-checker-backend.workers.dev

![Loto Checker home page: take a photo of a ticket or choose one](docs/images/home.jpg)

## What's in the repo

| Folder | What it is | Built with |
|---|---|---|
| `backend` | API, ticket reading, draw results, notifications | Cloudflare Workers, Hono, D1 |
| `web` | Website and admin dashboard | React, Vite |
| `mobile` | Android app | React Native, Expo |
| `predictor` | Daily number suggestion, sent after each new draw | Python, NumPy |

The game rules live only in the backend. The website and the app display what it returns.

## How it works

1. Two vision models read the photo separately. If they disagree, a third one decides. Anything still unclear is shown to the user to confirm.
2. Draw results come from two independent websites. A result counts as confirmed only when both agree.
3. The app never says "you didn't win" on an unconfirmed result, and it always reminds people to check at a sales point before throwing a ticket away.

## Number suggestions

No numbers are more likely to win than others, and the `predictor` code checks this against past draws. So the daily suggestion doesn't claim better odds. It picks a ticket that few other people are likely to play, which means a win would be shared with fewer people. A GitHub Actions job reads the new results each morning and sends the suggestion to the app.

## Running it locally

You need Node 22 and, for the app, Android Studio.

```bash
npm install
cp backend/.dev.vars.example backend/.dev.vars   # then fill in the keys
cp web/.env.example web/.env.local

cd backend && npx wrangler d1 migrations apply DB --local && cd ..

npm run dev:api     # http://localhost:8787
npm run dev:web     # http://localhost:5173
```

For the Android app, with an emulator running:

```bash
cp mobile/.env.example mobile/.env.local
npm run android -w mobile
```

The Android build also needs `mobile/google-services.json` from the Firebase console.

Run the tests and type checks with:

```bash
npm run check
```

## Deployment

Pushing to `main` runs the checks, then deploys the API, the website and the app, in that order. The app gets an over-the-air update when possible and a new build when its native code has changed. Other branches and pull requests only run the checks.

## Note

This is an independent project. It isn't affiliated with La Libanaise des Jeux, and the official result is always the one given at a Loto sales point.
