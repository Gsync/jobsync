import { render, screen } from "@testing-library/react";
import AuthCard from "@/components/auth/AuthCard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/components/auth/SigninForm", () => ({
  default: () => <div>signin form</div>,
}));

vi.mock("@/components/auth/SignupForm", () => ({
  default: () => <div>signup form</div>,
}));

describe("AuthCard", () => {
  it("shows the Create Account tab when registration is open", () => {
    render(<AuthCard mode="signin" registrationOpen />);

    expect(
      screen.getByRole("button", { name: "Create Account" }),
    ).toBeInTheDocument();
  });

  it("AuthCard hides Create Account when registration is closed", () => {
    render(<AuthCard mode="signin" registrationOpen={false} />);

    expect(
      screen.queryByRole("button", { name: "Create Account" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign In" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("signin form")).toBeInTheDocument();
  });
});
