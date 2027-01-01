"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

interface Member {
  id: string;
  fullName: string;
  alias?: string | null;
  gender?: "M" | "F" | null;
  generation: number;
  birthOrder?: number | null;
  birthDate?: string | null;
  deathDate?: string | null;
  deathDateLunar?: string | null;
  isAlive?: boolean | null;
  avatarUrl?: string | null;
  bio?: string | null;
}

function toNeo4jMemberParams(member: Member) {
  return {
    id: member.id,
    fullName: member.fullName,
    alias: member.alias ?? null,
    gender: member.gender ?? null,
    generation: member.generation,
    birthOrder: member.birthOrder ?? null,
    birthDate: member.birthDate ?? null,
    deathDate: member.deathDate ?? null,
    deathDateLunar: member.deathDateLunar ?? null,
    isAlive: member.isAlive ?? null,
    avatarUrl: member.avatarUrl ?? null,
    bio: member.bio ?? null,
  };
}

interface Relationship {
  id: string;
  source: string;
  target: string;
  type: "PARENT_OF" | "MARRIED_TO";
  order?: number | null;
  relationType?: string | null;
  marriageStatus?: "married" | "divorced" | "widowed" | null;
}

interface FamilyGraph {
  nodes: Member[];
  edges: Relationship[];
  relatedMembers?: Member[];
}

interface PositionedMember extends Member {
  x: number;
  y: number;
}

const numberFromNeo4j = (value: unknown): number => {
  if (typeof value === "number") return value;
  if (value && typeof value === "object" && "low" in value) {
    const integer = value as { low: number; high?: number };
    return integer.high ? integer.low + integer.high * 0x100000000 : integer.low;
  }
  return 0;
};

function Icon({
  name,
  size = 18,
}: {
  name: "tree" | "search" | "users" | "heart" | "arrow" | "refresh" | "close";
  size?: number;
}) {
  const paths: Record<typeof name, React.ReactNode> = {
    tree: (
      <>
        <path d="M12 22v-8" />
        <path d="M12 14 7 9" />
        <path d="m12 14 5-5" />
        <rect x="9" y="2" width="6" height="6" rx="2" />
        <rect x="2" y="7" width="6" height="6" rx="2" />
        <rect x="16" y="7" width="6" height="6" rx="2" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="10" cy="7" r="4" />
        <path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
    heart: (
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    ),
    arrow: <path d="M7 17 17 7M7 7h10v10" />,
    refresh: (
      <>
        <path d="M20 7v5h-5" />
        <path d="M4 17v-5h5" />
        <path d="M5.6 9A7 7 0 0 1 17.4 6L20 12M4 12l2.6 6a7 7 0 0 0 11.8-3" />
      </>
    ),
    close: <path d="m18 6-12 12M6 6l12 12" />,
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function initials(name: string | null | undefined) {
  return name?.trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";
}

function normalizeMember(value: unknown): Member | null {
  if (!value || typeof value !== "object") return null;

  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id.trim()) return null;

  const rawName =
    typeof record.fullName === "string"
      ? record.fullName
      : typeof record.label === "string"
        ? record.label
        : "";
  const fullName = rawName.trim() || "Unnamed member";
  const nullableString = (field: unknown) =>
    typeof field === "string" ? field : null;

  return {
    id: record.id,
    fullName,
    alias: nullableString(record.alias),
    gender: record.gender === "M" || record.gender === "F" ? record.gender : null,
    generation: numberFromNeo4j(record.generation) || 1,
    birthOrder:
      record.birthOrder == null ? null : numberFromNeo4j(record.birthOrder),
    birthDate: nullableString(record.birthDate),
    deathDate: nullableString(record.deathDate),
    deathDateLunar: nullableString(record.deathDateLunar),
    isAlive: typeof record.isAlive === "boolean" ? record.isAlive : null,
    avatarUrl: nullableString(record.avatarUrl),
    bio: nullableString(record.bio),
  };
}

function normalizeRelationship(value: unknown): Relationship | null {
  if (!value || typeof value !== "object") return null;

  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.source !== "string" ||
    typeof record.target !== "string" ||
    (record.type !== "PARENT_OF" && record.type !== "MARRIED_TO")
  ) {
    return null;
  }

  return {
    id: record.id,
    source: record.source,
    target: record.target,
    type: record.type,
    order: record.order == null ? null : numberFromNeo4j(record.order),
    relationType:
      typeof record.relationType === "string" ? record.relationType : null,
    marriageStatus:
      record.marriageStatus === "married" ||
      record.marriageStatus === "divorced" ||
      record.marriageStatus === "widowed"
        ? record.marriageStatus
        : null,
  };
}

function responseMessage(payload: unknown, fallback: string) {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof payload.message === "string"
  ) {
    return payload.message;
  }
  return fallback;
}

