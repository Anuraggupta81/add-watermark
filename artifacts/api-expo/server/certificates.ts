// Certificate projects: a draft image, a logo, a director's signature, field
// placement, and one PDF per recipient. Everything runs on the server with
// pdf-lib (no native code), so it works on EAS Hosting.
import { PDFDocument, rgb, StandardFonts, type PDFImage } from "pdf-lib";
import { ApiError } from "./http";

export type FieldKind = "text" | "logo" | "signature";

// Positions are fractions of the draft (0 to 1), measured from the top-left corner.
export type CertificateField = {
  key: string; // "name", "director", or a CSV column name for text fields
  kind: FieldKind;
  x: number;
  y: number;
  w?: number; // box width (logo and signature)
  h?: number; // box height (logo and signature)
  size?: number; // text size as a fraction of the draft height
  color?: string; // "#rrggbb"
  align?: "left" | "center" | "right";
};

export type Recipient = {
  id: number;
  rowNumber: number;
  fullName: string;
  details: Record<string, string>;
  status: "pending" | "generated";
  generatedAt: string | null;
};

export type ProjectForPdf = {
  draftBase64: string;
  draftMime: "image/png" | "image/jpeg";
  draftWidth: number;
  draftHeight: number;
  logoBase64: string | null;
  logoMime: "image/png" | "image/jpeg" | null;
  signatureBase64: string | null;
  signatureMime: "image/png" | "image/jpeg" | null;
  directorName: string | null;
  courseName: string | null;
  certificateDate: string | null;
  fields: CertificateField[];
};

export const MAX_RECIPIENTS = 300;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const FIELD_KEY = /^[A-Za-z0-9 _.-]{1,64}$/;

export function validateFields(value: unknown): CertificateField[] {
  if (!Array.isArray(value) || value.length > 40) {
    throw new ApiError(400, "INVALID_FIELDS", "Fields must be a list of at most 40 items.");
  }
  return value.map((raw) => {
    const f = raw as Partial<CertificateField>;
    const unit = (n: unknown) => typeof n === "number" && n >= 0 && n <= 1;
    if (typeof f.key !== "string" || !FIELD_KEY.test(f.key)) {
      throw new ApiError(400, "INVALID_FIELDS", "Each field needs a short key.");
    }
    if (f.kind !== "text" && f.kind !== "logo" && f.kind !== "signature") {
      throw new ApiError(400, "INVALID_FIELDS", "Field kind must be text, logo or signature.");
    }
    if (!unit(f.x) || !unit(f.y)) {
      throw new ApiError(400, "INVALID_FIELDS", "Field positions must be between 0 and 1.");
    }
    if (f.kind !== "text" && (!unit(f.w) || !unit(f.h))) {
      throw new ApiError(400, "INVALID_FIELDS", "Logo and signature fields need a width and height.");
    }
    if (f.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(f.color)) {
      throw new ApiError(400, "INVALID_FIELDS", "Colours must look like #1a2b3c.");
    }
    if (f.align !== undefined && !["left", "center", "right"].includes(f.align)) {
      throw new ApiError(400, "INVALID_FIELDS", "Alignment must be left, center or right.");
    }
    if (f.size !== undefined && (typeof f.size !== "number" || f.size <= 0 || f.size > 0.5)) {
      throw new ApiError(400, "INVALID_FIELDS", "Text size must be between 0 and 0.5 of the height.");
    }
    return {
      key: f.key,
      kind: f.kind,
      x: f.x as number,
      y: f.y as number,
      w: f.w,
      h: f.h,
      size: f.size,
      color: f.color,
      align: f.align,
    };
  });
}

