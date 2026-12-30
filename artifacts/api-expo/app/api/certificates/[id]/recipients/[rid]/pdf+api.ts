import { handle, apiError } from "../../../../../../server/http";
import { adminSession, ownedProject, pdfSource } from "../../../../../../server/certificate-routes";
import { getRecipient, markGenerated } from "../../../../../../server/certificate-store";
import { buildCertificatePdf, safeFileName } from "../../../../../../server/certificates";

// One student's certificate as a PDF.
export function GET(request: Request, { id, rid }: { id: string; rid: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const source = pdfSource(project);
    const recipient = await getRecipient(project.id, Number(rid));
    if (!recipient) return apiError(404, "This student was not found.", "RECIPIENT_NOT_FOUND");
    const pdf = await buildCertificatePdf(source, recipient);
    await markGenerated([recipient.id]);
    return new Response(new Blob([pdf as BlobPart]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFileName(recipient.fullName)}.pdf"`,
      },
    });
  });
}
