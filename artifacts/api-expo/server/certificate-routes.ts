import { requireSession, type Session } from "./auth";
import { readConfig } from "./config";
import { ApiError } from "./http";
import { getProject, type ProjectRecord } from "./certificate-store";
import type { ProjectForPdf } from "./certificates";

export function secretOrThrow(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
}

// Admins only. Returns the session, or an error response to send back.
export function adminSession(request: Request): Promise<Session | Response> {
  return requireSession(request, secretOrThrow(), "admin");
}

// Loads a project that belongs to the signed-in admin. Other projects look missing.
export async function ownedProject(session: Session, id: string): Promise<ProjectRecord> {
  const projectId = Number(id);
  if (!Number.isSafeInteger(projectId) || projectId < 1) {
    throw new ApiError(400, "INVALID_PROJECT", "Choose a valid certificate.");
  }
  const project = await getProject(projectId);
  if (!project || project.ownerId !== session.user.id) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "This certificate was not found.");
  }
  return project;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_BASE64_CHARS = 7_000_000;

// Checks an uploaded image's encoding and size.
export function checkImage(base64: unknown, mime: unknown, allowed: string[]): { base64: string; mime: string } {
  if (typeof base64 !== "string" || base64.length === 0 || base64.length > MAX_BASE64_CHARS || !BASE64.test(base64)) {
    throw new ApiError(400, "INVALID_IMAGE", "Upload a PNG or JPEG image under 5 MB.");
  }
  if (typeof mime !== "string" || !allowed.includes(mime)) {
    throw new ApiError(400, "INVALID_IMAGE", `Upload a ${allowed.map((m) => m.replace("image/", "").toUpperCase()).join(" or ")} image.`);
  }
  return { base64, mime };
}

// Returns the project's draft and fields for PDF generation. Throws NO_DRAFT if no draft is uploaded.
export function pdfSource(project: ProjectRecord): ProjectForPdf {
  if (!project.draftBase64 || !project.draftMime || !project.draftWidth || !project.draftHeight) {
    throw new ApiError(400, "NO_DRAFT", "Upload a draft certificate first.");
  }
  return {
    draftBase64: project.draftBase64,
    draftMime: project.draftMime,
    draftWidth: project.draftWidth,
    draftHeight: project.draftHeight,
    logoBase64: project.logoBase64,
    logoMime: project.logoMime,
    signatureBase64: project.signatureBase64,
    signatureMime: project.signatureMime,
    directorName: project.directorName,
    courseName: project.courseName,
    certificateDate: project.certificateDate,
    fields: project.fields,
  };
}
