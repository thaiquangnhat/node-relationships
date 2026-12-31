import { NextRequest, NextResponse } from "next/server";
import { getNeo4jDriver } from "@/lib/neo4j";

const ALLOWED_TYPES = new Set(["PARENT_OF", "MARRIED_TO"]);

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ relationshipId: string }> }
) {
  const { relationshipId } = await context.params;
  const relId = decodeURIComponent(relationshipId).trim();

  if (!relId) {
    return NextResponse.json(
      { message: "Thiếu relationshipId" },
      { status: 400 }
    );
  }

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const result = await session.executeWrite(async (tx) => {
      // Kiểm tra quan hệ tồn tại và thuộc đúng nhóm quan hệ gia phả trước khi xóa
      const checkRes = await tx.run(
        `
        MATCH (a:Person)-[r]->(b:Person)
        WHERE elementId(r) = $relId
        RETURN
          elementId(r) AS id,
          type(r) AS type,
          a.id AS sourceId,
          a.fullName AS sourceName,
          b.id AS targetId,
          b.fullName AS targetName
        LIMIT 1
        `,
        { relId }
      );

      if (checkRes.records.length === 0) {
        return { status: 404 as const, body: { message: "Không tìm thấy quan hệ" } };
      }

      const row = checkRes.records[0];
      const relType = String(row.get("type"));

      if (!ALLOWED_TYPES.has(relType)) {
        return {
          status: 400 as const,
          body: { message: `Không hỗ trợ xóa quan hệ loại '${relType}' qua endpoint này` },
        };
      }

      await tx.run(
        `
        MATCH ()-[r]->()
        WHERE elementId(r) = $relId
        DELETE r
        `,
        { relId }
      );

      return {
        status: 200 as const,
        body: {
          deletedRelationshipId: relId,
          type: relType,
          source: { id: row.get("sourceId"), name: row.get("sourceName") },
          target: { id: row.get("targetId"), name: row.get("targetName") },
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error("DELETE /api/family-tree/relationships/[relationshipId] error:", err);
    return NextResponse.json(
      { message: "Lỗi khi xóa quan hệ trong Neo4j" },
      { status: 500 }
    );
  } finally {
    await session.close();
  }
}