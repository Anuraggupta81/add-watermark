import { readConfig } from "../../server/config";

export function GET() {
  const config = readConfig();
  return Response.json({ configured: config.configured, message: config.message });
}
