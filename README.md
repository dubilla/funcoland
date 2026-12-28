# Funcoland

A modern web application built with Next.js for tracking and managing video game collections and playtimes. The application integrates with the HowLongToBeat API to provide accurate game completion estimates.

## 🚀 Features

- User authentication and authorization with NextAuth
- Game collection management
- Integration with HowLongToBeat for game completion times
- Modern, responsive UI built with Tailwind CSS
- Type-safe development with TypeScript
- Database management with Prisma

## 🛠️ Tech Stack

- **Framework**: Next.js 14 (React 18)
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **Database ORM**: Prisma
- **Authentication**: NextAuth.js
- **External API**: HowLongToBeat
- **Security**: bcrypt for password hashing

## 📦 Prerequisites

- Node.js (v18 or higher)
- npm or yarn
- PostgreSQL database

## 🚀 Getting Started

1. Clone the repository:
   ```bash
   git clone https://github.com/yourusername/funcoland.git
   cd funcoland
   ```

2. Install dependencies:
   ```bash
   npm install
   # or
   yarn install
   ```

3. Set up environment variables:
   Create a `.env.local` file with the following variables:
   ```
   DATABASE_URL="your-database-url"
   NEXTAUTH_SECRET="your-nextauth-secret"
   NEXTAUTH_URL="http://localhost:3000"
   ```

4. Initialize the database:
   ```bash
   npx prisma generate
   npx prisma db push
   ```

5. Run the development server:
   ```bash
   npm run dev
   # or
   yarn dev
   ```

6. Open [http://localhost:3000](http://localhost:3000) in your browser.

## 🔧 Scripts

- `npm run dev` - Start development server
- `npm run build` - Build production application
- `npm run start` - Start production server
- `npm run lint` - Run ESLint

## Backlog order deployment

Regenerate the Prisma client before running the app. Queues are no longer used;
their tables and columns remain in the database for rollback compatibility. This
change requires no migration. `/queues` and its old child URLs redirect to `/backlog`.

`/backlog` shows all planned games in a single order, including wishlist games.
Rows without a backlog position appear after positioned games by creation date,
with ID as a stable tie-breaker. A user's first reorder saves that displayed order.
Starting, finishing, or abandoning removes a game from Up Next; returning a game
puts it at the top. New games join the end. The dashboard shows the first six Up Next games.

The position backfill can run after deployment, including while older app instances
still write unpositioned rows. Run it again after those instances stop to pick up
remaining rows. It preserves existing positions and tags.

To run it on production, see [Backfills](#backfills). To run it locally:

```bash
# Preview counts per user without writing
node prisma/backfills/backlog-position.js

# Fill missing positions
node prisma/backfills/backlog-position.js --write
```

Both modes use a transaction per user. Repeated runs preserve existing positions
and tags. These commands use `DATABASE_URL`
from the process environment. Order mutations go through `writeBacklog` in
`src/lib/services/backlogService.js`, with ownership checks and serializable
transaction retries. Reorders specify a game, an anchor game, and `before` or
`after` so future filters can operate on the same global order.

## Backfills

One-off data changes live in `prisma/backfills`, separate from the schema history in
`prisma/migrations`. To run one on production:

1. In Neon, take a snapshot of the production branch, or create a backup branch from it.
   Make sure it doesn't expire.
2. Start the workflow from GitHub:

   ```bash
   gh workflow run backfill.yml -f backfill=backlog-position
   ```

The workflow refuses to start unless the latest `main` commit is live in production and
every schema migration is applied. It then runs the script and checks nothing is left to
do. The run summary shows the counts, and a notice on the run makes them readable through
the GitHub API.

Restoring from the backup loses anything written since, so only do that if data is wrong.
Delete the backup once the old data is no longer needed.

The workflow's only access is `PRODUCTION_DATABASE_URL`, a secret in the GitHub environment
`production-database`, which only runs from `main` can use. Copy its value from the
production `DATABASE_URL` in Vercel, never from a Neon branch: a backup branch passes every
check, but production stays unchanged.

A backfill script must:

- preview by default and write only with `--write`
- be safe to run repeatedly
- print one `user=<id> name=<count>` line per user, with counts of 0 once done
- keep user data out of its output, because the workflow logs are public

Delete a script once it has run and nothing uses it.
