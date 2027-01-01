"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

interface MemberFields {
  fullName: string;
  alias: string;
  gender: string;
  generation: string;
  birthOrder: string;
  birthDate: string;
  deathDate: string;
  deathDateLunar: string;
  isAlive: string;
  avatarUrl: string;
  bio: string;
}

interface MemberOption {
  id: string;
  fullName: string;
}

interface MemberRelationship {
  id: string;
  type: "PARENT_OF" | "MARRIED_TO";
  sourceId: string;
  targetId: string;
  otherId: string;
  otherName: string;
  parentType: "biological" | "adopted" | null;
  marriageStatus: "married" | "divorced" | "widowed" | null;
}

const emptyFields: MemberFields = {
  fullName: "",
  alias: "",
  gender: "",
  generation: "1",
  birthOrder: "",
  birthDate: "",
  deathDate: "",
  deathDateLunar: "",
  isAlive: "",
  avatarUrl: "",
  bio: "",
};

function messageFrom(payload: unknown, fallback: string) {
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

function numberValue(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (value && typeof value === "object") {
    if ("toNumber" in value && typeof value.toNumber === "function") {
      return value.toNumber();
    }
    if ("low" in value && typeof value.low === "number") {
      const high = "high" in value && typeof value.high === "number" ? value.high : 0;
      return value.low + high * 0x100000000;
    }
  }
  return null;
}

function normalizeRelationship(value: unknown): MemberRelationship | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.sourceId !== "string" ||
    typeof record.targetId !== "string" ||
    typeof record.otherId !== "string" ||
    (record.type !== "PARENT_OF" && record.type !== "MARRIED_TO")
  ) {
    return null;
  }

  return {
    id: record.id,
    type: record.type,
    sourceId: record.sourceId,
    targetId: record.targetId,
    otherId: record.otherId,
    otherName: typeof record.otherName === "string" ? record.otherName : "Unnamed member",
    parentType:
      record.parentType === "biological" || record.parentType === "adopted"
        ? record.parentType
        : null,
    marriageStatus:
      record.marriageStatus === "married" ||
      record.marriageStatus === "divorced" ||
      record.marriageStatus === "widowed"
        ? record.marriageStatus
        : null,
  };
}

