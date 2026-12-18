import fs from "fs";
import os from "os";
import path from "path";
import { APP_CONSTANTS } from "@/lib/constants";
import {
  isResumeFilePath,
  removeResumeFile,
  resumesDir,
  saveResumeUpload,
} from "@/lib/resumeFiles";

// Pins the random part of a stored name so a collision can be forced
const uuid = vi.hoisted(() => ({ fixed: null as string | null }));
vi.mock("crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("crypto")>();
  return {
    ...actual,
    randomUUID: () => uuid.fixed ?? actual.randomUUID(),
  };
});

const originalUploads = APP_CONSTANTS.UPLOADS_DIR;
const setUploadsDir = (dir: string) => {
  (APP_CONSTANTS as { UPLOADS_DIR: string }).UPLOADS_DIR = dir;
};

describe("isResumeFilePath", () => {
  afterEach(() => setUploadsDir(originalUploads));

  it("resolves the resumes directory under UPLOADS_DIR", () => {
    expect(resumesDir()).toBe(
      path.resolve(originalUploads, "files", "resumes"),
    );
  });

  it("accepts relative and absolute paths inside the directory", () => {
    expect(
      isResumeFilePath(path.join(originalUploads, "files", "resumes", "cv.pdf")),
    ).toBe(true);
    expect(isResumeFilePath(path.join(resumesDir(), "cv.pdf"))).toBe(true);
  });

  it.each([
    ["the directory itself", () => resumesDir()],
    ["a backup snapshot", () =>
      path.join(originalUploads, "backups", "u1", "pre-import.zip")],
    ["the database", () => path.join(originalUploads, "dev.db")],
    ["a sibling directory", () => path.join(`${resumesDir()}-old`, "cv.pdf")],
    ["an absolute system path", () => "/etc/passwd"],
    ["a ../ traversal", () => `${resumesDir()}/../../dev.db`],
  ])("rejects %s", (_label, make) => {
    expect(isResumeFilePath(make())).toBe(false);
  });

  it("follows a runtime UPLOADS_DIR override", () => {
    const tmp = path.join(os.tmpdir(), "jobsync-override");
    setUploadsDir(tmp);

    expect(isResumeFilePath(path.join(tmp, "files", "resumes", "cv.pdf"))).toBe(
      true,
    );
    expect(
      isResumeFilePath(path.join(originalUploads, "files", "resumes", "cv.pdf")),
    ).toBe(false);
  });
});

describe("saveResumeUpload / removeResumeFile", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jobsync-resumes-"));
    setUploadsDir(tmp);
  });

  afterEach(() => {
    setUploadsDir(originalUploads);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("creates the directory and writes the bytes under a random, timestamped name", async () => {
    const upload = await saveResumeUpload("cv.pdf", Buffer.from("%PDF-1.4 x"));

    expect(upload.fileName).toBe("cv.pdf");
    expect(isResumeFilePath(upload.filePath)).toBe(true);
    expect(path.basename(upload.filePath)).toMatch(
      /^[0-9a-f-]{36}-cv_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.pdf$/,
    );
    expect(fs.readFileSync(upload.filePath).toString()).toBe("%PDF-1.4 x");
  });

  // Two accounts uploading Resume.pdf in one second must not share a file
  it("keeps two same-second uploads of one name in separate files", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T10:15:03Z"));
    try {
      const first = await saveResumeUpload("Resume.pdf", Buffer.from("%PDF a"));
      const second = await saveResumeUpload("Resume.pdf", Buffer.from("%PDF b"));

      expect(second.filePath).not.toBe(first.filePath);
      expect(fs.readFileSync(first.filePath).toString()).toBe("%PDF a");
      expect(fs.readFileSync(second.filePath).toString()).toBe("%PDF b");
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses to write over a file that is already there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T10:15:03Z"));
    uuid.fixed = "00000000-0000-4000-8000-000000000000";
    try {
      const first = await saveResumeUpload("Resume.pdf", Buffer.from("%PDF a"));

      await expect(
        saveResumeUpload("Resume.pdf", Buffer.from("%PDF b")),
      ).rejects.toMatchObject({ code: "EEXIST" });
      expect(fs.readFileSync(first.filePath).toString()).toBe("%PDF a");
    } finally {
      uuid.fixed = null;
      vi.useRealTimers();
    }
  });

  // A restore puts a second `<uuid>-` (37 bytes) in front of the stored name
  const RESTORE_PREFIX_BYTES = 37;
  const fitsAfterRestore = (filePath: string) =>
    Buffer.byteLength(path.basename(filePath)) + RESTORE_PREFIX_BYTES <= 255;

  it("shortens a long name so it still fits after a restore", async () => {
    const upload = await saveResumeUpload(
      `${"a".repeat(300)}.pdf`,
      Buffer.from("%PDF"),
    );

    expect(upload.fileName).toBe(`${"a".repeat(300)}.pdf`);
    expect(path.basename(upload.filePath)).toMatch(/\.pdf$/);
    expect(fitsAfterRestore(upload.filePath)).toBe(true);
  });

  it("shortens a multi-byte name without splitting a character", async () => {
    const upload = await saveResumeUpload(
      `${"履歴書".repeat(50)}.pdf`,
      Buffer.from("%PDF"),
    );
    const stored = path.basename(upload.filePath);

    expect(stored).not.toContain("\uFFFD");
    expect(stored).toMatch(/^[0-9a-f-]{36}-(履歴書)+履?歴?_/);
    expect(fitsAfterRestore(upload.filePath)).toBe(true);
  });

  it("shortens a long extension too", async () => {
    const upload = await saveResumeUpload(
      `cv.${"x".repeat(300)}`,
      Buffer.from("%PDF"),
    );

    expect(fitsAfterRestore(upload.filePath)).toBe(true);
  });

  it("never lets the client file name choose the directory", async () => {
    const upload = await saveResumeUpload("../../dev.pdf", Buffer.from("%PDF"));

    expect(path.dirname(path.resolve(upload.filePath))).toBe(resumesDir());
  });

  it("unlinks a file inside the directory", async () => {
    const { filePath } = await saveResumeUpload("cv.pdf", Buffer.from("%PDF"));

    await removeResumeFile(filePath);

    expect(fs.existsSync(filePath)).toBe(false);
  });

  it("leaves a path outside the directory on disk", async () => {
    const outside = path.join(tmp, "dev.db");
    fs.writeFileSync(outside, "db");

    await removeResumeFile(outside);

    expect(fs.existsSync(outside)).toBe(true);
  });

  it("does not throw when the file is already gone", async () => {
    await expect(
      removeResumeFile(path.join(resumesDir(), "missing.pdf")),
    ).resolves.toBeUndefined();
  });
});
