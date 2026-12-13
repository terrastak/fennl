import { isActing } from "./acting/acting";
import { useEffect, type ComponentType } from "react";
import { useAccountSchemeSync } from "./appearance/accountScheme";
import { CategoriesPage } from "./categories/CategoriesPage";
import { CookMode } from "./cook/CookMode";
import { printBack, recipesToPrint } from "./print/booklet";
import { PrintPage } from "./print/PrintPage";
import { AuthLayout } from "./auth/AuthLayout";
import { ChangePasswordScreen } from "./auth/ChangePasswordScreen";
import { CheckEmailPage } from "./auth/CheckEmailPage";
import { TakeoverScreen } from "./devices/TakeoverScreen";
import { useDeviceGate } from "./devices/useDeviceGate";
import { useAppSession } from "./auth/offlineSession";
import { EmailConfirmedPage } from "./auth/EmailConfirmedPage";
import { ForgotPasswordPage } from "./auth/ForgotPasswordPage";
import { ResetPasswordPage } from "./auth/ResetPasswordPage";
import { SignInPage } from "./auth/SignInPage";
import { SignUpPage } from "./auth/SignUpPage";
import { forgetDeletion } from "./auth/deletionNotice";
import { SuspendedPage } from "./account/SuspendedPage";
import { VerifyEmailChangePage } from "./auth/VerifyEmailChangePage";
import { afterSignIn, navigate, queryParam, usePath } from "./navigation";
import { FeedbackPage } from "./pages/FeedbackPage";
import { ConnectExtensionPage } from "./extension/ConnectExtensionPage";
import { ExtensionRemovedPage } from "./extension/ExtensionRemovedPage";
import { EXTENSION_REMOVED_PATH } from "../shared/extension";
import { ImportPage } from "./import/ImportPage";
import { JoinPage } from "./family/JoinPage";
import { PRIVACY_PATH, TERMS_PATH } from "./legal/legal";
import { PrivacyPage } from "./legal/PrivacyPage";
import { TermsPage } from "./legal/TermsPage";
import { pendingJoin, refreshFamilyCache } from "./family/family";
import { ReviewPage } from "./import/ReviewPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RecipesPage } from "./pages/RecipesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { partPath, SETTINGS_PARTS } from "./pages/settingsParts";
import { DraftsPage } from "./recipes/DraftsPage";
import { DuplicatesPage } from "./recipes/DuplicatesPage";
import { RecipeEditor } from "./recipes/RecipeEditor";
import { RecipePage } from "./recipes/RecipePage";
import { TrashPage } from "./recipes/TrashPage";
import { AppShell } from "./shell/AppShell";
import { syncClientFor } from "./sync/useSync";

type Route = { title: string; Page: ComponentType };

/** Pages inside the app. They need a signed-in account. */
const ROUTES: Record<string, Route> = {
  "/": { title: "Recipes", Page: RecipesPage },
  "/categories": { title: "Categories", Page: CategoriesPage },
  "/import": { title: "Import", Page: ImportPage },
  "/trash": { title: "Trash", Page: TrashPage },
  "/drafts": { title: "Drafts", Page: DraftsPage },
  "/duplicates": { title: "Find duplicates", Page: DuplicatesPage },
  "/settings": { title: "Settings", Page: SettingsPage },
  // Settings' parts, each at its own address (U37), the Account page's things among them.
  ...Object.fromEntries(
    SETTINGS_PARTS.map((part) => [partPath(part.key), { title: part.title, Page: SettingsPage }]),
  ),
  "/feedback": { title: "Send feedback", Page: FeedbackPage },
  "/connect-extension": { title: "Connect the extension", Page: ConnectExtensionPage },
};

/** Account screens, open to everyone. */
const ACCOUNT_ROUTES: Record<string, Route> = {
  "/sign-in": { title: "Sign in", Page: SignInPage },
  "/sign-up": { title: "Create your account", Page: SignUpPage },
  "/check-email": { title: "Check your email", Page: CheckEmailPage },
  "/email-confirmed": { title: "Email verified", Page: EmailConfirmedPage },
  "/verify-email-change": { title: "Verify your new email", Page: VerifyEmailChangePage },
  "/forgot-password": { title: "Reset your password", Page: ForgotPasswordPage },
  "/reset-password": { title: "Choose a new password", Page: ResetPasswordPage },
  // The privacy policy and terms (H2): open to everyone, signed in or not.
  [PRIVACY_PATH]: { title: "Privacy policy", Page: PrivacyPage },
  [TERMS_PATH]: { title: "Terms of service", Page: TermsPage },
  // Opened by the browser when Fennl's button is removed (U60), signed in or not.
  [EXTENSION_REMOVED_PATH]: { title: "Fennl’s extension was removed", Page: ExtensionRemovedPage },
};

/** Reading pages: a wider card. */
const WIDE = new Set([PRIVACY_PATH, TERMS_PATH]);

/** Screens a signed-in person has no reason to see. */
const SIGNED_OUT_ONLY = new Set(["/sign-in", "/sign-up"]);

const NOT_FOUND: Route = { title: "Page not found", Page: NotFoundPage };

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

