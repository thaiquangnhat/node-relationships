import { expect, test, type Page } from "@playwright/test";

const members = [
  {
    id: "mai",
    fullName: "Mai Nguyen",
    gender: "F",
    generation: 1,
    birthOrder: 1,
    isAlive: true,
  },
  {
    id: "an",
    fullName: "An Nguyen",
    gender: "M",
    generation: 2,
    birthOrder: 1,
    isAlive: true,
  },
];

const graph = {
  nodes: members,
  edges: [
    {
      id: "mai-an",
      source: "mai",
      target: "an",
      type: "PARENT_OF",
      relationType: "biological",
    },
  ],
};

async function mockFamilyApi(
  page: Page,
  fixture: {
    members: unknown[];
    graph?: unknown;
    membersError?: string;
    relationships?: unknown[];
    onCreate?: (payload: unknown) => void;
    onUpdate?: (id: string, payload: unknown) => void;
    onDelete?: (id: string) => void;
    onRelationshipCreate?: (payload: unknown) => void;
    onRelationshipUpdate?: (payload: unknown) => void;
    onRelationshipDelete?: (id: string) => void;
  }
) {
  await page.route("**/api/family-tree/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (pathname === "/api/family-tree/relationships") {
      if (method === "GET") {
        await route.fulfill({ json: { relationships: fixture.relationships ?? [] } });
        return;
      }
      if (method === "POST") {
        const payload: unknown = route.request().postDataJSON();
        fixture.onRelationshipCreate?.(payload);
        await route.fulfill({ status: 201, json: { relationship: {} } });
        return;
      }
      if (method === "PATCH") {
        const payload: unknown = route.request().postDataJSON();
        fixture.onRelationshipUpdate?.(payload);
        const update = payload as Record<string, unknown>;
        fixture.relationships = (fixture.relationships ?? []).map((row) => {
          if (!row || typeof row !== "object" || !("id" in row) || row.id !== update.relationshipId) {
            return row;
          }
          return {
            ...row,
            ...(typeof update.status === "string" ? { marriageStatus: update.status } : {}),
            ...(typeof update.parentType === "string" ? { parentType: update.parentType } : {}),
          };
        });
        await route.fulfill({ json: { relationship: payload } });
        return;
      }
    }

    if (pathname.startsWith("/api/family-tree/relationships/") && method === "DELETE") {
      const id = decodeURIComponent(pathname.split("/").at(-1) ?? "");
      fixture.onRelationshipDelete?.(id);
      await route.fulfill({ json: { deletedRelationshipId: id } });
      return;
    }

    if (pathname === "/api/family-tree/members") {
      if (method === "POST") {
        const payload: unknown = route.request().postDataJSON();
        fixture.onCreate?.(payload);
        const member = payload as Record<string, unknown>;
        fixture.members.push({
          id: "added-member",
          fullName: member.fullName,
          gender: member.gender,
          generation: member.generation,
        });
        await route.fulfill({ status: 201, json: { personId: "added-member" } });
        return;
      }

      if (fixture.membersError) {
        await route.fulfill({
          status: 500,
          json: { message: fixture.membersError },
        });
        return;
      }

      await route.fulfill({ json: { members: fixture.members } });
      return;
    }

    if (pathname.startsWith("/api/family-tree/members/") && method === "DELETE") {
      const id = decodeURIComponent(pathname.split("/").at(-1) ?? "");
      fixture.onDelete?.(id);
      fixture.members = fixture.members.filter(
        (member) =>
          !member ||
          typeof member !== "object" ||
          !("id" in member) ||
          member.id !== id
      );
      await route.fulfill({ json: { deletedId: id, mode: "strict" } });
      return;
    }

    if (pathname.startsWith("/api/family-tree/members/") && method === "PATCH") {
      const id = decodeURIComponent(pathname.split("/").at(-1) ?? "");
      const payload: unknown = route.request().postDataJSON();
      fixture.onUpdate?.(id, payload);
      const updates = payload as Record<string, unknown>;
      const member = fixture.members.find(
        (row) => row && typeof row === "object" && "id" in row && row.id === id
      );
      if (!member || typeof member !== "object") {
        await route.fulfill({ status: 404, json: { message: "Family member not found." } });
        return;
      }
      const updated = { ...member, ...updates };
      fixture.members = fixture.members.map((row) => row === member ? updated : row);
      await route.fulfill({ json: { person: updated } });
      return;
    }

    if (fixture.graph !== undefined) {
      await route.fulfill({ json: fixture.graph });
      return;
    }

    await route.fallback();
  });
}

