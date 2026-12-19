import { signup, authenticate } from "@/actions/auth.actions";
import { signIn } from "@/auth";
import prisma from "@/lib/db";
import bcrypt from "bcryptjs";
import { CONTACT_ROLES, JOB_SOURCES, JOB_STATUSES } from "@/lib/constants";
import { canonicalizeEntityValue } from "@/lib/jobs/canonicalize";
import { delay } from "@/utils/delay";
import { AuthError } from "next-auth";
import { takeLoginAttempt } from "@/lib/auth/loginThrottle";
import {
  RegistrationClosedError,
  assertRegistrationOpen,
  getInstanceState,
} from "@/lib/instance/policy";

// Mock dependencies
vi.mock("@/lib/db", () => {
  const mockPrisma: Record<string, unknown> = {
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma)),
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    jobSource: {
      createMany: vi.fn(),
    },
    contactRole: {
      createMany: vi.fn(),
    },
    jobStatus: {
      upsert: vi.fn(),
      findMany: vi.fn(),
    },
    jobStageType: {
      createMany: vi.fn(),
    },
  };
  return { default: mockPrisma };
});

vi.mock("@/lib/instance/policy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/instance/policy")>()),
  getInstanceState: vi.fn(),
  assertRegistrationOpen: vi.fn(),
}));

const OPEN_STATE = {
  setupPending: false,
  registration: { open: true, forcedClosed: false },
};

vi.mock("@/auth", () => ({
  signIn: vi.fn(),
}));

vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn() },
  hash: vi.fn(),
}));

