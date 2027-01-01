import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getNeo4jDriver } from "@/lib/neo4j";

type DatabaseSession = ReturnType<ReturnType<typeof getNeo4jDriver>["session"]>;

type RelationKind = "PARENT_OF" | "MARRIED_TO";
type ParentRelationType = "biological" | "adopted";
type MarriageStatus = "married" | "divorced" | "widowed";

interface CreateMemberPayload {
  id?: string;
  fullName: string;
  alias?: string;
  gender: "M" | "F";
  generation: number;
  birthOrder?: number;
  birthDate?: string;
  deathDate?: string;
  deathDateLunar?: string;
  isAlive?: boolean;
  burialPlace?: string;
  avatarUrl?: string;
  bio?: string;
  relation?: {
    kind: RelationKind;
    targetPersonId: string;
    direction?: "outgoing" | "incoming"; // với PARENT_OF: outgoing = target là con, incoming = target là cha/mẹ
    parentType?: ParentRelationType;
    marriageOrder?: number;
    marriageStatus?: MarriageStatus;
    marriageDate?: string;
  };
}

export async function GET() {
  const database = process.env.NEO4J_DATABASE || "neo4j";
  let session: DatabaseSession | undefined;

  try {
    session = getNeo4jDriver().session({ database });
    const result = await session.executeRead((tx) =>
      tx.run(`
        MATCH (p:Person)
        WITH p
        ORDER BY p.generation, p.birthOrder, p.fullName
        RETURN {
          id: p.id,
          fullName: CASE
            WHEN p.fullName IS NULL OR trim(p.fullName) = "" THEN "Unnamed member"
            ELSE p.fullName
          END,
          alias: p.alias,
          gender: p.gender,
          generation: p.generation,
          birthOrder: p.birthOrder,
          birthDate: p.birthDate,
          deathDate: p.deathDate,
          deathDateLunar: p.deathDateLunar,
          isAlive: p.isAlive,
          avatarUrl: p.avatarUrl,
          bio: p.bio
        } AS person
      `)
    );

    const members = result.records.map((record) => record.get("person"));
    return NextResponse.json({ members });
  } catch (err) {
    console.error("GET /api/family-tree/members error:", err);
    return NextResponse.json({ message: "Lỗi khi tải thành viên từ Neo4j" }, { status: 500 });
  } finally {
    await session?.close();
  }
}

