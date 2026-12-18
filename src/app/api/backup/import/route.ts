import { auth } from "@/auth";
import { NextRequest, NextResponse } from "next/server";
import { APP_CONSTANTS } from "@/lib/constants";
import { BackupError, importBackup } from "@/lib/backup";
import { isOverUploadCap } from "@/lib/backup/upload";
import { log } from "@/lib/telemetry";

// Route handlers get none of the Origin checking Next.js gives Server Actions;
// the proxy refuses cross-origin writes instead (src/lib/crossOrigin.ts).
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  if (isOverUploadCap(req)) {
    return NextResponse.json(
      { error: "That file is larger than the backup size limit." },
      { status: 413 },
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const confirmWipe = formData.get("confirmWipe") === "true";

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "No backup file uploaded" }, { status: 400 });
    }
    if (file.size > APP_CONSTANTS.BACKUP_MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "That file is larger than the backup size limit." },
        { status: 413 },
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const result = await importBackup(
      bytes,
      session.user.id,
      session.user.email ?? "",
      confirmWipe,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof BackupError) {
      return NextResponse.json({ error: error.userMessage }, { status: 400 });
    }
    log.error("[Backup] Import failed", { error: String(error) });
    return NextResponse.json({ error: "Import failed." }, { status: 500 });
  }
}
