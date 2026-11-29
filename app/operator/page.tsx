import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import { operatorConfig, operatorCookie, validOperatorToken } from "@/lib/operator/auth";
import { publicDemoEnabled } from "@/lib/public-demo/mode";

export default async function OperatorPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!publicDemoEnabled() || !operatorConfig()) notFound();
  const signedIn = validOperatorToken((await cookies()).get(operatorCookie)?.value);
  const invalid = (await searchParams).error === "invalid";
  return <main id="main" tabIndex={-1} className="shell page">
    <section className="panel section">
      <h1>Operator access</h1>
      {signedIn ? <>
        <Link className="button primary" href="/scan">Open scanner</Link>
        <Link href="/reports">View private reports</Link>
        <form method="post" action="/api/operator/logout"><button className="button secondary" type="submit">Sign out</button></form>
      </> : <form method="post" action="/api/operator/login" className="edit-form">
        {invalid && <p role="alert" className="error">Incorrect operator secret.</p>}
        <label>Operator secret<input type="password" name="secret" autoComplete="current-password" maxLength={512} required /></label>
        <button className="button primary" type="submit">Sign in</button>
      </form>}
    </section>
  </main>;
}
