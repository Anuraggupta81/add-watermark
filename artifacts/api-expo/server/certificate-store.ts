// Certificate projects and recipients, stored in Supabase.
import { insert, remove, select, update } from "./supabase";
import type { CertificateField, Recipient } from "./certificates";

type Row = Record<string, unknown>;

export type ProjectSummary = {
  id: number;
  title: string;
  directorName: string | null;
  draftMime: string | null;
  draftWidth: number | null;
  draftHeight: number | null;
  hasLogo: boolean;
  hasSignature: boolean;
  fields: CertificateField[];
  createdAt: string;
  updatedAt: string;
};

export type ProjectRecord = {
  id: number;
  ownerId: number;
  title: string;
  directorName: string | null;
  courseName: string | null;
  certificateDate: string | null;
  draftBase64: string | null;
  draftMime: "image/png" | "image/jpeg" | null;
  draftWidth: number | null;
  draftHeight: number | null;
  logoBase64: string | null;
  logoMime: "image/png" | "image/jpeg" | null;
  signatureBase64: string | null;
  signatureMime: "image/png" | "image/jpeg" | null;
  fields: CertificateField[];
  createdAt: string;
  updatedAt: string;
};

const SUMMARY_COLUMNS =
  "id,title,director_name,draft_mime,draft_width,draft_height,logo_mime,signature_mime,fields,created_at,updated_at";

function summaryFromRow(row: Row): ProjectSummary {
  return {
    id: Number(row.id),
    title: String(row.title),
    directorName: (row.director_name as string | null) ?? null,
    draftMime: (row.draft_mime as string | null) ?? null,
    draftWidth: row.draft_width === null ? null : Number(row.draft_width),
    draftHeight: row.draft_height === null ? null : Number(row.draft_height),
    hasLogo: !!row.logo_mime,
    hasSignature: !!row.signature_mime,
    fields: (row.fields as CertificateField[]) ?? [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function projectFromRow(row: Row): ProjectRecord {
  return {
    id: Number(row.id),
    ownerId: Number(row.owner_id),
    title: String(row.title),
    directorName: (row.director_name as string | null) ?? null,
    courseName: (row.course_name as string | null) ?? null,
    certificateDate: (row.certificate_date as string | null) ?? null,
    draftBase64: (row.draft_base64 as string | null) ?? null,
    draftMime: (row.draft_mime as ProjectRecord["draftMime"]) ?? null,
    draftWidth: row.draft_width === null ? null : Number(row.draft_width),
    draftHeight: row.draft_height === null ? null : Number(row.draft_height),
    logoBase64: (row.logo_base64 as string | null) ?? null,
    logoMime: (row.logo_mime as ProjectRecord["logoMime"]) ?? null,
    signatureBase64: (row.signature_base64 as string | null) ?? null,
    signatureMime: (row.signature_mime as ProjectRecord["signatureMime"]) ?? null,
    fields: (row.fields as CertificateField[]) ?? [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listProjects(ownerId: number): Promise<ProjectSummary[]> {
  const rows = await select<Row>(
    "certificate_projects",
    new URLSearchParams({ select: SUMMARY_COLUMNS, owner_id: `eq.${ownerId}`, order: "created_at.desc" }),
  );
  return rows.map(summaryFromRow);
}

export async function getProject(id: number): Promise<ProjectRecord | null> {
  const rows = await select<Row>("certificate_projects", new URLSearchParams({ id: `eq.${id}`, limit: "1" }));
  return rows[0] ? projectFromRow(rows[0]) : null;
}

export async function createProject(ownerId: number, title: string): Promise<ProjectRecord> {
  const rows = await insert<Row>("certificate_projects", { owner_id: ownerId, title, fields: [] });
  return projectFromRow(rows[0] as Row);
}

export async function updateProject(id: number, patch: Row): Promise<ProjectRecord> {
  const rows = await update<Row>(
    "certificate_projects",
    new URLSearchParams({ id: `eq.${id}` }),
    { ...patch, updated_at: new Date().toISOString() },
  );
  return projectFromRow(rows[0] as Row);
}

function recipientFromRow(row: Row): Recipient {
  return {
    id: Number(row.id),
    rowNumber: Number(row.row_number),
    fullName: String(row.full_name),
    details: (row.details as Record<string, string>) ?? {},
    status: row.status as "pending" | "generated",
    generatedAt: (row.generated_at as string | null) ?? null,
  };
}

export async function listRecipients(projectId: number): Promise<Recipient[]> {
  const rows = await select<Row>(
    "certificate_recipients",
    new URLSearchParams({ project_id: `eq.${projectId}`, order: "row_number.asc" }),
  );
  return rows.map(recipientFromRow);
}

export async function getRecipient(projectId: number, recipientId: number): Promise<Recipient | null> {
  const rows = await select<Row>(
    "certificate_recipients",
    new URLSearchParams({ id: `eq.${recipientId}`, project_id: `eq.${projectId}`, limit: "1" }),
  );
  return rows[0] ? recipientFromRow(rows[0]) : null;
}

// Replaces the student list of a project. Each upload is a full list.
export async function replaceRecipients(
  projectId: number,
  students: { fullName: string; details: Record<string, string> }[],
): Promise<Recipient[]> {
  await remove("certificate_recipients", new URLSearchParams({ project_id: `eq.${projectId}` }));
  const rows: Recipient[] = [];
  for (let start = 0; start < students.length; start += 100) {
    const chunk = students.slice(start, start + 100).map((student, index) => ({
      project_id: projectId,
      row_number: start + index + 1,
      full_name: student.fullName,
      details: student.details,
    }));
    const inserted = await insert<Row>("certificate_recipients", chunk);
    rows.push(...inserted.map(recipientFromRow));
  }
  return rows;
}

export async function markGenerated(recipientIds: number[]): Promise<void> {
  if (recipientIds.length === 0) return;
  await update<Row>(
    "certificate_recipients",
    new URLSearchParams({ id: `in.(${recipientIds.join(",")})` }),
    { status: "generated", generated_at: new Date().toISOString() },
  );
}
