// src/app/api/family-tree/[rootId]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getNeo4jDriver } from "@/lib/neo4j";

const ALLOWED_DEPTHS = new Set([1, 2, 3, 4, 5, 6, 7, 8]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ routeId: string }> }
) {
  const { routeId: rootId } = await context.params;
  const rawDepth = Number(req.nextUrl.searchParams.get("maxDepth") ?? "5");
  const maxDepth = ALLOWED_DEPTHS.has(rawDepth) ? rawDepth : 5;

  const cypher = `
    MATCH (root:Person {id: $rootId})-[:PARENT_OF*0..${maxDepth}]->(p:Person)
    WITH collect(DISTINCT p) AS descendants
    UNWIND descendants AS descendant
    OPTIONAL MATCH (descendant)-[:MARRIED_TO]-(spouse:Person)
    WITH descendants, collect(DISTINCT spouse) AS spouses
    WITH
      descendants,
      [spouse IN spouses WHERE NOT (spouse IN descendants)] AS relatedMembers,
      descendants + spouses AS people
    UNWIND people AS n
    OPTIONAL MATCH (n)-[r:PARENT_OF|MARRIED_TO]-(m:Person)
    WHERE m IN people
    RETURN
      [person IN descendants | {
        id: person.id,
        fullName: CASE
          WHEN person.fullName IS NULL OR trim(person.fullName) = "" THEN "Unnamed member"
          ELSE person.fullName
        END,
        alias: person.alias,
        gender: person.gender,
        generation: person.generation,
        birthOrder: person.birthOrder,
        birthDate: person.birthDate,
        deathDate: person.deathDate,
        deathDateLunar: person.deathDateLunar,
        isAlive: person.isAlive,
        avatarUrl: person.avatarUrl,
        bio: person.bio
      }] AS nodes,
      [person IN relatedMembers | {
        id: person.id,
        fullName: CASE
          WHEN person.fullName IS NULL OR trim(person.fullName) = "" THEN "Unnamed member"
          ELSE person.fullName
        END,
        alias: person.alias,
        gender: person.gender,
        generation: person.generation,
        birthOrder: person.birthOrder,
        birthDate: person.birthDate,
        deathDate: person.deathDate,
        deathDateLunar: person.deathDateLunar,
        isAlive: person.isAlive,
        avatarUrl: person.avatarUrl,
        bio: person.bio
      }] AS relatedMembers,
      collect(DISTINCT CASE WHEN r IS NOT NULL THEN {
        id: elementId(r),
        source: startNode(r).id,
        target: endNode(r).id,
        type: type(r),
        order: r.order,
        relationType: r.type,
        marriageStatus: r.status
      } END) AS edges
  `;

  const database = process.env.NEO4J_DATABASE || "neo4j";
  let session;
  try {
    session = getNeo4jDriver().session({ database });
    const result = await session.executeRead((tx) => tx.run(cypher, { rootId }));
    const record = result.records[0];

    if (!record) {
      return NextResponse.json({ message: "Không tìm thấy gốc gia phả" }, { status: 404 });
    }

    const toNumber = (value: unknown) => {
      if (typeof value === "number") return value;
      if (value && typeof value === "object" && "toNumber" in value && typeof value.toNumber === "function") {
        return value.toNumber();
      }
      return value;
    };
    const nodes = (record.get("nodes") as Array<Record<string, unknown>>).map((node) => ({
      ...node,
      generation: toNumber(node.generation),
      birthOrder: toNumber(node.birthOrder),
    }));
    const relatedMembers = (
      record.get("relatedMembers") as Array<Record<string, unknown>>
    ).map((member) => ({
      ...member,
      generation: toNumber(member.generation),
      birthOrder: toNumber(member.birthOrder),
    }));
    const edges = (record.get("edges") as Array<Record<string, unknown> | null>).filter(
      (e): e is Record<string, unknown> => Boolean(e && e.source && e.target)
    ).map((edge) => ({ ...edge, order: toNumber(edge.order) }));

    return NextResponse.json({ nodes, relatedMembers, edges });
  } catch (error) {
    console.error("Neo4j query error:", error);
    return NextResponse.json({ message: "Lỗi truy vấn dữ liệu gia phả" }, { status: 500 });
  } finally {
    await session?.close();
  }
}