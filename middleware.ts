import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

let cachedTokenSource: string | null = null;
let cachedTokenPromise: Promise<string> | null = null;

function getExpectedToken(): Promise<string> {
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD || "admin";
  const message = `${username}:${password}`;

  if (cachedTokenSource === message && cachedTokenPromise) {
    return cachedTokenPromise;
  }

  cachedTokenSource = message;
  cachedTokenPromise = (async () => {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  })();
  return cachedTokenPromise;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Paths that do not require cookie-based admin authentication.
  // /api/worker/* authenticates independently with short-lived Worker Credentials.
  // Public icons and Web App Manifest must remain accessible before login and for
  // cookieless iOS Safari / SpringBoard Home Screen icon fetches.
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/worker") ||
    pathname === "/login" ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.webmanifest" ||
    pathname.startsWith("/icon") ||
    pathname.startsWith("/apple-icon") ||
    pathname.startsWith("/apple-touch-icon")
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get("auth_token")?.value;
  const expectedToken = await getExpectedToken();

  // Validate the token value against the expected SHA-256 hash
  if (!token || token !== expectedToken) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", request.url);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete("auth_token");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static asset prefixes.
     * Public icon/manifest paths and /api/worker are explicitly bypassed above.
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
