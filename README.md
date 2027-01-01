# Nido: ETF portfolio tracker

Tracks what my ETFs are really worth, and whether picking them beat simply buying the S&P 500.

**[Open the live demo](https://nido-portfolio-demo.vercel.app)** (invented transactions, real market prices, nothing is saved)

![Dashboard with portfolio value against money invested](docs/images/dashboard.png)

## What it does

- **Live value and daily change,** with the chart rebuilt from every past transaction.
- **First-in, first-out gains.** Selling uses up the oldest shares first, so realized and unrealized gains stay separate.
- **Compared with SPY.** It replays the same deposits into an S&P 500 fund and shows the difference.
- **Safe to edit.** Deleted transactions go to a recycle bin, and imports are checked before anything is saved.
- **Opens offline** with the last known figures.

<p>
  <img src="docs/images/analytics.png" alt="Analytics: annual return, comparison with SPY and performance by ticker" width="68%">
  <img src="docs/images/phone.png" alt="Dashboard on a phone" width="24%">
</p>

## How it's built

```
React + Vite ──► Supabase (Postgres, row-level security)
             └─► two small functions ──► Yahoo Finance prices and history
```

Choices worth a look:

- **An outage never looks like a loss.** If a price is missing, the app says so instead of showing a wrong total. See [`src/lib/fifo.js`](src/lib/fifo.js).
- **Security lives in the database.** [Migration 004](supabase/migrations/004_auth_rls.sql) records a real mistake: the first deployed version had no access rules. It explains the hole and closes it.
- **The demo runs the real app.** [`src/demo`](src/demo) stands in for Supabase inside your browser, and the same code powers the tests.

## Run it

```
npm install
npm run demo    # sample data, no account needed
npm test
```

<details>
<summary>Use it with your own data</summary>

1. Create a Supabase project and run the files in `supabase/migrations/` in number order. `004` needs your account to exist first; its header explains.
2. Copy `.env.example` to `.env` and fill in the project URL and public key.
3. `npm run dev`. To deploy, `netlify.toml` is ready once you replace `YOUR-PROJECT`.

</details>

This is a clean copy of the private app I use, without my transactions or its earlier history. It is not financial advice.

---

Designed and directed by [Nadim Abdul Malak](https://github.com/nadim-abdulmalak), built with Claude Code. [MIT licence](LICENSE).
