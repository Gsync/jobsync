import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "./auth.config";
import { isDemoMode } from "./lib/demo/mode";

const { auth } = NextAuth(authConfig);

// The demo has no login; its gate decides which paths are reachable
export const proxy = isDemoMode()
  ? () => NextResponse.next()
  : auth;

export const config = {
  // https://nextjs.org/docs/app/api-reference/file-conventions/proxy#matcher
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/api/((?!auth|mcp|v1).*)",
  ],
};