export async function POST(req: NextRequest) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ message: "JSON body không hợp lệ" }, { status: 400 });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ message: "JSON body phải là một object" }, { status: 400 });
  }

  const body = payload as CreateMemberPayload;
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (!fullName || (body.gender !== "M" && body.gender !== "F")) {
    return NextResponse.json(
      { message: "Thiếu hoặc sai fullName / gender (chỉ nhận 'M' hoặc 'F')" },
      { status: 400 }
    );
  }

  if (body.relation !== undefined) {
    const relation = body.relation;
    if (
      !relation ||
      (relation.kind !== "PARENT_OF" && relation.kind !== "MARRIED_TO") ||
      typeof relation.targetPersonId !== "string" ||
      !relation.targetPersonId.trim() ||
      (relation.direction !== undefined &&
        relation.direction !== "incoming" &&
        relation.direction !== "outgoing") ||
      (relation.parentType !== undefined &&
        relation.parentType !== "biological" &&
        relation.parentType !== "adopted") ||
      (relation.marriageStatus !== undefined &&
        relation.marriageStatus !== "married" &&
        relation.marriageStatus !== "divorced" &&
        relation.marriageStatus !== "widowed") ||
      (relation.marriageOrder !== undefined &&
        (!Number.isInteger(relation.marriageOrder) || relation.marriageOrder < 1))
    ) {
      return NextResponse.json({ message: "Thông tin quan hệ không hợp lệ" }, { status: 400 });
    }
  }

  if (!Number.isInteger(body.generation) || body.generation < 1) {
    return NextResponse.json(
      { message: "generation phải là số nguyên >= 1" },
      { status: 400 }
    );
  }

  const personId = typeof body.id === "string" ? body.id.trim() || randomUUID() : randomUUID();
  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const result = await session.executeWrite(async (tx) => {
      // 1. Kiểm tra trùng id trước khi tạo
      const existsRes = await tx.run(
        `MATCH (p:Person {id: $id}) RETURN p.id AS id LIMIT 1`,
        { id: personId }
      );
      if (existsRes.records.length > 0) {
        return { error: { status: 409, message: `Thành viên id '${personId}' đã tồn tại` } };
      }

      // 2. Tạo node Person mới
      const createRes = await tx.run(
        `
        CREATE (p:Person {
          id: $id,
          fullName: $fullName,
          alias: $alias,
          gender: $gender,
          generation: $generation,
          birthOrder: $birthOrder,
          birthDate: $birthDate,
          deathDate: $deathDate,
          deathDateLunar: $deathDateLunar,
          isAlive: $isAlive,
          burialPlace: $burialPlace,
          avatarUrl: $avatarUrl,
          bio: $bio
        })
        RETURN p
        `,
        {
          id: personId,
          fullName,
          alias: body.alias ?? null,
          gender: body.gender,
          generation: body.generation,
          birthOrder: body.birthOrder ?? null,
          birthDate: body.birthDate ?? null,
          deathDate: body.deathDate ?? null,
          deathDateLunar: body.deathDateLunar ?? null,
          isAlive: body.isAlive ?? true,
          burialPlace: body.burialPlace ?? null,
          avatarUrl: body.avatarUrl ?? null,
          bio: body.bio ?? null,
        }
      );

      // 3. Nếu có yêu cầu nối quan hệ, kiểm tra node đích & chống trùng/chu trình
      const rel = body.relation;
      if (!rel) {
        return { personId, relationCreated: null };
      }

      const targetCheck = await tx.run(
        `MATCH (t:Person {id: $targetId}) RETURN t.id AS id LIMIT 1`,
        { targetId: rel.targetPersonId }
      );
      if (targetCheck.records.length === 0) {
        throw new Error(`TARGET_NOT_FOUND:${rel.targetPersonId}`);
      }

      if (rel.kind === "PARENT_OF") {
        const isIncoming = rel.direction === "incoming";
        const parentId = isIncoming ? rel.targetPersonId : personId;
        const childId = isIncoming ? personId : rel.targetPersonId;

        if (parentId === childId) {
          throw new Error("SELF_PARENT_CYCLE");
        }

        // Chống chu trình tổ tiên (nếu child đang là tổ tiên của parent)
        const cycleCheck = await tx.run(
          `
          MATCH (child:Person {id: $childId})-[:PARENT_OF*]->(parent:Person {id: $parentId})
          RETURN 1 AS hasCycle LIMIT 1
          `,
          { parentId, childId }
        );
        if (cycleCheck.records.length > 0) {
          throw new Error("ANCESTOR_CYCLE");
        }

        const relRes = await tx.run(
          `
          MATCH (parent:Person {id: $parentId}), (child:Person {id: $childId})
          MERGE (parent)-[r:PARENT_OF]->(child)
          ON CREATE SET r.type = $parentType
          RETURN elementId(r) AS edgeId, type(r) AS kind, r.type AS parentType
          `,
          {
            parentId,
            childId,
            parentType: rel.parentType ?? "biological",
          }
        );

        return {
          personId,
          relationCreated: relRes.records[0]?.toObject() ?? null,
        };
      }

      if (rel.kind === "MARRIED_TO") {
        // Kiểm tra đã có quan hệ hôn nhân giữa 2 người (theo cả 2 chiều) chưa
        const dupMarriage = await tx.run(
          `
          MATCH (a:Person {id: $aId})-[r:MARRIED_TO]-(b:Person {id: $bId})
          RETURN elementId(r) AS edgeId LIMIT 1
          `,
          { aId: personId, bId: rel.targetPersonId }
        );
        if (dupMarriage.records.length > 0) {
          throw new Error("DUPLICATE_MARRIAGE");
        }

        const relRes = await tx.run(
          `
          MATCH (a:Person {id: $aId}), (b:Person {id: $bId})
          CREATE (a)-[r:MARRIED_TO {
            order: $order,
            status: $status,
            marriageDate: $marriageDate
          }]->(b)
          RETURN elementId(r) AS edgeId, type(r) AS kind, r.order AS order, r.status AS status
          `,
          {
            aId: personId,
            bId: rel.targetPersonId,
            order: rel.marriageOrder ?? 1,
            status: rel.marriageStatus ?? "married",
            marriageDate: rel.marriageDate ?? null,
          }
        );

        return {
          personId,
          relationCreated: relRes.records[0]?.toObject() ?? null,
        };
      }

      throw new Error("INVALID_RELATION_KIND");
    });

    if ("error" in result && result.error) {
      return NextResponse.json({ message: result.error.message }, { status: result.error.status });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.startsWith("TARGET_NOT_FOUND:")) {
      return NextResponse.json({ message: "Không tìm thấy người liên kết đích" }, { status: 404 });
    }
    if (msg === "SELF_PARENT_CYCLE" || msg === "ANCESTOR_CYCLE") {
      return NextResponse.json({ message: "Quan hệ cha-con tạo chu trình không hợp lệ" }, { status: 400 });
    }
    if (msg === "DUPLICATE_MARRIAGE") {
      return NextResponse.json({ message: "Hai người đã có quan hệ hôn nhân" }, { status: 409 });
    }
    if (msg === "INVALID_RELATION_KIND") {
      return NextResponse.json({ message: "Loại quan hệ không hỗ trợ" }, { status: 400 });
    }

    console.error("POST /api/family-tree/members error:", err);
    return NextResponse.json({ message: "Lỗi khi thêm thành viên vào Neo4j" }, { status: 500 });
  } finally {
    await session.close();
  }
}