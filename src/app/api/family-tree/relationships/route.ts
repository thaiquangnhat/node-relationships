import { NextRequest, NextResponse } from "next/server";
import { getNeo4jDriver } from "@/lib/neo4j";

type RelationKind = "PARENT_OF" | "MARRIED_TO";
type ParentRelationType = "biological" | "adopted";
type MarriageStatus = "married" | "divorced" | "widowed";

interface CreateRelationshipPayload {
  kind: RelationKind;
  sourceId: string;
  targetId: string;
  parentType?: ParentRelationType; // dùng cho PARENT_OF
  order?: number; // dùng cho MARRIED_TO
  status?: MarriageStatus; // dùng cho MARRIED_TO
  marriageDate?: string | null; // dùng cho MARRIED_TO
}

interface PatchRelationshipPayload {
  relationshipId: string;
  parentType?: ParentRelationType; // dùng cho PARENT_OF
  order?: number; // dùng cho MARRIED_TO
  status?: MarriageStatus; // dùng cho MARRIED_TO
  marriageDate?: string | null; // dùng cho MARRIED_TO
}

export async function GET(req: NextRequest) {
  const memberId = req.nextUrl.searchParams.get("memberId")?.trim();
  if (!memberId) {
    return NextResponse.json({ message: "Thiếu memberId" }, { status: 400 });
  }

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const result = await session.executeRead(async (tx) => {
      const memberResult = await tx.run(
        `MATCH (p:Person {id: $memberId}) RETURN p.id AS id LIMIT 1`,
        { memberId }
      );
      if (memberResult.records.length === 0) return null;

      const relationshipResult = await tx.run(
        `
        MATCH (member:Person {id: $memberId})-[r:PARENT_OF|MARRIED_TO]-(other:Person)
        RETURN
          elementId(r) AS id,
          type(r) AS type,
          startNode(r).id AS sourceId,
          endNode(r).id AS targetId,
          r.type AS parentType,
          r.status AS marriageStatus,
          r.order AS marriageOrder,
          other.id AS otherId,
          CASE
            WHEN other.fullName IS NULL OR trim(other.fullName) = "" THEN "Unnamed member"
            ELSE other.fullName
          END AS otherName
        ORDER BY other.fullName
        `,
        { memberId }
      );

      return relationshipResult.records.map((record) => {
        const marriageOrder = record.get("marriageOrder");
        const normalizedOrder =
          marriageOrder &&
          typeof marriageOrder === "object" &&
          "toNumber" in marriageOrder &&
          typeof marriageOrder.toNumber === "function"
            ? marriageOrder.toNumber()
            : marriageOrder;
        return {
          id: record.get("id"),
          type: record.get("type"),
          sourceId: record.get("sourceId"),
          targetId: record.get("targetId"),
          parentType: record.get("parentType"),
          marriageStatus: record.get("marriageStatus"),
          marriageOrder: normalizedOrder,
          otherId: record.get("otherId"),
          otherName: record.get("otherName"),
        };
      });
    });

    if (!result) {
      return NextResponse.json({ message: "Không tìm thấy thành viên" }, { status: 404 });
    }
    return NextResponse.json({ relationships: result });
  } catch (err) {
    console.error("GET /api/family-tree/relationships error:", err);
    return NextResponse.json({ message: "Lỗi khi tải quan hệ trong Neo4j" }, { status: 500 });
  } finally {
    await session.close();
  }
}

