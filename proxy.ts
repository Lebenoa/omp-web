import { NextResponse, type NextRequest } from "next/server";
import {
  isApiRequestAllowed,
  isApiRequestHostAllowed,
} from "@/lib/request-security";
import { authorizeWebRequest } from "@/lib/web-auth";
import { isPairTokenValid } from "@/lib/pair-auth";

/**
 * The password-recovery surface, and the only thing that answers without
 * credentials. It cannot hand out access on its own: the recovery code it mints
 * is printed on the server's console, never returned over HTTP.
 */
const RECOVERY_PAGE = "/recover";
const RECOVERY_API = "/api/web-access/recovery";
/** The QR-pairing surface: reachable without credentials, approves nothing by itself. */
const PAIR_PAGE_PREFIX = "/pair/";
const PAIR_PHONE_API_PREFIX = "/api/pair/phone/";

const AUTHENTICATE_HEADERS = {
  "Cache-Control": "no-store",
  "WWW-Authenticate": 'Basic realm="omp-web", charset="UTF-8"',
};

function unauthorizedPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>omp-web · authentication required</title>
<style>
  :root { color-scheme: dark light; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #14161a; color: #e6e8ea;
         font: 15px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  main { max-width: 34rem; padding: 2rem; }
  h1 { font-size: 1.1rem; margin: 0 0 1rem; }
  p { margin: 0 0 0.85rem; color: #a8adb4; }
  code { color: #e6e8ea; }
  a { color: #7aa2f7; }
</style>
</head>
<body>
<main>
  <h1>Authentication required</h1>
  <p>omp-web is locked. Reload the page and sign in with the username <code>omp</code> and your password.</p>
  <p>Forgot it? <a href="${RECOVERY_PAGE}">Recover access</a> — you will need to read a one-time code off the console
     of the machine running omp-web.</p>
</main>
</body>
</html>
`;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApiRequest = pathname === "/api" || pathname.startsWith("/api/");
  // Public share links must open in any browser: keep the DNS-rebinding host
  // gate, but skip the cross-site origin check and password auth — the
  // unguessable token + expiry are the access control.
  const isShareRoute = /^\/api\/share\/[0-9a-f]{24}$/.test(pathname);
  const isTrustedRequest = isApiRequest
    ? (isShareRoute ? isApiRequestHostAllowed(request) : isApiRequestAllowed(request))
    : isApiRequestHostAllowed(request);

  if (!isTrustedRequest) {
    if (!isApiRequest) {
      return new NextResponse("Untrusted request", { status: 403 });
    }
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }

  // Share pages skip authentication like the recovery paths do; the token
  // check in the route itself is the only authority. The pair page and its
  // phone poll ride the same exemption: the page can never approve itself,
  // approval happens on the authenticated desktop.
  const isPairSurface = pathname.startsWith(PAIR_PAGE_PREFIX) || pathname.startsWith(PAIR_PHONE_API_PREFIX);
  if (pathname === RECOVERY_PAGE || pathname === RECOVERY_API || isShareRoute || isPairSurface) {
    return NextResponse.next();
  }

  // A scanned device token is as good as the password — that is what pairing
  // minted. Anything else continues to the password check.
  if (isPairTokenValid(request.cookies.get("omp_pair")?.value)) {
    return NextResponse.next();
  }

  const decision = authorizeWebRequest(request.headers.get("authorization"));

  if (decision === "unavailable") {
    const message = "Password access is enabled but the omp-web credential file could not be read."
      + " Run `omp-web --reset-password` on the server to set a new password.";
    return isApiRequest
      ? NextResponse.json({ error: message }, { status: 503, headers: { "Cache-Control": "no-store" } })
      : new NextResponse(message, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  if (decision === "unauthorized") {
    return isApiRequest
      ? NextResponse.json(
        { error: "Authentication required", recoveryPath: RECOVERY_PAGE },
        { status: 401, headers: AUTHENTICATE_HEADERS },
      )
      : new NextResponse(unauthorizedPage(), {
        status: 401,
        headers: { ...AUTHENTICATE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
      });
  }

  return NextResponse.next();
}

export const config = { matcher: ["/", "/recover", "/api/:path*"] };
