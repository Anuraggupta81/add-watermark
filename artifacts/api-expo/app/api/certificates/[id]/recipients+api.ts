import { handle, apiError, readJson, ApiError } from "../../../../server/http";
import { adminSession, ownedProject } from "../../../../server/certificate-routes";
import { listRecipients, replaceRecipients } from "../../../../server/certificate-store";
import { parseRecipientsCsv } from "../../../../server/certificates";

// Lists the students in a project.
export function GET(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    return Response.json(await listRecipients(project.id));
  });
}

// Uploads a CSV of students. It replaces the previous list. Send the file text as { csv }.
export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const body = (await readJson(request)) as { csv?: unknown } | undefined;
    if (typeof body?.csv !== "string" || body.csv.length > 2_000_000) {
      return apiError(400, "Upload a CSV file of up to 2 MB.", "INVALID_CSV");
    }
    const students = parseRecipientsCsv(body.csv);
    const missing = students.findIndex((s) => !s.fullName);
    if (missing >= 0) {
      throw new ApiError(400, "INVALID_CSV", `Row ${missing + 2} has no name.`);
    }
    const saved = await replaceRecipients(project.id, students);
    return Response.json({ count: saved.length, recipients: saved });
  });
}
