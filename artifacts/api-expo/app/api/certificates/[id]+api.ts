import { handle, apiError, readJson, ApiError } from "../../../server/http";
import { adminSession, ownedProject, checkImage } from "../../../server/certificate-routes";
import { getProject, listRecipients, updateProject } from "../../../server/certificate-store";
import { validateFields } from "../../../server/certificates";

// Full project: draft, logo and signature (base64), fields and director name.
export function GET(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const recipients = await listRecipients(project.id);
    return Response.json({
      id: project.id,
      title: project.title,
      directorName: project.directorName,
      courseName: project.courseName,
      certificateDate: project.certificateDate,
      draft: project.draftBase64
        ? { base64: project.draftBase64, mime: project.draftMime, width: project.draftWidth, height: project.draftHeight }
        : null,
      logo: project.logoBase64 ? { base64: project.logoBase64, mime: project.logoMime } : null,
      signature: project.signatureBase64 ? { base64: project.signatureBase64, mime: project.signatureMime } : null,
      fields: project.fields,
      recipientCount: recipients.length,
      generatedCount: recipients.filter((r) => r.status === "generated").length,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    });
  });
}

// Saves changes. Send only the parts that changed. logo or signature set to null removes it.
export function PUT(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const body = (await readJson(request)) as Record<string, unknown> | undefined;
    if (!body) return apiError(400, "Send the changes as JSON.", "INVALID_INPUT");

    const patch: Record<string, unknown> = {};
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 120) {
        return apiError(400, "Give the certificate a title of up to 120 characters.", "INVALID_TITLE");
      }
      patch.title = body.title.trim();
    }
    if (body.directorName !== undefined) {
      if (body.directorName !== null && (typeof body.directorName !== "string" || body.directorName.length > 120)) {
        return apiError(400, "The director's name must be up to 120 characters.", "INVALID_INPUT");
      }
      patch.director_name = body.directorName;
    }
    for (const [field, column] of [["courseName", "course_name"], ["certificateDate", "certificate_date"]] as const) {
      if (body[field] === undefined) continue;
      const value = body[field];
      if (value !== null && (typeof value !== "string" || value.length > 120)) {
        return apiError(400, "Keep the course name and date to 120 characters.", "INVALID_INPUT");
      }
      patch[column] = value === null ? null : (value as string).trim() || null;
    }
    if (body.fields !== undefined) patch.fields = validateFields(body.fields);

    if (body.draft !== undefined) {
      if (body.draft === null) throw new ApiError(400, "INVALID_IMAGE", "The draft cannot be removed; upload a new one.");
      const draft = body.draft as { base64?: unknown; mime?: unknown; width?: unknown; height?: unknown };
      const image = checkImage(draft.base64, draft.mime, ["image/png", "image/jpeg"]);
      const width = Number(draft.width);
      const height = Number(draft.height);
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 100 || height < 100 || width > 10000 || height > 10000) {
        throw new ApiError(400, "INVALID_IMAGE", "The draft must be between 100 and 10000 pixels on each side.");
      }
      patch.draft_base64 = image.base64;
      patch.draft_mime = image.mime;
      patch.draft_width = width;
      patch.draft_height = height;
    }

    for (const kind of ["logo", "signature"] as const) {
      if (body[kind] === undefined) continue;
      const column = kind === "logo" ? "logo" : "signature";
      if (body[kind] === null) {
        patch[`${column}_base64`] = null;
        patch[`${column}_mime`] = null;
        continue;
      }
      const value = body[kind] as { base64?: unknown; mime?: unknown };
      const image = checkImage(value.base64, value.mime, ["image/png", "image/jpeg"]);
      patch[`${column}_base64`] = image.base64;
      patch[`${column}_mime`] = image.mime;
    }

    if (Object.keys(patch).length === 0) return apiError(400, "Nothing to save.", "INVALID_INPUT");
    await updateProject(project.id, patch);
    const saved = await getProject(project.id);
    return Response.json({ id: project.id, saved: true, updatedAt: saved?.updatedAt ?? null });
  });
}