export default function EditMemberPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [fields, setFields] = useState<MemberFields>(emptyFields);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [relationships, setRelationships] = useState<MemberRelationship[]>([]);
  const [loadingRelationships, setLoadingRelationships] = useState(true);
  const [savingRelationship, setSavingRelationship] = useState(false);
  const [relationshipError, setRelationshipError] = useState("");
  const [newRelationshipKind, setNewRelationshipKind] = useState("parent");

  const loadRelationships = useCallback(async () => {
    setLoadingRelationships(true);
    setRelationshipError("");
    try {
      const response = await fetch(
        `/api/family-tree/relationships?memberId=${encodeURIComponent(id)}`
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(payload, "Could not load this member's relationships."));
      }
      const rows =
        payload && typeof payload === "object" && "relationships" in payload &&
        Array.isArray(payload.relationships)
          ? payload.relationships
          : [];
      setRelationships(
        rows
          .map(normalizeRelationship)
          .filter((relationship): relationship is MemberRelationship => relationship !== null)
      );
    } catch (cause) {
      setRelationshipError(
        cause instanceof Error
          ? cause.message
          : "Could not load this member's relationships."
      );
    } finally {
      setLoadingRelationships(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;

    async function loadMember() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/family-tree/members");
        const payload: unknown = await response.json();
        if (!response.ok) {
          throw new Error(messageFrom(payload, "Could not load this family member."));
        }

        const rows =
          payload && typeof payload === "object" && "members" in payload &&
          Array.isArray(payload.members)
            ? payload.members
            : [];
        const record = rows.find(
          (row: unknown): row is Record<string, unknown> =>
            Boolean(row && typeof row === "object" && "id" in row && row.id === id)
        );
        if (!record) throw new Error("Family member not found.");
        const memberRows = rows.filter(
          (row: unknown): row is Record<string, unknown> & { id: string } =>
            Boolean(row && typeof row === "object" && "id" in row && typeof row.id === "string")
        );
        setMembers(
          memberRows
            .map((row) => ({
              id: row.id,
              fullName: typeof row.fullName === "string" ? row.fullName : "Unnamed member",
            }))
            .filter((member) => member.id !== id)
        );

        const generation = numberValue(record.generation);
        const birthOrder = numberValue(record.birthOrder);
        if (!cancelled) {
          setFields({
            fullName: typeof record.fullName === "string" ? record.fullName : "",
            alias: typeof record.alias === "string" ? record.alias : "",
            gender: record.gender === "M" || record.gender === "F" ? record.gender : "",
            generation: String(generation ?? 1),
            birthOrder: birthOrder === null ? "" : String(birthOrder),
            birthDate: typeof record.birthDate === "string" ? record.birthDate : "",
            deathDate: typeof record.deathDate === "string" ? record.deathDate : "",
            deathDateLunar:
              typeof record.deathDateLunar === "string" ? record.deathDateLunar : "",
            isAlive:
              typeof record.isAlive === "boolean" ? String(record.isAlive) : "",
            avatarUrl: typeof record.avatarUrl === "string" ? record.avatarUrl : "",
            bio: typeof record.bio === "string" ? record.bio : "",
          });
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load this family member.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadMember();
    void loadRelationships();
    return () => {
      cancelled = true;
    };
  }, [id, loadRelationships]);

  async function addRelationship(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingRelationship(true);
    setRelationshipError("");

    const formData = new FormData(event.currentTarget);
    const relationKind = String(formData.get("relationshipKind"));
    const otherId = String(formData.get("otherId"));
    const isChild = relationKind === "child";
    const isSpouse = relationKind === "spouse";
    const body = {
      kind: isSpouse ? "MARRIED_TO" : "PARENT_OF",
      sourceId: isChild ? otherId : id,
      targetId: isChild ? id : otherId,
      ...(isSpouse
        ? { status: String(formData.get("marriageStatus")) }
        : { parentType: String(formData.get("parentType")) }),
    };

    try {
      const response = await fetch("/api/family-tree/relationships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(payload, "Could not add this relationship."));
      }
      await loadRelationships();
      setNewRelationshipKind("parent");
    } catch (cause) {
      setRelationshipError(
        cause instanceof Error ? cause.message : "Could not add this relationship."
      );
    } finally {
      setSavingRelationship(false);
    }
  }

  async function updateRelationship(
    event: FormEvent<HTMLFormElement>,
    relationship: MemberRelationship
  ) {
    event.preventDefault();
    setSavingRelationship(true);
    setRelationshipError("");

    const formData = new FormData(event.currentTarget);
    const body = {
      relationshipId: relationship.id,
      ...(relationship.type === "MARRIED_TO"
        ? { status: String(formData.get("marriageStatus")) }
        : { parentType: String(formData.get("parentType")) }),
    };

    try {
      const response = await fetch("/api/family-tree/relationships", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(payload, "Could not update this relationship."));
      }
      await loadRelationships();
    } catch (cause) {
      setRelationshipError(
        cause instanceof Error ? cause.message : "Could not update this relationship."
      );
    } finally {
      setSavingRelationship(false);
    }
  }

  async function removeRelationship(relationship: MemberRelationship) {
    if (!window.confirm(`Remove the relationship with ${relationship.otherName}?`)) return;
    setSavingRelationship(true);
    setRelationshipError("");

    try {
      const response = await fetch(
        `/api/family-tree/relationships/${encodeURIComponent(relationship.id)}`,
        { method: "DELETE" }
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(payload, "Could not remove this relationship."));
      }
      await loadRelationships();
    } catch (cause) {
      setRelationshipError(
        cause instanceof Error ? cause.message : "Could not remove this relationship."
      );
    } finally {
      setSavingRelationship(false);
    }
  }

  async function updateMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");

    const formData = new FormData(event.currentTarget);
    const optionalText = (key: string) => {
      const value = String(formData.get(key) ?? "").trim();
      return value || null;
    };
    const gender = String(formData.get("gender") ?? "");
    const alive = String(formData.get("isAlive") ?? "");
    const birthOrder = String(formData.get("birthOrder") ?? "");
    const body = {
      fullName: String(formData.get("fullName") ?? "").trim(),
      alias: optionalText("alias"),
      ...(gender ? { gender } : {}),
      generation: Number(formData.get("generation")),
      birthOrder: birthOrder ? Number(birthOrder) : null,
      birthDate: optionalText("birthDate"),
      deathDate: optionalText("deathDate"),
      deathDateLunar: optionalText("deathDateLunar"),
      ...(alive ? { isAlive: alive === "true" } : {}),
      avatarUrl: optionalText("avatarUrl"),
      bio: optionalText("bio"),
    };

    try {
      const response = await fetch(`/api/family-tree/members/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(payload, "Could not update this family member."));
      }
      router.push("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this family member.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="edit-page-shell">
      <header className="edit-page-header">
        <Link href="/" className="edit-back-link">← Family relationships</Link>
      </header>
      <section className="edit-page-content">
        <div className="edit-page-intro">
          <div className="eyebrow"><span className="eyebrow-line" /> FAMILY ARCHIVE</div>
          <h1>Edit member</h1>
          <p>Update this person&apos;s details in your family tree.</p>
        </div>

        {loading ? (
          <div className="edit-state" role="status">Loading member details…</div>
        ) : error && !fields.fullName ? (
          <div className="edit-state" role="alert">
            <p>{error}</p>
            <Link href="/">Return to family relationships</Link>
          </div>
        ) : (
          <form className="edit-member-card member-form" onSubmit={updateMember}>
            <div className="edit-form-grid">
              <label>
                Full name
                <input
                  name="fullName"
                  value={fields.fullName}
                  onChange={(event) => setFields({ ...fields, fullName: event.target.value })}
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Alias
                <input
                  name="alias"
                  value={fields.alias}
                  onChange={(event) => setFields({ ...fields, alias: event.target.value })}
                />
              </label>
              <label>
                Gender
                <select
                  name="gender"
                  value={fields.gender}
                  onChange={(event) => setFields({ ...fields, gender: event.target.value })}
                >
                  <option value="">Not specified</option>
                  <option value="M">Male</option>
                  <option value="F">Female</option>
                </select>
              </label>
              <label>
                Generation
                <input
                  name="generation"
                  type="number"
                  min="1"
                  step="1"
                  value={fields.generation}
                  onChange={(event) => setFields({ ...fields, generation: event.target.value })}
                  required
                />
              </label>
              <label>
                Birth order
                <input
                  name="birthOrder"
                  type="number"
                  min="1"
                  step="1"
                  value={fields.birthOrder}
                  onChange={(event) => setFields({ ...fields, birthOrder: event.target.value })}
                />
              </label>
              <label>
                Living status
                <select
                  name="isAlive"
                  value={fields.isAlive}
                  onChange={(event) => setFields({ ...fields, isAlive: event.target.value })}
                >
                  <option value="">Not specified</option>
                  <option value="true">Living</option>
                  <option value="false">Deceased</option>
                </select>
              </label>
              <label>
                Birth date
                <input
                  name="birthDate"
                  value={fields.birthDate}
                  onChange={(event) => setFields({ ...fields, birthDate: event.target.value })}
                  placeholder="YYYY-MM-DD"
                />
              </label>
              <label>
                Death date
                <input
                  name="deathDate"
                  value={fields.deathDate}
                  onChange={(event) => setFields({ ...fields, deathDate: event.target.value })}
                  placeholder="YYYY-MM-DD"
                />
              </label>
              <label>
                Lunar death date
                <input
                  name="deathDateLunar"
                  value={fields.deathDateLunar}
                  onChange={(event) =>
                    setFields({ ...fields, deathDateLunar: event.target.value })
                  }
                />
              </label>
              <label>
                Avatar URL
                <input
                  name="avatarUrl"
                  type="url"
                  value={fields.avatarUrl}
                  onChange={(event) => setFields({ ...fields, avatarUrl: event.target.value })}
                />
              </label>
              <label className="edit-bio-field">
                Biography
                <textarea
                  name="bio"
                  rows={4}
                  value={fields.bio}
                  onChange={(event) => setFields({ ...fields, bio: event.target.value })}
                />
              </label>
            </div>
            {error && <p className="member-action-error" role="alert">{error}</p>}
            <div className="edit-form-actions">
              <Link href="/" className="cancel-button">Cancel</Link>
              <button className="submit-member-button" type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        )}
        {!loading && fields.fullName && (
          <section className="edit-member-card relationship-editor" aria-labelledby="relationship-heading">
            <div className="relationship-editor-heading">
              <div>
                <h2 id="relationship-heading">Relationships</h2>
                <p>Manage this member&apos;s parents, children, and spouses.</p>
              </div>
            </div>

            {relationshipError && (
              <p className="member-action-error" role="alert">{relationshipError}</p>
            )}

            {loadingRelationships ? (
              <p className="relationship-empty" role="status">Loading relationships…</p>
            ) : relationships.length === 0 ? (
              <p className="relationship-empty">No relationships added yet.</p>
            ) : (
              <div className="relationship-list">
                {relationships.map((relationship) => (
                  <form
                    className="relationship-row"
                    key={relationship.id}
                    onSubmit={(event) => void updateRelationship(event, relationship)}
                  >
                    <div className="relationship-person">
                      <strong>{relationship.otherName}</strong>
                      <small>
                        {relationship.type === "MARRIED_TO"
                          ? "Spouse"
                          : relationship.sourceId === id
                            ? "Child"
                            : "Parent"}
                      </small>
                    </div>
                    <label>
                      {relationship.type === "MARRIED_TO" ? "Marriage status" : "Parent relation"}
                      {relationship.type === "MARRIED_TO" ? (
                        <select
                          name="marriageStatus"
                          defaultValue={relationship.marriageStatus ?? "married"}
                        >
                          <option value="married">Married</option>
                          <option value="divorced">Divorced</option>
                          <option value="widowed">Widowed</option>
                        </select>
                      ) : (
                        <select
                          name="parentType"
                          defaultValue={relationship.parentType ?? "biological"}
                        >
                          <option value="biological">Biological</option>
                          <option value="adopted">Adopted</option>
                        </select>
                      )}
                    </label>
                    <div className="relationship-actions">
                      <button className="submit-member-button" type="submit" disabled={savingRelationship}>
                        Save
                      </button>
                      <button
                        className="delete-member-button"
                        type="button"
                        disabled={savingRelationship}
                        onClick={() => void removeRelationship(relationship)}
                      >
                        Remove
                      </button>
                    </div>
                  </form>
                ))}
              </div>
            )}

            <form className="add-relationship-form" onSubmit={addRelationship}>
              <h3>Add a relationship</h3>
              <div className="relationship-form-grid">
                <label>
                  Relationship
                  <select
                    name="relationshipKind"
                    value={newRelationshipKind}
                    onChange={(event) => setNewRelationshipKind(event.target.value)}
                  >
                    <option value="parent">This member is a parent of</option>
                    <option value="child">This member is a child of</option>
                    <option value="spouse">This member is married to</option>
                  </select>
                </label>
                <label>
                  Family member
                  <select name="otherId" defaultValue="" required>
                    <option value="" disabled>Select a member</option>
                    {members.map((member) => (
                      <option value={member.id} key={member.id}>{member.fullName}</option>
                    ))}
                  </select>
                </label>
                {newRelationshipKind === "spouse" ? (
                  <label>
                    Marriage status
                    <select name="marriageStatus" defaultValue="married">
                      <option value="married">Married</option>
                      <option value="divorced">Divorced</option>
                      <option value="widowed">Widowed</option>
                    </select>
                  </label>
                ) : (
                  <label>
                    Parent relation
                    <select name="parentType" defaultValue="biological">
                      <option value="biological">Biological</option>
                      <option value="adopted">Adopted</option>
                    </select>
                  </label>
                )}
              </div>
              {members.length === 0 && (
                <p className="relationship-empty">Add another member before creating a relationship.</p>
              )}
              <div className="relationship-actions">
                <button
                  className="submit-member-button"
                  type="submit"
                  disabled={savingRelationship || members.length === 0}
                >
                  {savingRelationship ? "Saving…" : "Add relationship"}
                </button>
              </div>
            </form>
          </section>
        )}
      </section>
    </main>
  );
}
