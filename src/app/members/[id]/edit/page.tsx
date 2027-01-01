"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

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

export default function EditMemberPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [fields, setFields] = useState<MemberFields>(emptyFields);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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
    return () => {
      cancelled = true;
    };
  }, [id]);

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
      </section>
    </main>
  );
}