function formatDate(date?: string | null) {
  if (!date) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? date
    : new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric" }).format(parsed);
}

function layoutGraph(graph: FamilyGraph): PositionedMember[] {
  const nodes = [...graph.nodes];
  const generations = new Map<number, Member[]>();
  for (const node of nodes) {
    const generation = Number(node.generation) || 1;
    const members = generations.get(generation) ?? [];
    members.push(node);
    generations.set(generation, members);
  }

  const generationNumbers = [...generations.keys()].sort((a, b) => a - b);
  const positions = new Map<string, PositionedMember>();
  const parentEdges = graph.edges.filter((edge) => edge.type === "PARENT_OF");

  generationNumbers.forEach((generation, rowIndex) => {
    const members = generations.get(generation) ?? [];
    members.sort((a, b) => {
      if (rowIndex > 0) {
        const parentPosition = (member: Member) => {
          const parents = parentEdges
            .filter((edge) => edge.target === member.id)
            .map((edge) => positions.get(edge.source)?.x)
            .filter((x): x is number => x !== undefined);
          return parents.length
            ? parents.reduce((total, x) => total + x, 0) / parents.length
            : Number.MAX_SAFE_INTEGER;
        };
        const difference = parentPosition(a) - parentPosition(b);
        if (Number.isFinite(difference) && difference !== 0) return difference;
      }
      return (
        (Number(a.birthOrder) || Number.MAX_SAFE_INTEGER) -
          (Number(b.birthOrder) || Number.MAX_SAFE_INTEGER) ||
        a.fullName.localeCompare(b.fullName)
      );
    });

    members.forEach((member, index) => {
      positions.set(member.id, {
        ...member,
        x: 170 + index * 224,
        y: 104 + rowIndex * 180,
      });
    });
  });

  return [...positions.values()];
}

