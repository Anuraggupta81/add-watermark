import { handle, apiError, readJson } from "../../server/http";
import { adminSession } from "../../server/certificate-routes";
import { createProject, listProjects } from "../../server/certificate-store";

// Lists the signed-in admin's certificate projects.
export function GET(request: Request) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    return Response.json(await listProjects(session.user.id));
  });
}

// Creates a certificate project.
export function POST(request: Request) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const body = (await readJson(request)) as { title?: unknown } | undefined;
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 120) {
      return apiError(400, "Give the certificate a title of up to 120 characters.", "INVALID_TITLE");
    }
    const project = await createProject(session.user.id, title);
    return Response.json({ id: project.id, title: project.title }, { status: 201 });
  });
}