// Parses a CSV with a header row. Quoted fields and commas inside quotes are supported.
// The "name" column (or "full_name", "student", "student name") is required.
export function parseRecipientsCsv(text: string): { fullName: string; details: Record<string, string> }[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== "")) rows.push(row);

  if (rows.length < 2) {
    throw new ApiError(400, "INVALID_CSV", "The CSV needs a header row and at least one student.");
  }
  const headers = rows[0].map((h) => h.toLowerCase().replace(/\s+/g, " "));
  const nameIndex = headers.findIndex((h) =>
    ["name", "full name", "full_name", "student", "student name"].includes(h),
  );
  if (nameIndex < 0) {
    throw new ApiError(400, "INVALID_CSV", "The CSV needs a column called name.");
  }
  if (rows.length - 1 > MAX_RECIPIENTS) {
    throw new ApiError(400, "TOO_MANY_RECIPIENTS", `Upload at most ${MAX_RECIPIENTS} students at a time.`);
  }
  return rows.slice(1).map((values) => {
    const details: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (i !== nameIndex && h) details[h] = values[i] ?? "";
    });
    return { fullName: values[nameIndex] ?? "", details };
  });
}

// Standard PDF fonts only cover Latin-1, so other characters are replaced.
function latin1(text: string): string {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function embed(doc: PDFDocument, base64: string, mime: string): Promise<PDFImage> {
  const bytes = bytesOf(base64);
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ApiError(400, "IMAGE_TOO_LARGE", "Images must be 5 MB or smaller.");
  }
  return mime === "image/png" ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}

export async function buildCertificatePdf(
  project: ProjectForPdf,
  recipient: Recipient | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const width = project.draftWidth;
  const height = project.draftHeight;
  const page = doc.addPage([width, height]);

  const draft = await embed(doc, project.draftBase64, project.draftMime);
  page.drawImage(draft, { x: 0, y: 0, width, height });

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const logo = project.logoBase64 && project.logoMime
    ? await embed(doc, project.logoBase64, project.logoMime)
    : null;
  const signature = project.signatureBase64 && project.signatureMime
    ? await embed(doc, project.signatureBase64, project.signatureMime)
    : null;

  const valueFor = (key: string): string => {
    if (key === "name") return recipient?.fullName ?? "";
    if (key === "director") return project.directorName ?? "";
    // Course and date are entered once for the whole project.
    if (key === "course") return project.courseName ?? "";
    if (key === "date") return project.certificateDate ?? "";
    return recipient?.details[key.toLowerCase()] ?? "";
  };

  for (const field of project.fields) {
    if (field.kind === "text") {
      const text = latin1(valueFor(field.key));
      if (!text) continue;
      const size = (field.size ?? 0.04) * height;
      const textWidth = font.widthOfTextAtSize(text, size);
      const anchorX = field.x * width;
      const x = field.align === "center" ? anchorX - textWidth / 2
        : field.align === "right" ? anchorX - textWidth
        : anchorX;
      // y is the top of the text; pdf-lib measures from the bottom.
      const baseline = height - field.y * height - size * 0.8;
      page.drawText(text, { x, y: baseline, size, font, color: hexToRgb(field.color ?? "#000000") });
      continue;
    }

    const image = field.kind === "logo" ? logo : signature;
    if (!image || field.w === undefined || field.h === undefined) continue;
    const boxW = field.w * width;
    const boxH = field.h * height;
    const scale = Math.min(boxW / image.width, boxH / image.height);
    const drawW = image.width * scale;
    const drawH = image.height * scale;
    page.drawImage(image, {
      x: field.x * width + (boxW - drawW) / 2,
      y: height - field.y * height - boxH + (boxH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return doc.save();
}

// A file name that is safe on Windows, macOS and Android.
export function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|\x00-\x1F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "certificate";
}

// Parses names typed or pasted in one line, separated by semicolons (or new lines).
// Each name becomes a student with no extra details.
export function parseNamesList(text: string): { fullName: string; details: Record<string, string> }[] {
  const names = text
    .split(/[;\r\n]+/)
    .map((n) => n.trim().replace(/\s+/g, " "))
    .filter((n) => n.length > 0);
  if (names.length === 0) {
    throw new ApiError(400, "INVALID_NAMES", "Type at least one name, separated by semicolons.");
  }
  if (names.length > MAX_RECIPIENTS) {
    throw new ApiError(400, "TOO_MANY_RECIPIENTS", `Enter at most ${MAX_RECIPIENTS} names at a time.`);
  }
  const long = names.find((n) => n.length > 120);
  if (long) {
    throw new ApiError(400, "INVALID_NAMES", `"${long.slice(0, 30)}…" is longer than 120 characters.`);
  }
  return names.map((fullName) => ({ fullName, details: {} }));
}