export default function Home() {
  const [members, setMembers] = useState<Member[]>([]);
  const [graph, setGraph] = useState<FamilyGraph | null>(null);
  const [rootId, setRootId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [depth, setDepth] = useState(4);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberRelation, setNewMemberRelation] = useState("none");
  const [memberActionError, setMemberActionError] = useState("");
  const [savingMember, setSavingMember] = useState(false);
  const [deletingMember, setDeletingMember] = useState(false);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/family-tree/members");
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(responseMessage(payload, "Could not load family members."));
      }
      const memberRows =
        payload && typeof payload === "object" && "members" in payload
          ? payload.members
          : null;
      const loadedMembers = Array.isArray(memberRows)
        ? (memberRows as unknown[])
            .map(normalizeMember)
            .filter((member): member is Member => member !== null)
        : [];
      setMembers(loadedMembers);
      if (loadedMembers.length) {
        setRootId((current) =>
          loadedMembers.some((member) => member.id === current)
            ? current
            : loadedMembers[0].id
        );
      } else {
        setRootId("");
        setGraph({ nodes: [], edges: [] });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to your family tree.");
      setGraph(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadGraph = useCallback(async () => {
    if (!rootId) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/family-tree/${encodeURIComponent(rootId)}?maxDepth=${depth}`
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(responseMessage(payload, "Could not load this family tree."));
      }
      const nodeRows =
        payload && typeof payload === "object" && "nodes" in payload
          ? payload.nodes
          : null;
      const edgeRows =
        payload && typeof payload === "object" && "edges" in payload
          ? payload.edges
          : null;
      const relatedMemberRows =
        payload && typeof payload === "object" && "relatedMembers" in payload
          ? payload.relatedMembers
          : null;
      const nodes = Array.isArray(nodeRows)
        ? (nodeRows as unknown[])
            .map(normalizeMember)
            .filter((member): member is Member => member !== null)
        : [];
      const edges = Array.isArray(edgeRows)
        ? (edgeRows as unknown[])
            .map(normalizeRelationship)
            .filter((edge): edge is Relationship => edge !== null)
        : [];
      const relatedMembers = Array.isArray(relatedMemberRows)
        ? (relatedMemberRows as unknown[])
            .map(normalizeMember)
            .filter((member): member is Member => member !== null)
        : [];
      setGraph({
        nodes,
        relatedMembers,
        edges,
      });
      setSelectedId(rootId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this family tree.");
      setGraph(null);
    } finally {
      setLoading(false);
    }
  }, [depth, rootId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    if (rootId) void loadGraph();
  }, [loadGraph, rootId]);

  const positioned = useMemo(
    () => (graph ? layoutGraph(graph) : []),
    [graph]
  );
  const visibleMembers = members.filter((member) =>
    `${member.fullName} ${member.alias ?? ""}`.toLowerCase().includes(query.toLowerCase())
  );
  const positionedById = new Map(positioned.map((member) => [member.id, member]));
  const memberById = new Map(
    [...positioned, ...(graph?.relatedMembers ?? [])].map((member) => [member.id, member])
  );
  const selected = memberById.get(selectedId);
  const canvasWidth = Math.max(
    900,
    ...positioned.map((member) => member.x + 116)
  );
  const canvasHeight = Math.max(
    400,
    ...positioned.map((member) => member.y + 108)
  );

  async function addMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingMember(true);
    setMemberActionError("");

    const formData = new FormData(event.currentTarget);
    const relation = String(formData.get("relation"));
    const targetPersonId = String(formData.get("targetPersonId"));
    if (relation !== "none" && !targetPersonId) {
      setMemberActionError("Choose a family member to connect this person to.");
      setSavingMember(false);
      return;
    }

    const relationPayload = relation === "spouse"
      ? {
          kind: "MARRIED_TO",
          targetPersonId,
          marriageStatus: String(formData.get("marriageStatus") || "married"),
        }
      : relation !== "none"
        ? {
            kind: "PARENT_OF",
            targetPersonId,
            direction: relation === "child" ? "incoming" : "outgoing",
          }
        : null;
    const payload = {
      fullName: String(formData.get("fullName")).trim(),
      gender: String(formData.get("gender")),
      generation: Number(formData.get("generation")),
      ...(relationPayload ? { relation: relationPayload } : {}),
    };

    try {
      const response = await fetch("/api/family-tree/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(responseMessage(result, "Could not add this family member."));
      }

      const personId =
        result && typeof result === "object" && "personId" in result &&
        typeof result.personId === "string"
          ? result.personId
          : "";
      if (!personId) throw new Error("The member was added, but the API returned no member ID.");

      await loadMembers();
      setRootId(relation === "child" || relation === "spouse" ? targetPersonId : personId);
      setSelectedId("");
      setShowAddMember(false);
    } catch (cause) {
      setMemberActionError(
        cause instanceof Error ? cause.message : "Could not add this family member."
      );
    } finally {
      setSavingMember(false);
    }
  }

  async function deleteMember(member: Member) {
    if (!window.confirm(`Delete ${member.fullName}? This cannot be undone.`)) return;
    setDeletingMember(true);
    setMemberActionError("");

    try {
      const response = await fetch(
        `/api/family-tree/members/${encodeURIComponent(member.id)}`,
        { method: "DELETE" }
      );
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(responseMessage(result, "Could not delete this family member."));
      }

      setSelectedId("");
      await loadMembers();
      if (rootId !== member.id) {
        await loadGraph();
        setSelectedId("");
      }
    } catch (cause) {
      setMemberActionError(
        cause instanceof Error ? cause.message : "Could not delete this family member."
      );
    } finally {
      setDeletingMember(false);
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Thaiship home">
          <span className="brand-mark"><Icon name="tree" size={21} /></span>
          <span className="brand-name">thaiship<span>.</span></span>
        </a>

        <div className="side-label">YOUR FAMILY</div>
        <div className="family-switcher">
          <span className="family-avatar">N</span>
          <span className="family-switcher-copy">
            <strong>Family tree</strong>
            <small>{members.length} {members.length === 1 ? "member" : "members"}</small>
          </span>
          <span className="switcher-dot" />
        </div>

        <div className="side-section-heading">
          <span>PEOPLE</span>
          <span className="member-count">{members.length}</span>
        </div>
        <label className="search-box">
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find someone..."
            aria-label="Find a family member"
          />
          {query && (
            <button className="clear-search" onClick={() => setQuery("")} aria-label="Clear search">
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
        <div className="people-list">
          {visibleMembers.map((member) => (
            <button
              className={`person-row ${member.id === rootId ? "active" : ""}`}
              key={member.id}
              onClick={() => setRootId(member.id)}
            >
              <span className={`mini-avatar ${member.gender === "F" ? "female" : ""}`}>
                {member.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={member.avatarUrl} alt="" />
                ) : initials(member.fullName)}
              </span>
              <span className="person-row-copy">
                <strong>{member.fullName}</strong>
                <small>Generation {numberFromNeo4j(member.generation) || 1}</small>
              </span>
              {member.id === rootId && <span className="active-indicator" />}
            </button>
          ))}
          {!loading && visibleMembers.length === 0 && (
            <p className="no-results">{query ? "No matching people." : "Your family will appear here."}</p>
          )}
        </div>

        <div className="sidebar-bottom">
          <div className="connection-status"><span /> Connected to family tree</div>
          <div className="profile-row">
            <span className="profile-avatar">K</span>
            <span><strong>Family archivist</strong><small>Tree administrator</small></span>
            <button className="icon-button" onClick={() => void loadMembers()} aria-label="Refresh family members">
              <Icon name="refresh" size={16} />
            </button>
          </div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="breadcrumbs"><span>Family tree</span><span className="crumb-slash">/</span><strong>Relationships</strong></div>
          <div className="topbar-right">
            <span className="live-status"><span /> Live family data</span>
            <span className="topbar-divider" />
            <span className="topbar-mark">K</span>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> YOUR STORY, CONNECTED</div>
              <h1>Family relationships</h1>
              <p>See how every generation connects, and find your place in the story.</p>
            </div>
            <div className="heading-actions">
              <button className="add-member-button" onClick={() => {
                setMemberActionError("");
                setNewMemberRelation("none");
                setShowAddMember(true);
              }}>
                <span aria-hidden="true">+</span> Add member
              </button>
              <label className="depth-select">
                <span>Generations</span>
                <select value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
                  {[2, 3, 4, 5, 6, 7, 8].map((value) => (
                    <option value={value} key={value}>{value} generations</option>
                  ))}
                </select>
              </label>
              <button className="refresh-button" onClick={() => void loadMembers()} aria-label="Refresh family tree">
                <Icon name="refresh" size={16} />
              </button>
            </div>
          </div>

          {memberActionError && !showAddMember && (
            <p className="member-action-error" role="alert">{memberActionError}</p>
          )}

          <div className="stats-row">
            <div className="stat-card">
              <span className="stat-icon sage"><Icon name="users" size={18} /></span>
              <span className="stat-copy"><strong>{graph?.nodes.length ?? 0}</strong><small>People in view</small></span>
            </div>
            <div className="stat-card">
              <span className="stat-icon peach"><Icon name="tree" size={18} /></span>
              <span className="stat-copy"><strong>{new Set(positioned.map((member) => member.generation)).size}</strong><small>Generations</small></span>
            </div>
            <div className="stat-card">
              <span className="stat-icon lilac"><Icon name="heart" size={17} /></span>
              <span className="stat-copy"><strong>{graph?.edges.filter((edge) => edge.type === "MARRIED_TO").length ?? 0}</strong><small>Partnerships</small></span>
            </div>
            <div className="tree-root-note">
              <span className="root-note-icon"><Icon name="tree" size={16} /></span>
              <span><small>ROOT PERSON</small><strong>{members.find((member) => member.id === rootId)?.fullName ?? "Select a person"}</strong></span>
            </div>
          </div>

          <section className="tree-panel" aria-label="Family relationship graph">
            <div className="panel-toolbar">
              <div className="panel-title">
                <span className="panel-title-mark"><Icon name="tree" size={16} /></span>
                <strong>Relationship map</strong>
                <span className="map-live-dot" />
              </div>
              <div className="legend">
                <span><i className="legend-line parent-line" /> Parent &amp; child</span>
                <span><i className="legend-line spouse-line" /> Marriage</span>
              </div>
            </div>

            <div className="graph-area">
              {loading && (
                <div className="graph-state">
                  <span className="spinner" />
                  <strong>Finding your connections</strong>
                  <span>Mapping the people and relationships in your family.</span>
                </div>
              )}
              {!loading && error && (
                <div className="graph-state error-state">
                  <span className="state-icon"><Icon name="tree" size={21} /></span>
                  <strong>We couldn&apos;t load your family tree</strong>
                  <span>{error}</span>
                  <button className="retry-button" onClick={() => void loadMembers()}>
                    <Icon name="refresh" size={15} /> Try again
                  </button>
                </div>
              )}
              {!loading && !error && graph?.nodes.length === 0 && (
                <div className="graph-state empty-state">
                  <span className="state-icon"><Icon name="tree" size={21} /></span>
                  <strong>Your family story starts here</strong>
                  <span>Add people to your Neo4j family tree to see how they&apos;re connected.</span>
                  <span className="empty-hint">Once your first members are added, their relationships will appear on this map.</span>
                </div>
              )}
              {!loading && !error && graph && graph.nodes.length > 0 && (
                <div className="graph-scroll">
                  <svg
                    className="relationship-graph"
                    viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
                    width={canvasWidth}
                    height={canvasHeight}
                    role="img"
                    aria-label={`Relationship map with ${graph.nodes.length} family members`}
                  >
                    <defs>
                      <pattern id="dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                        <circle cx="1" cy="1" r="1" fill="#e8e9e4" />
                      </pattern>
                    </defs>
                    <rect width={canvasWidth} height={canvasHeight} fill="url(#dot-grid)" />
                    {graph.edges.map((edge) => {
                      const source = positionedById.get(edge.source);
                      const target = positionedById.get(edge.target);
                      if (!source || !target) return null;
                      if (edge.type === "MARRIED_TO") {
                        const x1 = source.x + 76;
                        const x2 = target.x - 76;
                        const midX = (x1 + x2) / 2;
                        return (
                          <g key={edge.id}>
                            <path className="marriage-edge" d={`M ${x1} ${source.y} C ${midX} ${source.y - 22}, ${midX} ${target.y - 22}, ${x2} ${target.y}`} />
                            <circle className="marriage-heart" cx={midX} cy={(source.y + target.y) / 2 - 8} r="11" />
                            <path className="heart-mark" d={`M ${midX} ${(source.y + target.y) / 2 - 7} c -4 -4 -9 2 0 8 c 9 -6 4 -12 0 -8`} />
                            {edge.order ? <text className="edge-caption" x={midX} y={(source.y + target.y) / 2 + 22}>PARTNER {edge.order}</text> : null}
                          </g>
                        );
                      }
                      const startY = source.y + 40;
                      const endY = target.y - 40;
                      const midY = (startY + endY) / 2;
                      return (
                        <g key={edge.id}>
                          <path className="parent-edge" d={`M ${source.x} ${startY} C ${source.x} ${midY}, ${target.x} ${midY}, ${target.x} ${endY}`} />
                          <circle className="edge-joint" cx={target.x} cy={endY} r="3" />
                        </g>
                      );
                    })}
                    {positioned.map((member) => {
                      const isSelected = member.id === selectedId;
                      const isRoot = member.id === rootId;
                      return (
                        <g
                          className={`member-node ${isSelected ? "selected" : ""}`}
                          key={member.id}
                          transform={`translate(${member.x - 78} ${member.y - 40})`}
                          onClick={() => setSelectedId(member.id)}
                          role="button"
                          tabIndex={0}
                          aria-label={`${member.fullName}, generation ${member.generation}`}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelectedId(member.id);
                            }
                          }}
                        >
                          <rect className="node-card" width="156" height="80" rx="13" />
                          {isRoot && <rect className="root-accent" width="3" height="80" rx="1.5" />}
                          <circle className={`node-avatar ${member.gender === "F" ? "female-avatar" : ""}`} cx="28" cy="29" r="18" />
                          {member.avatarUrl ? (
                            <image href={member.avatarUrl} x="10" y="11" width="36" height="36" clipPath="inset(0 round 18px)" />
                          ) : (
                            <text className="node-initials" x="28" y="33">{initials(member.fullName)}</text>
                          )}
                          <text className="node-name" x="54" y="27">{member.fullName?.length > 13 ? `${member.fullName.slice(0, 12)}…` : member.fullName}</text>
                          <text className="node-generation" x="54" y="45">GENERATION {member.generation || 1}</text>
                          {member.birthDate && <text className="node-date" x="54" y="63">{formatDate(member.birthDate)}</text>}
                          {isRoot && <text className="root-label" x="78" y="96">ROOT</text>}
                          {member.isAlive === false && <circle className="deceased-mark" cx="143" cy="13" r="3" />}
                        </g>
                      );
                    })}
                    {graph.edges.length === 0 && positioned.length === 1 && (
                      <text className="graph-hint" x={canvasWidth / 2} y={canvasHeight - 28}>
                        This person&apos;s relationships will appear here
                      </text>
                    )}
                  </svg>
                </div>
              )}
            </div>
            <div className="panel-footer">
              <span><span className="footer-dot" /> Showing {positioned.length} {positioned.length === 1 ? "person" : "people"} across {new Set(positioned.map((member) => member.generation)).size} {new Set(positioned.map((member) => member.generation)).size === 1 ? "generation" : "generations"}</span>
              <span>Click a person to see their details</span>
            </div>
          </section>

          {selected && (
            <section className="details-panel" aria-label={`Details for ${selected.fullName}`}>
              <button className="details-close" onClick={() => setSelectedId("")} aria-label="Close person details">
                <Icon name="close" size={16} />
              </button>
              <span className={`details-avatar ${selected.gender === "F" ? "female" : ""}`}>
                {selected.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={selected.avatarUrl} alt="" />
                ) : initials(selected.fullName)}
              </span>
              <div className="details-main">
                <span className="details-kicker">GENERATION {selected.generation || 1}{selected.alias ? ` · ${selected.alias}` : ""}</span>
                <h2>{selected.fullName}</h2>
                <div className="details-meta">
                  {formatDate(selected.birthDate) && <span>Born {formatDate(selected.birthDate)}</span>}
                  {selected.deathDate && <span>Passed {formatDate(selected.deathDate)}</span>}
                  {!selected.birthDate && !selected.deathDate && <span>Family member</span>}
                </div>
                {selected.bio && <p className="details-bio">{selected.bio}</p>}
                <div className="details-actions">
                  <Link
                    className="edit-member-button"
                    href={`/members/${encodeURIComponent(selected.id)}/edit`}
                  >
                    Edit member
                  </Link>
                  <button
                    className="delete-member-button"
                    disabled={deletingMember}
                    onClick={() => void deleteMember(selected)}
                  >
                    {deletingMember ? "Deleting…" : "Delete member"}
                  </button>
                </div>
              </div>
              <div className="details-connections">
                <span>CONNECTED TO</span>
                {graph?.edges
                  .filter((edge) => edge.source === selected.id || edge.target === selected.id)
                  .slice(0, 4)
                  .map((edge) => {
                    const otherId = edge.source === selected.id ? edge.target : edge.source;
                    const other = memberById.get(otherId);
                    return other ? (
                      <button key={edge.id} onClick={() => setSelectedId(other.id)}>
                        <span className={`connection-avatar ${other.gender === "F" ? "female" : ""}`}>{initials(other.fullName)}</span>
                        <span>
                          <strong>{other.fullName}</strong>
                          <small>
                            {edge.type === "MARRIED_TO"
                              ? edge.marriageStatus
                                ? edge.marriageStatus.charAt(0).toUpperCase() + edge.marriageStatus.slice(1)
                                : "Partner"
                              : edge.source === selected.id
                                ? "Child"
                                : "Parent"}
                          </small>
                        </span>
                        <Icon name="arrow" size={14} />
                      </button>
                    ) : null;
                  })}
                {graph?.edges.filter((edge) => edge.source === selected.id || edge.target === selected.id).length === 0 && (
                  <small className="no-connections">No relationships in this view yet.</small>
                )}
              </div>
            </section>
          )}
          {showAddMember && (
            <div className="modal-backdrop" onMouseDown={(event) => {
              if (event.target === event.currentTarget && !savingMember) {
                setShowAddMember(false);
              }
            }}>
              <section
                className="member-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-member-title"
              >
                <div className="dialog-heading">
                  <div>
                    <span className="eyebrow"><span className="eyebrow-line" /> GROW YOUR FAMILY TREE</span>
                    <h2 id="add-member-title">Add a member</h2>
                  </div>
                  <button
                    className="details-close"
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    disabled={savingMember}
                    aria-label="Close add member form"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
                <form className="member-form" onSubmit={addMember}>
                  <label>
                    Full name
                    <input name="fullName" required maxLength={120} autoFocus />
                  </label>
                  <div className="form-row">
                    <label>
                      Gender
                      <select name="gender" defaultValue="M">
                        <option value="M">Male</option>
                        <option value="F">Female</option>
                      </select>
                    </label>
                    <label>
                      Generation
                      <input name="generation" type="number" min="1" step="1" defaultValue="1" required />
                    </label>
                  </div>
                  <label>
                    Connect to a family member
                    <select name="targetPersonId" defaultValue="">
                      <option value="">No relationship yet</option>
                      {members.map((member) => (
                        <option value={member.id} key={member.id}>{member.fullName}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Relationship
                    <select
                      name="relation"
                      value={newMemberRelation}
                      onChange={(event) => setNewMemberRelation(event.target.value)}
                    >
                      <option value="none">Add without a relationship</option>
                      <option value="child">New member is their child</option>
                      <option value="parent">New member is their parent</option>
                      <option value="spouse">New member is their spouse</option>
                    </select>
                  </label>
                  {newMemberRelation === "spouse" && (
                    <label>
                      Marriage status
                      <select name="marriageStatus" defaultValue="married">
                        <option value="married">Married</option>
                        <option value="divorced">Divorced</option>
                        <option value="widowed">Widowed</option>
                      </select>
                    </label>
                  )}
                  {memberActionError && <p className="member-action-error" role="alert">{memberActionError}</p>}
                  <div className="dialog-actions">
                    <button
                      className="cancel-button"
                      type="button"
                      onClick={() => setShowAddMember(false)}
                      disabled={savingMember}
                    >
                      Cancel
                    </button>
                    <button className="submit-member-button" type="submit" disabled={savingMember}>
                      {savingMember ? "Adding…" : "Add member"}
                    </button>
                  </div>
                </form>
              </section>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
