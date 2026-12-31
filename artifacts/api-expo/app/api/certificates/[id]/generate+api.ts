import { zipSync } from "fflate";
import { handle, apiError } from "../../../../server/http";
import { adminSession, ownedProject, pdfSource } from "../../../../server/certificate-routes";
import { listRecipients, markGenerated } from "../../../../server/certificate-store";
import { buildCertificatePdf, safeFileName } from "../../../../server/certificates";

// Creates a PDF for every student and returns them as one ZIP file.
export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const project = await ownedProject(session, id);
    const source = pdfSource(project);
    const recipients = await listRecipients(project.id);
    if (recipients.length === 0) {
      return apiError(400, "Upload the student list first.", "NO_RECIPIENTS");
    }

    const files: Record<string, Uint8Array> = {};
    const used = new Set<string>();
    for (const recipient of recipients) {
      const pdf = await buildCertificatePdf(source, recipient);
      let name = `${String(recipient.rowNumber).padStart(3, "0")} - ${safeFileName(recipient.fullName)}.pdf`;
      while (used.has(name)) name = name.replace(/\.pdf$/, " (copy).pdf");
      used.add(name);
      files[name] = pdf;
    }
    await markGenerated(recipients.map((r) => r.id));

    const zip = zipSync(files, { level: 6 });
    const archive = `${safeFileName(project.title)} - certificates.zip`;
    return new Response(new Blob([zip as BlobPart]), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${archive}"`,
      },
    });
  });
}
