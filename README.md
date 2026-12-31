# node-relationships

Kinship is a Next.js family-relationship viewer backed by Neo4j and ready to
deploy on Vercel.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set your Neo4j connection details.
3. Start the app with `npm run dev`.

The home page lists your `Person` nodes and visualizes descendant and marriage
relationships from the selected person. The relationship API supports a
generation depth between 2 and 8.

## Deploying to Vercel

Import the repository into Vercel and add `NEO4J_URI`, `NEO4J_USER`, and
`NEO4J_PASSWORD` as environment variables. `NEO4J_DATABASE` is optional and
defaults to `neo4j`. Keep credentials in Vercel environment settings; do not
commit them to the repository.
