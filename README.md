# node-relationships

Thaiship is a Next.js family-relationship viewer backed by Neo4j and ready to
deploy on Vercel.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set your Neo4j connection details.
3. Start the app with `npm run dev`.

## End-to-end tests

Install the Playwright browser once with `npx playwright install chromium`, then
run `npm run test:e2e`. Tests start the app automatically and mock the family
API, so they do not require Neo4j credentials. GitHub Actions installs Chromium
and runs these tests in the CI workflow.

The home page lists your `Person` nodes and visualizes descendant and marriage
relationships from the selected person. The relationship API supports a
generation depth between 2 and 8.

## Deploying to Vercel

1. Create a Vercel project for this repository.
2. Link the project locally with `npx vercel link`. Read `orgId` and
   `projectId` from the generated `.vercel/project.json` file.
3. In GitHub, open **Settings → Secrets and variables → Actions** and add these
   repository secrets:
   - `VERCEL_TOKEN`: a token created in Vercel account settings.
   - `VERCEL_ORG_ID`: the `orgId` from `.vercel/project.json`.
   - `VERCEL_PROJECT_ID`: the `projectId` from `.vercel/project.json`.
4. In Vercel project settings, add `NEO4J_URI`, `NEO4J_USER`, and
   `NEO4J_PASSWORD` for Production and Preview. `NEO4J_DATABASE` is optional
   and defaults to `neo4j`. Keep credentials in Vercel environment settings;
   never add them to GitHub Actions or commit them to the repository.

The workflow in `.github/workflows/ci-cd.yml` runs type-checking and a production
build for pull requests and pushes to `main`. It always pulls Vercel's
Production project settings; after checks pass, pushes to `main` deploy to
Production and same-repository pull requests deploy a Preview.
Pull requests from forks still run CI but are not deployed because GitHub does
not expose repository secrets to fork workflows. You can also start a production
deployment manually with **Actions → CI and Vercel deployment → Run workflow**.
