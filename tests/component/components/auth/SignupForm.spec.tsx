import { signup, authenticate } from "@/actions/auth.actions";
import SignupForm from "@/components/auth/SignupForm";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRouter } from "next/navigation";

// Mock the external dependencies
vi.mock("@/actions/auth.actions", () => ({
  signup: vi.fn(),
  authenticate: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

describe("SignupForm Component", () => {
  const mockPush = vi.fn();

  beforeEach(() => {
    (useRouter as any).mockReturnValue({ push: mockPush });
    render(<SignupForm />);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("renders the SignupForm component correctly", () => {
    expect(screen.getByLabelText("Full Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create an account/i }),
    ).toBeInTheDocument();
  });

  it("should display invalid name error when name is too short", async () => {
    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "A" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Name must be at least 2 characters."),
      ).toBeInTheDocument();
    });
  });

  it("should display invalid email error when email format is incorrect", async () => {
    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "invalid-email" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Please enter a valid email."),
      ).toBeInTheDocument();
    });
  });

  // z.email() checks format before .min(3), so a short email gets the format
  // message (accepted 2026-11-09).
  it("shows the format error for a too-short email", async () => {
    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "a@" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Please enter a valid email."),
      ).toBeInTheDocument();
    });
  });

  it("should display password minimum length error", async () => {
    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "john@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "a".repeat(14) },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Password must be at least 15 characters."),
      ).toBeInTheDocument();
    });
  });

  it("should display error message when signup fails", async () => {
    const errorMessage = "An account with this email already exists.";
    (signup as any).mockResolvedValueOnce({ error: errorMessage });

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "john@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(screen.getByText(errorMessage)).toBeInTheDocument();
    });
    expect(signup).toHaveBeenCalledWith({
      name: "John Doe",
      email: "john@example.com",
      password: "correct horse battery",
    });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("should display error message when authentication fails after signup", async () => {
    const authError = "Something went wrong.";
    (signup as any).mockResolvedValueOnce({ success: true });
    (authenticate as any).mockResolvedValueOnce(authError);

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "john@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(screen.getByText(authError)).toBeInTheDocument();
    });
    expect(signup).toHaveBeenCalledWith({
      name: "John Doe",
      email: "john@example.com",
      password: "correct horse battery",
    });
    expect(authenticate).toHaveBeenCalledWith("", expect.any(FormData));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("submits the form successfully and redirects to dashboard", async () => {
    (signup as any).mockResolvedValueOnce({ success: true });
    (authenticate as any).mockResolvedValueOnce(null);

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "John Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "john@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create an account/i }));

    await waitFor(() => {
      expect(signup).toHaveBeenCalledWith({
        name: "John Doe",
        email: "john@example.com",
        password: "correct horse battery",
      });
      expect(authenticate).toHaveBeenCalledWith("", expect.any(FormData));
      expect(mockPush).toHaveBeenCalledWith("/dashboard/start");
    });
  });
});
