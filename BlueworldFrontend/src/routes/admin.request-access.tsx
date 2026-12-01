import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { User, Mail, Lock, ShieldCheck, Eye, EyeOff } from "lucide-react";
import { apiFetch, ENDPOINTS, ApiError, fetchWithFallback } from "@/lib/api";
import type { MediaAsset } from "@/lib/types";
import { cn } from "@/lib/utils";
import { authInputClass, authInputStyle, authInputFocusStyle, authInputBlurStyle, authButtonClass } from "@/components/site/auth-ui";

export const Route = createFileRoute("/admin/request-access")({
  head: () => ({
    meta: [
      { title: "Request CMS Access | Blueworld Cosmetics" },
      { name: "description", content: "Request editor or viewer access to the Blueworld Cosmetics CMS." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RequestAccessPage,
});

type RequestedRole = "editor" | "sales" | "hr" | "viewer";
const SLIDE_DURATION = 5000;
/** Same rules as the server (app/core/access_guard.py), shown so people fix it before pressing Submit. */
function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Include at least one letter and one number.";
  const local = (email.split("@")[0] ?? "").toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return "Your password should not contain your email name.";
  return null;
}

const FALLBACK_GRADIENT = "linear-gradient(135deg, hsl(var(--primary-deep)) 0%, hsl(var(--primary)) 100%)";

function RequestAccessPage() {
  const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [requestedRole, setRequestedRole] = useState<RequestedRole>("viewer");
  const [busy, setBusy] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot: hidden from people, bots fill it in
  const [blocked, setBlocked] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [currentBg, setCurrentBg] = useState(0);
  const [bgImages, setBgImages] = useState<string[]>([]);

  useEffect(() => {
    void (async () => {
      const assets = await fetchWithFallback<MediaAsset[]>(ENDPOINTS.media, []);
      const tagged = assets.filter((a) => a.usedOn?.toLowerCase().includes("admin login"));
      const pool = (tagged.length > 0 ? tagged : assets).slice(0, 4).map((a) => a.url);
      setBgImages(pool);
    })();
  }, []);

  useEffect(() => {
    if (bgImages.length < 2) return;
    const timer = setInterval(() => setCurrentBg((p) => (p + 1) % bgImages.length), SLIDE_DURATION);
    return () => clearInterval(timer);
  }, [bgImages.length]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return; // a double tap must not count as two requests
    const problem = passwordProblem(password, email);
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await apiFetch(ENDPOINTS.requestAccess, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password, fullName: fullName.trim(), requestedRole, website }),
      });
      setSubmitted(true);
      toast.success("Request submitted, an admin will review it.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        // Each email may ask twice per 24 hours; the server says so in plain words.
        const said = (error.detail as { detail?: unknown } | null)?.detail;
        const message = typeof said === "string" && said ? said : "Too many requests from this device. Please try again later.";
        setBlocked(message);
        toast.error(message);
      } else if (error instanceof ApiError && error.status === 422) {
        const items = (error.detail as { detail?: { msg?: string }[] } | null)?.detail;
        const msg = Array.isArray(items) ? items[0]?.msg?.replace(/^Value error, /, "") : undefined;
        toast.error(msg || "Please check your details and try again.");
      } else {
        toast.error("Could not submit request. Try again shortly.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-8">
      <div className="absolute inset-0 z-0" style={{ background: FALLBACK_GRADIENT }}>
        {bgImages.length > 0 && (
          <AnimatePresence mode="sync">
            <motion.div
              key={currentBg}
              className="absolute inset-0"
              initial={{ opacity: 0, scale: 1.04 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 1.4, ease: "easeInOut" }}
              style={{
                backgroundImage: `url(${bgImages[currentBg]})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "saturate(1.2) contrast(1.08) brightness(1.02)",
              }}
            />
          </AnimatePresence>
        )}

        <motion.div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.14) 45%, rgba(255,255,255,0.05) 55%, transparent 70%)",
          }}
          animate={{ backgroundPositionX: ["-40%", "140%"] }}
          transition={{ duration: 6, repeat: Infinity, repeatDelay: 3, ease: "easeInOut" }}
        />

        <div
          className="absolute inset-0"
          style={{
            background: "linear-gradient(to right, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.60) 50%, rgba(0,0,0,0.80) 100%)",
          }}
        />
        <div
          className="absolute inset-0"
          style={{ background: "radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.55) 100%)" }}
        />
      </div>

      {bgImages.length > 1 && (
        <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 gap-2">
          {bgImages.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentBg(i)}
              className="rounded-full transition-all duration-300"
              style={{
                width: i === currentBg ? "24px" : "8px",
                height: "8px",
                background: i === currentBg ? "hsl(var(--primary))" : "rgba(255,255,255,0.35)",
              }}
            />
          ))}
        </div>
      )}

      <motion.div
        className="absolute bottom-10 left-8 z-10 hidden md:block"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.8, duration: 0.7 }}
      >
        <p className="text-xs font-semibold uppercase tracking-widest text-white/30">
          © {new Date().getFullYear()} Blueworld Cosmetics
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, x: 40 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.7, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md md:ml-auto md:mr-16 lg:mr-24"
      >
        <motion.div
          style={{
            background: "rgba(255, 255, 255, 0.07)",
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
            border: "1px solid rgba(255,255,255,0.15)",
            borderRadius: "1.25rem",
            boxShadow: "0 25px 60px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.12)",
          }}
          className="p-6 sm:p-10"
        >
          {submitted ? (
            <div className="py-4 text-center">
              <ShieldCheck className="mx-auto h-10 w-10 text-accent" />
              <h1 className="mt-4 text-2xl font-bold text-white">Request sent</h1>
              <p className="mt-3 text-sm leading-relaxed text-white/60">
                Your access request is pending review. You'll be able to sign in once an admin approves it. If this email
                already has an account, just sign in instead.
              </p>
              <Link to="/admin/login" className={`mt-6 inline-block ${authButtonClass}`.replace("w-full", "px-8")}>
                Back to sign in
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-8 text-center">
                <h1 className="mb-1 text-2xl font-bold text-white">Request CMS Access</h1>
                <p className="text-sm text-white/60">
                  Choose the access you need, an admin must approve it before you can sign in.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" autoComplete="on">
                {/* Honeypot: invisible and unreachable for people; a bot that fills it is quietly ignored. */}
                <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                  <label htmlFor="website">Website</label>
                  <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
                </div>
                {blocked && (
                  <p role="alert" className="rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm text-white">
                    {blocked}
                  </p>
                )}
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "rgba(255,255,255,0.4)" }} />
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                    name="name"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={120}
                    className={authInputClass}
                    style={authInputStyle}
                    onFocus={(e) => Object.assign(e.currentTarget.style, authInputFocusStyle)}
                    onBlur={(e) => Object.assign(e.currentTarget.style, authInputBlurStyle)}
                  />
                </div>

                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "rgba(255,255,255,0.4)" }} />
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setBlocked(null);
                    }}
                    placeholder="Email address"
                    required
                    className={authInputClass}
                    style={authInputStyle}
                    onFocus={(e) => Object.assign(e.currentTarget.style, authInputFocusStyle)}
                    onBlur={(e) => Object.assign(e.currentTarget.style, authInputBlurStyle)}
                  />
                </div>

                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "rgba(255,255,255,0.4)" }} />
                                    <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    required
                    name="new-password"
                    autoComplete="new-password"
                    minLength={10}
                    maxLength={128}
                    // pr-10 instead of authInputClass's default pr-4, makes room
                    // for the eye-toggle button without it overlapping the text.
                    className={cn(authInputClass, "pr-10")}
                    style={authInputStyle}
                    onFocus={(e) => Object.assign(e.currentTarget.style, authInputFocusStyle)}
                    onBlur={(e) => Object.assign(e.currentTarget.style, authInputBlurStyle)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    tabIndex={-1}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/40 transition-colors hover:text-white/80"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <p className="-mt-2 text-xs text-white/50">At least 10 characters, with a letter and a number.</p>

                <div>
                  <label htmlFor="requestedRole" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/50">
                    Requested role
                  </label>
                  <select
                    id="requestedRole"
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value as RequestedRole)}
                    className="w-full rounded-xl border-2 px-4 py-3 text-sm text-white outline-none"
                    style={{ background: "rgba(255,255,255,0.08)", borderColor: "rgba(255,255,255,0.3)" }}
                  >
                    <option value="viewer" className="text-primary-deep">Viewer, read-only access</option>
                    <option value="sales" className="text-primary-deep">Sales, inbox, blog posts and products</option>
                    <option value="hr" className="text-primary-deep">HR, jobs (create and edit)</option>
                    <option value="editor" className="text-primary-deep">Editor, can create and edit content</option>
                  </select>
                </div>

                <button type="submit" disabled={busy || !!blocked} className={authButtonClass}>
                  {busy ? "Submitting…" : "Submit Request"}
                </button>
              </form>

              <p className="mt-6 text-center text-xs text-white/50">
                Already approved?{" "}
                <Link to="/admin/login" className="font-semibold text-white">
                  Back to sign in
                </Link>
              </p>
            </>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
}