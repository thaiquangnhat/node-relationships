// src/lib/neo4j.ts
import neo4j, { type Driver } from "neo4j-driver";

declare global {
  // eslint-disable-next-line no-var
  var __neo4jDriver: Driver | undefined;
}

export function getNeo4jDriver(): Driver {
  if (!globalThis.__neo4jDriver) {
    const uri = process.env.NEO4J_URI;
    const user = process.env.NEO4J_USER;
    const password = process.env.NEO4J_PASSWORD;
    
    if (!uri || !user || !password) {
      throw new Error("Thiếu cấu hình NEO4J_URI, NEO4J_USER hoặc NEO4J_PASSWORD");
    }

    globalThis.__neo4jDriver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  }

  return globalThis.__neo4jDriver;
}