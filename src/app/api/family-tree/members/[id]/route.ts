import { NextRequest, NextResponse } from "next/server";
import { getNeo4jDriver } from "@/lib/neo4j";

interface PatchMemberPayload {
  fullName?: string;
  alias?: string | null;
  gender?: "M" | "F";
  generation?: number;
  birthOrder?: number | null;
  birthDate?: string | null;
  deathDate?: string | null;
  deathDateLunar?: string | null;
  isAlive?: boolean;
  burialPlace?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  let body: PatchMemberPayload;
  try {
    body = (await req.json()) as PatchMemberPayload;
  } catch {
    return NextResponse.json({ message: "JSON body không hợp lệ" }, { status: 400 });
  }

  if (body.gender !== undefined && body.gender !== "M" && body.gender !== "F") {
    return NextResponse.json({ message: "gender chỉ nhận 'M' hoặc 'F'" }, { status: 400 });
  }

  if (
    body.generation !== undefined &&
    (!Number.isInteger(body.generation) || body.generation < 1)
  ) {
    return NextResponse.json(
      { message: "generation phải là số nguyên >= 1" },
      { status: 400 }
    );
  }

  // Whitelist trường cho phép cập nhật để tránh ghi đè id hoặc label tùy tiện
  const updates: Record<string, unknown> = {};
  const allowedKeys: (keyof PatchMemberPayload)[] = [
    "fullName",
    "alias",
    "gender",
    "generation",
    "birthOrder",
    "birthDate",
    "deathDate",
    "deathDateLunar",
    "isAlive",
    "burialPlace",
    "avatarUrl",
    "bio",
  ];

  for (const key of allowedKeys) {
    if (body[key] !== undefined) {
      updates[key] = key === "fullName" && typeof body[key] === "string"
        ? body[key].trim()
        : body[key];
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ message: "Không có trường hợp lệ để cập nhật" }, { status: 400 });
  }

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const updated = await session.executeWrite(async (tx) => {
      const res = await tx.run(
        `
        MATCH (p:Person {id: $id})
        SET p += $updates
        RETURN p {
          .id,
          .fullName,
          .alias,
          .gender,
          .generation,
          .birthOrder,
          .birthDate,
          .deathDate,
          .deathDateLunar,
          .isAlive,
          .burialPlace,
          .avatarUrl,
          .bio
        } AS person
        `,
        { id, updates }
      );
      return res.records[0]?.get("person") ?? null;
    });

    if (!updated) {
      return NextResponse.json({ message: "Không tìm thấy thành viên" }, { status: 404 });
    }

    return NextResponse.json({ person: updated });
  } catch (err) {
    console.error("PATCH /api/family-tree/members/[id] error:", err);
    return NextResponse.json({ message: "Lỗi khi cập nhật thành viên" }, { status: 500 });
  } finally {
    await session.close();
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const mode = req.nextUrl.searchParams.get("mode"); // "strict" (mặc định) | "detach"

  const database = process.env.NEO4J_DATABASE || "neo4j";
  const session = getNeo4jDriver().session({ database });

  try {
    const outcome = await session.executeWrite(async (tx) => {
      const checkRes = await tx.run(
        `
        MATCH (p:Person {id: $id})
        OPTIONAL MATCH (p)-[:PARENT_OF]->(child:Person)
        OPTIONAL MATCH (parent:Person)-[:PARENT_OF]->(p)
        OPTIONAL MATCH (p)-[m:MARRIED_TO]-(spouse:Person)
        RETURN
          p.id AS id,
          count(DISTINCT child) AS childCount,
          count(DISTINCT parent) AS parentCount,
          count(DISTINCT spouse) AS spouseCount
        `,
        { id }
      );

      if (checkRes.records.length === 0) {
        return { status: 404 as const, body: { message: "Không tìm thấy thành viên" } };
      }

      const row = checkRes.records[0];
      const childCount = Number(row.get("childCount"));
      const parentCount = Number(row.get("parentCount"));
      const spouseCount = Number(row.get("spouseCount"));

      // Chế độ mặc định: chặn xóa nếu còn con ruột/con nuôi để tránh mồ côi nhánh dưới
      if (mode !== "detach" && childCount > 0) {
        return {
          status: 409 as const,
          body: {
            message: "Không thể xóa vì thành viên vẫn còn nhánh con. Hãy chuyển/xóa con trước hoặc dùng ?mode=detach.",
            childCount,
            parentCount,
            spouseCount,
          },
        };
      }

      // Chế độ detach: nếu có cả cha/mẹ và con, nối tạm cha/mẹ -> con trước khi xóa node
      if (mode === "detach" && parentCount > 0 && childCount > 0) {
        await tx.run(
          `
          MATCH (parent:Person)-[:PARENT_OF]->(p:Person {id: $id})-[r:PARENT_OF]->(child:Person)
          MERGE (parent)-[newRel:PARENT_OF]->(child)
          ON CREATE SET newRel.type = coalesce(r.type, "biological")
          `,
          { id }
        );
      }

      await tx.run(
        `
        MATCH (p:Person {id: $id})
        DETACH DELETE p
        `,
        { id }
      );

      return {
        status: 200 as const,
        body: {
          deletedId: id,
          mode: mode === "detach" ? "detach" : "strict",
          relinkedParentsToChildren: mode === "detach" && parentCount > 0 && childCount > 0,
        },
      };
    });

    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    console.error("DELETE /api/family-tree/members/[id] error:", err);
    return NextResponse.json({ message: "Lỗi khi xóa thành viên" }, { status: 500 });
  } finally {
    await session.close();
  }
}