test("renders relationships and opens a member's details", async ({ page }) => {
  await mockFamilyApi(page, { members, graph });
  await page.goto("/");

  await expect(
    page.getByRole("img", { name: "Relationship map with 2 family members" })
  ).toBeVisible();

  await page.getByRole("button", { name: "An Nguyen, generation 2" }).click();
  const details = page.getByRole("region", { name: "Details for An Nguyen" });

  await expect(details.getByRole("heading", { name: "An Nguyen" })).toBeVisible();
  await expect(details.getByRole("button", { name: /Mai Nguyen/ })).toBeVisible();
});

test("shows a spouse name and marriage status in connected members", async ({ page }) => {
  await mockFamilyApi(page, {
    members,
    graph: {
      nodes: [members[0]],
      relatedMembers: [members[1]],
      edges: [
        {
          id: "mai-an-marriage",
          source: "mai",
          target: "an",
          type: "MARRIED_TO",
          marriageStatus: "divorced",
        },
      ],
    },
  });
  await page.goto("/");

  await expect(page.locator(".member-node")).toHaveCount(1);
  const details = page.getByRole("region", { name: "Details for Mai Nguyen" });
  const connection = details.getByRole("button", { name: /An Nguyen/ });
  await expect(connection).toBeVisible();
  await expect(connection.getByText("Divorced")).toBeVisible();
});

test("filters the people list by name", async ({ page }) => {
  await mockFamilyApi(page, { members, graph });
  await page.goto("/");

  const peopleList = page.locator(".people-list");
  await expect(peopleList.getByRole("button")).toHaveCount(2);
  await page.getByRole("textbox", { name: "Find a family member" }).fill("An");

  await expect(peopleList.getByRole("button")).toHaveCount(1);
  await expect(peopleList.getByRole("button", { name: /An Nguyen/ })).toBeVisible();
});

test("shows the empty-family state when there are no members", async ({ page }) => {
  await mockFamilyApi(page, { members: [] });
  await page.goto("/");

  await expect(
    page.getByText("Your family story starts here", { exact: true })
  ).toBeVisible();
});

test("uses a fallback name and ignores null graph entries", async ({ page }) => {
  await mockFamilyApi(page, {
    members: [{ id: "mai", fullName: null, generation: 1 }],
    graph: {
      nodes: [null, { id: "mai", fullName: null, generation: 1 }],
      edges: [],
    },
  });
  await page.goto("/");

  await expect(
    page.getByRole("img", { name: "Relationship map with 1 family members" })
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Details for Unnamed member" })
      .getByRole("heading", { name: "Unnamed member" })
  ).toBeVisible();
});

