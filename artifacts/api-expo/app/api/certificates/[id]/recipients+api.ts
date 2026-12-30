import { handle, apiError, readJson, ApiError } from "../../../../server/http";
import { adminSession, ownedProject } from "../../../../server/certificate-routes";
import { listRecipients, replaceRecipients } from "../../../../server/certificate-store";
import { parseNamesList, parseRecipientsCsv } from "../../../../server/certificates";

// Lists the students in a project.
export function GET(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    return Response.json(await listRecipients(project.id));
  });
}

// Sets the student list. It replaces the previous list. Send either { csv } (file text,
// with a name column) or { names } (names separated by semicolons).
export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const body = (await readJson(request)) as { csv?: unknown; names?: unknown } | undefined;
    let students: { fullName: string; details: Record<string, string> }[];
    if (typeof body?.names === "string") {
      if (body.names.length > 20_000) return apiError(400, "The list is too long.", "INVALID_NAMES");
      students = parseNamesList(body.names);
    } else if (typeof body?.csv === "string" && body.csv.length <= 2_000_000) {
      students = parseRecipientsCsv(body.csv);
    } else {
      return apiError(400, "Upload a CSV file of up to 2 MB, or type the names.", "INVALID_CSV");
    }
    const missing = students.findIndex((s) => !s.fullName);
    if (missing >= 0) {
      throw new ApiError(400, "INVALID_CSV", `Row ${missing + 2} has no name.`);
    }
    const saved = await replaceRecipients(project.id, students);
    return Response.json({ count: saved.length, recipients: saved });
  });
}