export async function POST(req: NextRequest) {
  let body: CreateRelationshipPayload;
  try {
    body = (await req.json()) as CreateRelationshipPayload;
  } catch {
    return NextResponse.json({ message: "JSON body không hợp lệ" }, { status: 400 });
  }

  const sourceId = body.sourceId?.trim();
  const targetId = body.targetId?.trim();

  if (!sourceId || !targetId || sourceId === targetId) {
    return NextResponse.json(
      { message: "sourceId và targetId phải hợp lệ và khác nhau" },
      { status: 400 }
    );
  }

  if (body.kind !== "PARENT_OF" && body.kind !== "MARRIED_TO") {
    return NextResponse.json(
      { message: "kind chỉ nhận 'PARENT_OF' hoặc 'MARRIED_TO'" },
      { status: 400 }
    );
  }

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const outcome = await session.executeWrite(async (tx) => {
      // 1. Kiểm tra cả 2 thành viên đều tồn tại
      const peopleRes = await tx.run(
        `
        MATCH (a:Person {id: $sourceId}), (b:Person {id: $targetId})
        RETURN a.id AS sourceId, b.id AS targetId
        `,
        { sourceId, targetId }
      );
      if (peopleRes.records.length === 0) {
        return {
          status: 404 as const,
          body: { message: "Không tìm thấy sourceId hoặc targetId" },
        };
      }

      if (body.kind === "PARENT_OF") {
        // 2. Chống chu trình: nếu target đang là tổ tiên của source thì không cho nối source -> target
        const cycleRes = await tx.run(
          `
          MATCH (target:Person {id: $targetId})-[:PARENT_OF*]->(source:Person {id: $sourceId})
          RETURN 1 AS hasCycle LIMIT 1
          `,
          { sourceId, targetId }
        );
        if (cycleRes.records.length > 0) {
          return {
            status: 400 as const,
            body: { message: "Quan hệ PARENT_OF tạo chu trình không hợp lệ" },
          };
        }

        // 3. Kiểm tra trùng cạnh PARENT_OF
        const dupRes = await tx.run(
          `
          MATCH (a:Person {id: $sourceId})-[r:PARENT_OF]->(b:Person {id: $targetId})
          RETURN elementId(r) AS id LIMIT 1
          `,
          { sourceId, targetId }
        );
        if (dupRes.records.length > 0) {
          return {
            status: 409 as const,
            body: { message: "Quan hệ PARENT_OF giữa hai người đã tồn tại" },
          };
        }

        const createRes = await tx.run(
          `
          MATCH (a:Person {id: $sourceId}), (b:Person {id: $targetId})
          CREATE (a)-[r:PARENT_OF {type: $parentType}]->(b)
          RETURN elementId(r) AS id, type(r) AS kind, r.type AS parentType
          `,
          {
            sourceId,
            targetId,
            parentType: body.parentType ?? "biological",
          }
        );

        return {
          status: 201 as const,
          body: {
            relationship: {
              ...createRes.records[0].toObject(),
              sourceId,
              targetId,
            },
          },
        };
      }

      // MARRIED_TO: kiểm tra trùng theo cả 2 chiều
      const dupMarriageRes = await tx.run(
        `
        MATCH (a:Person {id: $sourceId})-[r:MARRIED_TO]-(b:Person {id: $targetId})
        RETURN elementId(r) AS id LIMIT 1
        `,
        { sourceId, targetId }
      );
      if (dupMarriageRes.records.length > 0) {
        return {
          status: 409 as const,
          body: { message: "Quan hệ MARRIED_TO giữa hai người đã tồn tại" },
        };
      }

      const createMarriageRes = await tx.run(
        `
        MATCH (a:Person {id: $sourceId}), (b:Person {id: $targetId})
        CREATE (a)-[r:MARRIED_TO {
          order: $order,
          status: $status,
          marriageDate: $marriageDate
        }]->(b)
        RETURN
          elementId(r) AS id,
          type(r) AS kind,
          r.order AS order,
          r.status AS status,
          r.marriageDate AS marriageDate
        `,
        {
          sourceId,
          targetId,
          order: body.order ?? 1,
          status: body.status ?? "married",
          marriageDate: body.marriageDate ?? null,
        }
      );

      return {
        status: 201 as const,
        body: {
          relationship: {
            ...createMarriageRes.records[0].toObject(),
            sourceId,
            targetId,
          },
        },
      };
    });

    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    console.error("POST /api/family-tree/relationships error:", err);
    return NextResponse.json({ message: "Lỗi khi tạo quan hệ trong Neo4j" }, { status: 500 });
  } finally {
    await session.close();
  }
}

export async function PATCH(req: NextRequest) {
  let body: PatchRelationshipPayload;
  try {
    body = (await req.json()) as PatchRelationshipPayload;
  } catch {
    return NextResponse.json({ message: "JSON body không hợp lệ" }, { status: 400 });
  }

  const relId = body.relationshipId?.trim();
  if (!relId) {
    return NextResponse.json({ message: "Thiếu relationshipId" }, { status: 400 });
  }

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const outcome = await session.executeWrite(async (tx) => {
      const checkRes = await tx.run(
        `
        MATCH (a:Person)-[r]->(b:Person)
        WHERE elementId(r) = $relId
        RETURN elementId(r) AS id, type(r) AS kind, a.id AS sourceId, b.id AS targetId
        LIMIT 1
        `,
        { relId }
      );

      if (checkRes.records.length === 0) {
        return { status: 404 as const, body: { message: "Không tìm thấy quan hệ" } };
      }

      const kind = String(checkRes.records[0].get("kind"));

      if (kind === "PARENT_OF") {
        if (body.parentType !== "biological" && body.parentType !== "adopted") {
          return {
            status: 400 as const,
            body: { message: "PARENT_OF chỉ cho phép cập nhật parentType ('biological' | 'adopted')" },
          };
        }

        const updatedRes = await tx.run(
          `
          MATCH (a:Person)-[r:PARENT_OF]->(b:Person)
          WHERE elementId(r) = $relId
          SET r.type = $parentType
          RETURN elementId(r) AS id, type(r) AS kind, r.type AS parentType, a.id AS sourceId, b.id AS targetId
          `,
          { relId, parentType: body.parentType }
        );

        return {
          status: 200 as const,
          body: { relationship: updatedRes.records[0].toObject() },
        };
      }

      if (kind === "MARRIED_TO") {
        const props: Record<string, unknown> = {};
        if (body.order !== undefined) props.order = body.order;
        if (body.status !== undefined) props.status = body.status;
        if (body.marriageDate !== undefined) props.marriageDate = body.marriageDate;

        if (Object.keys(props).length === 0) {
          return {
            status: 400 as const,
            body: { message: "Không có thuộc tính hợp lệ để cập nhật cho MARRIED_TO" },
          };
        }

        const updatedRes = await tx.run(
          `
          MATCH (a:Person)-[r:MARRIED_TO]->(b:Person)
          WHERE elementId(r) = $relId
          SET r += $props
          RETURN
            elementId(r) AS id,
            type(r) AS kind,
            r.order AS order,
            r.status AS status,
            r.marriageDate AS marriageDate,
            a.id AS sourceId,
            b.id AS targetId
          `,
          { relId, props }
        );

        return {
          status: 200 as const,
          body: { relationship: updatedRes.records[0].toObject() },
        };
      }

      return {
        status: 400 as const,
        body: { message: `Không hỗ trợ cập nhật quan hệ loại '${kind}'` },
      };
    });

    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    console.error("PATCH /api/family-tree/relationships error:", err);
    return NextResponse.json({ message: "Lỗi khi cập nhật quan hệ trong Neo4j" }, { status: 500 });
  } finally {
    await session.close();
  }
}