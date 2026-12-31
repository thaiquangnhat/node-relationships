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
  }
) {
  await page.route("**/api/family-tree/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;

    if (pathname === "/api/family-tree/members") {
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
