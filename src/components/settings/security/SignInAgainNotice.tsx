import Link from "next/link";

// The change committed but this browser's session was cleared
export default function SignInAgainNotice({ message }: { message: string }) {
  return (
    <p className="text-sm" role="status">
      {message}{" "}
      <Link href="/signin" className="font-medium underline">
        Sign in
      </Link>
    </p>
  );
}