export function App() {
  const path = usePath().replace(/\/+$/, "") || "/";
  // With no connection, the last signed-in person, so the app can open offline (phase C4b).
  const { data: session, isPending, refetch } = useAppSession();
  useAccountSchemeSync();
  // Every app start registers this browser; over the plan's device limit, the takeover screen
  // shows instead of the app (phase B6).
  // An admin acting as someone (phase C12) doesn't choose their password for them.
  const mustChangePassword = Boolean(session?.user.mustChangePassword) && !isActing(session);
  const { gate, takeOver } = useDeviceGate(mustChangePassword ? undefined : session?.session.id);
  // Signed in (with Google or Apple too): an account waiting to be deleted was kept (H2 part 2).
  useEffect(() => {
    if (session) forgetDeletion();
  }, [session]);

  // A family invite (G1): shown signed in or not, as the account pages are.
  const joining = /^\/join\/([A-Za-z0-9_-]{8,100})$/.exec(path);
  if (joining?.[1]) {
    return (
      <AuthLayout path={path} title="Join a family">
        <JoinPage token={joining[1]} />
      </AuthLayout>
    );
  }

  const accountRoute = ACCOUNT_ROUTES[path];
  if (accountRoute) {
    if (session && SIGNED_OUT_ONLY.has(path)) return <Redirect to={afterSignIn()} />;
    const { title, Page } = accountRoute;
    return (
      <AuthLayout path={path} title={title} wide={WIDE.has(path)}>
        <Page />
      </AuthLayout>
    );
  }

  if (isPending) {
    return (
      <p role="status" className="visually-hidden">
        Loading Fennl…
      </p>
    );
  }
  if (!session) {
    // Keep an error from an email link (for example ?error=invalid_token) so sign-in can explain it.
    const error = new URLSearchParams(window.location.search).get("error");
    // Back to this page once signed in (the extension's connect page, a link from an email).
    const here = `${path}${window.location.search}`;
    const next = !error && path !== "/" ? `?next=${encodeURIComponent(here)}` : "";
    return (
      <Redirect to={error ? `/sign-in?error=${encodeURIComponent(error)}` : `/sign-in${next}`} />
    );
  }
  if (mustChangePassword) {
    return (
      <AuthLayout path={path} title="Choose a new password">
        <ChangePasswordScreen onChanged={() => void refetch()} />
      </AuthLayout>
    );
  }
  // Suspended by an admin (H2 part 3): only this page, and downloading their recipes unless
  // that was refused too. An admin acting as them still sees the app.
  if (session.user.suspendedAt && !isActing(session)) {
    return (
      <AuthLayout path={path} title="Your account is suspended">
        <SuspendedPage
          message={session.user.suspensionMessage ?? null}
          canDownload={!session.user.suspensionBlocksExport}
        />
      </AuthLayout>
    );
  }
  if (gate.kind === "over_limit") {
    return (
      <AuthLayout
        path={path}
        title={gate.max === 1 ? "Use Fennl on this device?" : "Choose a device to sign out"}
      >
        <TakeoverScreen max={gate.max} devices={gate.devices} takeOver={takeOver} />
      </AuthLayout>
    );
  }
  if (gate.kind !== "ok") {
    return (
      <p role="status" className="visually-hidden">
        Loading Fennl…
      </p>
    );
  }

  // Back to a family invite opened before signing in (G1), once they're in.
  const pending = path === "/" ? pendingJoin() : null;
  if (pending) return <Redirect to={`/join/${pending}`} />;

  // Keep this browser's copy of the recipe box in step with the account (phase C4). Starts
  // once per account; the same client is returned on every render.
  syncClientFor(session.user.id, isActing(session));
  refreshFamilyCache(session.user.id);

  // A recipe's page: /recipes/<its ID> (phase C5), and its editor: /recipes/<its ID>/edit,
  // with ?new for a recipe that doesn't exist yet (phase C6).
  // Cook mode (phase F5): /recipes/<its ID>/cook, the whole screen, without the app's frame.
  const cook = /^\/recipes\/([0-9a-f-]{36})\/cook$/i.exec(path);
  if (cook?.[1]) return <CookMode id={cook[1]} />;
  // Printing (phase F6), also without the app's frame: one recipe, or several handed over by the
  // recipe list.
  const print = /^\/recipes\/([0-9a-f-]{36})\/print$/i.exec(path);
  if (print?.[1]) return <PrintPage ids={[print[1]]} back={`/recipes/${print[1]}`} />;
  if (path === "/print") return <PrintPage ids={recipesToPrint()} back={printBack("/")} />;
  const recipe = /^\/recipes\/([0-9a-f-]{36})(\/edit)?$/i.exec(path);
  if (recipe?.[1]) {
    return (
      <AppShell path={path} title={recipe[2] ? "Edit recipe" : "Recipe"}>
        {recipe[2] ? (
          <RecipeEditor id={recipe[1]} isNew={queryParam("new") !== null} />
        ) : (
          <RecipePage id={recipe[1]} />
        )}
      </AppShell>
    );
  }

  // Reviewing an import before it's saved (phase E4): /import/<its draft's ID>.
  const review = /^\/import\/([0-9a-f-]{36})$/i.exec(path);
  if (review?.[1]) {
    return (
      <AppShell path={path} title="Review import">
        <ReviewPage id={review[1]} />
      </AppShell>
    );
  }

  const { title, Page } = ROUTES[path] ?? NOT_FOUND;
  return (
    <AppShell path={path} title={title}>
      <Page />
    </AppShell>
  );
}