vi.mock("@/utils/delay", () => ({
  delay: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next-auth", () => {
  class MockAuthError extends Error {
    type: string;

    constructor(message: string) {
      super(message);
      this.name = "AuthError";
      this.type = message;
    }
  }

  return {
    AuthError: MockAuthError,
  };
});



describe("Auth Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stage-type seeding reads the statuses back to map value -> id.
    (prisma.jobStatus.findMany as any).mockResolvedValue(
      JOB_STATUSES.map((s) => ({ id: `id-${s.value}`, value: s.value })),
    );
    vi.mocked(getInstanceState).mockResolvedValue(OPEN_STATE);
    vi.mocked(assertRegistrationOpen).mockResolvedValue(undefined);
  });

  describe("signup", () => {
    const validSignupData = {
      name: "John Doe",
      email: "john@example.com",
      password: "correct horse battery",
    };

    const mockNewUser = {
      id: "user-id",
      name: "John Doe",
      email: "john@example.com",
      password: "hashed_password_123",
    };

    it("signup refuses while closed before any lookup or hashing", async () => {
      vi.mocked(getInstanceState).mockResolvedValue({
        setupPending: false,
        registration: { open: false, forcedClosed: false },
      });

      const result = await signup(validSignupData);

      expect(result).toEqual({ error: "Registration is closed." });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("signup refuses when registration closes before commit", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      vi.mocked(assertRegistrationOpen).mockRejectedValue(
        new RegistrationClosedError(),
      );

      const result = await signup(validSignupData);

      expect(result).toEqual({ error: "Registration is closed." });
      expect(assertRegistrationOpen).toHaveBeenCalledWith(prisma);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("should successfully create a new user", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      const result = await signup(validSignupData);

      expect(result).toEqual({ success: true });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: validSignupData.email },
      });
      expect(bcrypt.hash).toHaveBeenCalledWith(validSignupData.password, 10);
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: {
          name: validSignupData.name,
          email: validSignupData.email,
          password: "hashed_password_123",
          isAdmin: false,
        },
      });
      expect(prisma.jobSource.createMany).toHaveBeenCalledWith({
        data: JOB_SOURCES.map((source) => ({
          label: source.label,
          value: source.value,
          createdBy: mockNewUser.id,
        })),
      });
    });

    it("refuses an email longer than 254 characters, which could never sign in", async () => {
      const email = `${"a".repeat(250)}@x.com`;

      expect(await signup({ ...validSignupData, email })).toEqual({
        error: "Invalid form data.",
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("clears a sign-in lock set before the account existed", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      const email = "locked-before-signup@example.com";
      for (let i = 0; i < 5; i++) takeLoginAttempt(email);

      expect(await signup({ ...validSignupData, email })).toEqual({
        success: true,
      });
      expect(takeLoginAttempt(email)).not.toBeNull();
    });

    it("should return error if user already exists", async () => {
      const existingUser = {
        id: "existing-user-id",
        email: validSignupData.email,
      };
      (prisma.user.findUnique as any).mockResolvedValue(existingUser);

      const result = await signup(validSignupData);

      expect(result).toEqual({
        error: "An account with this email already exists.",
      });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: validSignupData.email },
      });
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("should return error when name is too short", async () => {
      const invalidData = {
        ...validSignupData,
        name: "A",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("should return error when email is invalid", async () => {
      const invalidData = {
        ...validSignupData,
        email: "invalid-email",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("should return error when email is too short", async () => {
      const invalidData = {
        ...validSignupData,
        email: "a@",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("should return error when password is too short", async () => {
      const invalidData = {
        ...validSignupData,
        password: "short",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("rejects a 14-character password", async () => {
      const result = await signup({ ...validSignupData, password: "a".repeat(14) });

      expect(result).toEqual({ error: "Invalid form data." });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("runs creation and seeding inside one transaction", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);

      await signup(validSignupData);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.user.create).toHaveBeenCalledTimes(1);
    });

    it("keeps a sign-in lock when seeding fails mid-way", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.contactRole.createMany as any).mockRejectedValueOnce(new Error("boom"));
      const email = "seed-fail@example.com";
      for (let i = 0; i < 5; i++) takeLoginAttempt(email);

      await expect(signup({ ...validSignupData, email })).rejects.toThrow("boom");

      expect(takeLoginAttempt(email)).toBeNull();
    });

    it("should create job sources for new user", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      expect(prisma.jobSource.createMany).toHaveBeenCalledWith({
        data: JOB_SOURCES.map((source) => ({
          label: source.label,
          value: source.value,
          createdBy: mockNewUser.id,
        })),
      });
    });

    it("seeds the default contact roles for the new user", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed");
      (prisma.user.create as any).mockResolvedValue({ id: "new-user-id" });

      await signup({
        name: "Test",
        email: "test@example.com",
        password: "correct horse battery",
      });

      expect(prisma.contactRole.createMany).toHaveBeenCalledWith({
        data: CONTACT_ROLES.map((role) => ({
          label: role.label,
          value: role.value,
          createdBy: "new-user-id",
        })),
      });
    });

    it("seeds the fourteen stage types after the statuses exist", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed");
      (prisma.user.create as any).mockResolvedValue({ id: "new-user-id" });

      await signup({
        name: "Test",
        email: "test@example.com",
        password: "correct horse battery",
      });

      const rows = (prisma.jobStageType.createMany as any).mock.calls[0][0].data;
      expect(rows).toHaveLength(14);
      expect(rows.every((r: any) => r.createdBy === "new-user-id")).toBe(true);
      expect(rows.every((r: any) => typeof r.statusId === "string")).toBe(true);
      expect(rows.find((r: any) => r.value === "offer accepted")).toBeTruthy();

      const statusOrder = (prisma.jobStatus.upsert as any).mock
        .invocationCallOrder[0];
      const stageOrder = (prisma.jobStageType.createMany as any).mock
        .invocationCallOrder[0];
      expect(statusOrder).toBeLessThan(stageOrder);
    });

    it("uses the canonical form of each label as the role value", () => {
      for (const role of CONTACT_ROLES) {
        expect(role.value).toBe(canonicalizeEntityValue(role.label));
      }
    });

    it("should create job sources with correct structure", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      const jobSourcesCall = (prisma.jobSource.createMany as any).mock
        .calls[0][0];
      expect(jobSourcesCall.data).toHaveLength(JOB_SOURCES.length);
      jobSourcesCall.data.forEach((source: any, index: number) => {
        expect(source).toEqual({
          label: JOB_SOURCES[index].label,
          value: JOB_SOURCES[index].value,
          createdBy: mockNewUser.id,
        });
      });
    });

    it("should include createdBy field in all job sources", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      const jobSourcesCall = (prisma.jobSource.createMany as any).mock
        .calls[0][0];
      jobSourcesCall.data.forEach((source: any) => {
        expect(source).toHaveProperty("createdBy");
        expect(source.createdBy).toBe(mockNewUser.id);
      });
    });

    it("should create job statuses for new user", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      expect(prisma.jobStatus.upsert).toHaveBeenCalledTimes(
        JOB_STATUSES.length,
      );
      JOB_STATUSES.forEach((status) => {
        expect(prisma.jobStatus.upsert).toHaveBeenCalledWith({
          where: { value: status.value },
          update: {},
          create: status,
        });
      });
    });

    it("should upsert all job statuses with correct data", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      JOB_STATUSES.forEach((status, index) => {
        const callArgs = (prisma.jobStatus.upsert as any).mock.calls[
          index
        ][0];
        expect(callArgs.where.value).toBe(status.value);
        expect(callArgs.update).toEqual({});
        expect(callArgs.create).toEqual(status);
      });
    });

    it("should create job sources before job statuses", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      const jobSourcesCallOrder = (prisma.jobSource.createMany as any)
        .mock.invocationCallOrder[0];
      const jobStatusCallOrder = (prisma.jobStatus.upsert as any).mock
        .invocationCallOrder[0];

      expect(jobSourcesCallOrder).toBeLessThan(jobStatusCallOrder);
    });

    it("should not create job sources if user creation fails", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockRejectedValue(
        new Error("Database error"),
      );

      await expect(signup(validSignupData)).rejects.toThrow("Database error");

      expect(prisma.jobSource.createMany).not.toHaveBeenCalled();
      expect(prisma.jobStatus.upsert).not.toHaveBeenCalled();
    });

    it("should handle job source creation error", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockRejectedValue(
        new Error("Failed to create job sources"),
      );

      await expect(signup(validSignupData)).rejects.toThrow(
        "Failed to create job sources",
      );

      expect(prisma.jobStatus.upsert).not.toHaveBeenCalled();
    });

    it("should handle job status creation error", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockRejectedValue(
        new Error("Failed to create job status"),
      );

      await expect(signup(validSignupData)).rejects.toThrow(
        "Failed to create job status",
      );
    });

    it("should hash password with correct salt rounds", async () => {
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (bcrypt.hash as any).mockResolvedValue("hashed_password_123");
      (prisma.user.create as any).mockResolvedValue(mockNewUser);
      (prisma.jobSource.createMany as any).mockResolvedValue(undefined);
      (prisma.jobStatus.upsert as any).mockResolvedValue(undefined);

      await signup(validSignupData);

      expect(bcrypt.hash).toHaveBeenCalledWith(validSignupData.password, 10);
    });

    it("should return error if email is missing", async () => {
      const invalidData = {
        name: "John Doe",
        email: "",
        password: "correct horse battery",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
    });

    it("should return error if password is missing", async () => {
      const invalidData = {
        name: "John Doe",
        email: "john@example.com",
        password: "",
      };

      const result = await signup(invalidData);

      expect(result).toEqual({ error: "Invalid form data." });
    });
  });

  describe("authenticate", () => {
    const mockFormData = new FormData();
    mockFormData.set("email", "john@example.com");
    mockFormData.set("password", "correct horse battery");

    it("should return null on successful authentication", async () => {
      (signIn as any).mockResolvedValue(undefined);

      const result = await authenticate("", mockFormData);

      expect(result).toBeNull();
      expect(delay).toHaveBeenCalledWith(1000);
      expect(signIn).toHaveBeenCalledWith("credentials", {
        email: "john@example.com",
        password: "correct horse battery",
        redirect: false,
      });
    });

    it("should return error message on invalid credentials", async () => {
      const authError = new AuthError("CredentialsSignin");
      (signIn as any).mockRejectedValue(authError);

      const result = await authenticate("", mockFormData);

      expect(result).toEqual("Invalid credentials.");
      expect(signIn).toHaveBeenCalledWith("credentials", {
        email: "john@example.com",
        password: "correct horse battery",
        redirect: false,
      });
    });

    it("tells the user to wait when sign-in is rate limited", async () => {
      const authError = Object.assign(new AuthError("CredentialsSignin"), {
        code: "rate_limited",
      });
      (signIn as any).mockRejectedValue(authError);

      const result = await authenticate("", mockFormData);

      expect(result).toEqual(
        "Too many failed sign-in attempts. Try again in a few minutes.",
      );
    });

    it("should return generic error message on unknown error", async () => {
      const authError = new AuthError("UnknownError");
      (signIn as any).mockRejectedValue(authError);

      const result = await authenticate("", mockFormData);

      expect(result).toEqual("Something went wrong.");
    });

    it("should call delay before signing in", async () => {
      (signIn as any).mockResolvedValue(undefined);

      await authenticate("", mockFormData);

      expect(delay).toHaveBeenCalledWith(1000);
      expect(signIn).toHaveBeenCalled();
      const delayCallOrder = (delay as any).mock.invocationCallOrder[0];
      const signInCallOrder = (signIn as any).mock.invocationCallOrder[0];
      expect(delayCallOrder).toBeLessThan(signInCallOrder);
    });

    it("should rethrow non-AuthError exceptions", async () => {
      const error = new Error("Database error");
      (signIn as any).mockRejectedValue(error);

      try {
        await authenticate("", mockFormData);
        expect.fail("Should have thrown");
      } catch (err) {
        expect((err as Error).message).toBe("Database error");
      }
    });

    it("should extract form data correctly", async () => {
      (signIn as any).mockResolvedValue(undefined);
      const testFormData = new FormData();
      testFormData.set("email", "test@example.com");
      testFormData.set("password", "testpass123");

      await authenticate("", testFormData);

      expect(signIn).toHaveBeenCalledWith("credentials", {
        email: "test@example.com",
        password: "testpass123",
        redirect: false,
      });
    });
  });
});