test("shows an API error and a retry action", async ({ page }) => {
  await mockFamilyApi(page, {
    members: [],
    membersError: "Neo4j is unavailable",
  });
  await page.goto("/");

  await expect(
    page.getByText("We couldn't load your family tree", { exact: true })
  ).toBeVisible();
  await expect(page.getByText("Neo4j is unavailable")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
});

test("adds a member and links them as a child", async ({ page }) => {
  let createdPayload: unknown;
  await mockFamilyApi(page, {
    members: [...members],
    graph,
    onCreate: (payload) => {
      createdPayload = payload;
    },
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Add member" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add a member" });
  await dialog.getByLabel("Full name").fill("Linh Nguyen");
  await dialog.getByLabel("Gender").selectOption("F");
  await dialog.getByLabel("Generation").fill("3");
  await dialog.getByLabel("Connect to a family member").selectOption("an");
  await dialog.locator('select[name="relation"]').selectOption("child");
  await dialog.getByRole("button", { name: "Add member", exact: true }).click();

  await expect(page.locator(".people-list").getByText("Linh Nguyen")).toBeVisible();
  expect(createdPayload).toMatchObject({
    fullName: "Linh Nguyen",
    gender: "F",
    generation: 3,
    relation: {
      kind: "PARENT_OF",
      targetPersonId: "an",
      direction: "incoming",
    },
  });
});

test("adds a member with a marriage status", async ({ page }) => {
  let createdPayload: unknown;
  await mockFamilyApi(page, {
    members: [...members],
    graph,
    onCreate: (payload) => {
      createdPayload = payload;
    },
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Add member" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add a member" });
  await dialog.getByLabel("Full name").fill("Linh Nguyen");
  await dialog.getByLabel("Connect to a family member").selectOption("mai");
  await dialog.locator('select[name="relation"]').selectOption("spouse");
  await dialog.getByLabel("Marriage status").selectOption("widowed");
  await dialog.getByRole("button", { name: "Add member", exact: true }).click();

  expect(createdPayload).toMatchObject({
    fullName: "Linh Nguyen",
    relation: {
      kind: "MARRIED_TO",
      targetPersonId: "mai",
      marriageStatus: "widowed",
    },
  });
});

test("opens the edit page and saves member changes", async ({ page }) => {
  let updatedId = "";
  let updatedPayload: unknown;
  await mockFamilyApi(page, {
    members: members.map((member) => ({ ...member })),
    graph,
    onUpdate: (id, payload) => {
      updatedId = id;
      updatedPayload = payload;
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "An Nguyen, generation 2" }).click();
  await page.getByRole("link", { name: "Edit member" }).click();

  await expect(page.getByRole("heading", { name: "Edit member" })).toBeVisible();
  await page.getByLabel("Full name").fill("An Updated Nguyen");
  await page.getByRole("button", { name: "Save changes" }).click();

  await expect(page).toHaveURL("/");
  await expect(page.locator(".people-list").getByText("An Updated Nguyen")).toBeVisible();
  expect(updatedId).toBe("an");
  expect(updatedPayload).toMatchObject({ fullName: "An Updated Nguyen" });
});

test("updates a member's marriage status on the edit page", async ({ page }) => {
  let updatePayload: unknown;
  await mockFamilyApi(page, {
    members: members.map((member) => ({ ...member })),
    relationships: [
      {
        id: "mai-an-marriage",
        type: "MARRIED_TO",
        sourceId: "mai",
        targetId: "an",
        otherId: "mai",
        otherName: "Mai Nguyen",
        marriageStatus: "married",
      },
    ],
    onRelationshipUpdate: (payload) => {
      updatePayload = payload;
    },
  });
  await page.goto("/members/an/edit");

  const relationships = page.getByRole("region", { name: "Relationships" });
  const marriage = relationships.locator(".relationship-row");
  await expect(marriage.getByText("Mai Nguyen")).toBeVisible();
  await marriage.locator('select[name="marriageStatus"]').selectOption("divorced");
  await marriage.getByRole("button", { name: "Save" }).click();

  expect(updatePayload).toEqual({
    relationshipId: "mai-an-marriage",
    status: "divorced",
  });
});

test("adds a parent relationship from the member edit page", async ({ page }) => {
  let createdRelationship: unknown;
  await mockFamilyApi(page, {
    members: [...members, {
      id: "bao",
      fullName: "Bao Nguyen",
      gender: "M",
      generation: 3,
    }],
    relationships: [],
    onRelationshipCreate: (payload) => {
      createdRelationship = payload;
    },
  });
  await page.goto("/members/an/edit");

  const relationships = page.getByRole("region", { name: "Relationships" });
  const addForm = relationships.locator(".add-relationship-form");
  await addForm.locator('select[name="otherId"]').selectOption("bao");
  await addForm.getByRole("button", { name: "Add relationship" }).click();

  expect(createdRelationship).toMatchObject({
    kind: "PARENT_OF",
    sourceId: "an",
    targetId: "bao",
    parentType: "biological",
  });
});

test("deletes a selected member after confirmation", async ({ page }) => {
  let deletedId = "";
  await mockFamilyApi(page, {
    members: [...members],
    graph,
    onDelete: (id) => {
      deletedId = id;
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "An Nguyen, generation 2" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete member" }).click();

  await expect(page.locator(".people-list").getByRole("button")).toHaveCount(1);
  await expect(page.locator(".people-list").getByText("An Nguyen")).toHaveCount(0);
  expect(deletedId).toBe("an");
});
