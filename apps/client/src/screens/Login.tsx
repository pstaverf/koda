import { isTwoFactorChallenge, loginInput, type OAuthProviders } from "@koda/shared/auth";
import { Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { fetchOAuthProviders, googleSignInUrl, login, loginTwoFactor } from "../api/auth.js";
import { ApiError } from "../api/http.js";
import { Field } from "../components/Field.js";
import { GlassButton } from "../components/GlassButton.js";
import { GlassInput } from "../components/GlassInput.js";
import { GlassPanel } from "../components/GlassPanel.js";
import { KodaLogo } from "../components/KodaLogo.js";
import { PasswordField } from "../components/PasswordField.js";
import { Turnstile } from "../components/Turnstile.js";
import { paths } from "../routes.js";
import { asErrorCode, errorText, strings, type ClientErrorCode } from "../strings.js";
import { useSessionStore } from "../store/session.js";
import { toast } from "../store/toasts.js";

type LoginForm = {
  email: string;
  password: string;
};

type RedirectState = {
  from?: string;
};

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.09A12 12 0 0 0 12 24Z"
    />
    <path fill="#FBBC05" d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l4.01-3.09Z" />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4.01 3.09C6.23 6.86 8.88 4.75 12 4.75Z"
    />
  </svg>
);

const TelegramLoginWidget = ({ botUsername, state }: { botUsername: string; state: string }) => {
  useEffect(() => {
    const container = document.getElementById("koda-telegram-login");
    if (container === null) {
      return;
    }
    container.innerHTML = "";
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-radius", "14");
    script.setAttribute("data-request-access", "write");
    script.setAttribute(
      "data-auth-url",
      `${window.location.origin}/api/v1/auth/oauth/telegram/callback?state=${encodeURIComponent(state)}`
    );
    container.appendChild(script);
    return () => {
      container.innerHTML = "";
    };
  }, [botUsername, state]);
  return <div id="koda-telegram-login" className="telegram-login" />;
};

export const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [providers, setProviders] = useState<OAuthProviders | null>(null);
  const { register, handleSubmit, setError, formState } = useForm<LoginForm>({
    mode: "onSubmit",
    defaultValues: { email: "", password: "" }
  });

  useEffect(() => {
    let active = true;
    fetchOAuthProviders()
      .then((value) => {
        if (active) {
          setProviders(value);
        }
      })
      .catch(() => {
        if (active) {
          setProviders(null);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const goNext = (): void => {
    const user = useSessionStore.getState().user;
    if (user !== null && user.displayName === null) {
      navigate(paths.registerPhoto, { replace: true });
      return;
    }
    const state = location.state as RedirectState | null;
    const target = typeof state?.from === "string" && state.from.startsWith("/") ? state.from : paths.chats;
    navigate(target, { replace: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    const parsed = loginInput.safeParse({
      email: values.email,
      password: values.password,
      ...(turnstileToken === null ? {} : { turnstileToken })
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue !== undefined && issue.path[0] === "email") {
        setError("email", { type: "validate", message: issue.message });
        return;
      }
      if (issue !== undefined && issue.path[0] === "password") {
        setError("password", { type: "validate", message: issue.message });
        return;
      }
      toast.error(errorText("VALIDATION_FAILED"));
      return;
    }
    try {
      const result = await login(parsed.data);
      if (isTwoFactorChallenge(result)) {
        setChallenge(result.ticket);
        setCode("");
        return;
      }
      useSessionStore.getState().setSession(result.accessToken, result.user);
      toast.success(strings.login.welcome);
      goNext();
    } catch (failure) {
      const failureCode: ClientErrorCode = failure instanceof ApiError ? failure.code : "NETWORK_ERROR";
      if (failureCode === "CAPTCHA_REQUIRED") {
        setCaptchaRequired(true);
        setTurnstileToken(null);
        setTurnstileKey((value) => value + 1);
        toast.info(strings.login.captchaNeeded);
        return;
      }
      if (failureCode === "TURNSTILE_FAILED") {
        setTurnstileToken(null);
        setTurnstileKey((value) => value + 1);
      }
      toast.error(errorText(failureCode));
    }
  });

  const submitCode = async (): Promise<void> => {
    if (challenge === null || code.length !== 6 || verifying) {
      return;
    }
    setVerifying(true);
    try {
      await loginTwoFactor(challenge, code);
      toast.success(strings.login.welcome);
      goNext();
    } catch (failure) {
      toast.error(errorText(failure instanceof ApiError ? failure.code : "NETWORK_ERROR"));
      setCode("");
    } finally {
      setVerifying(false);
    }
  };

  const emailError = asErrorCode(formState.errors.email?.message);
  const passwordError = asErrorCode(formState.errors.password?.message);

  return (
    <div className="screen-center">
      <GlassPanel variant="strong" className="register-card">
        <header className="register-head">
          <KodaLogo size={44} withWordmark />
          <p className="text-secondary">{strings.login.subtitle}</p>
        </header>
        {challenge === null ? (
          <form className="register-form" onSubmit={onSubmit} noValidate>
            <div className="register-title">
              <h1 className="title-3">{strings.login.title}</h1>
            </div>
            <Field label={strings.login.emailLabel} htmlFor="login-email" error={emailError}>
              <GlassInput
                id="login-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="name@example.com"
                icon={Mail}
                invalid={emailError !== undefined}
                {...register("email", { required: "FIELD_REQUIRED" })}
              />
            </Field>
            <Field label={strings.login.passwordLabel} htmlFor="login-password" error={passwordError}>
              <PasswordField
                id="login-password"
                autoComplete="current-password"
                invalid={passwordError !== undefined}
                {...register("password", { required: "FIELD_REQUIRED" })}
              />
            </Field>
            {captchaRequired ? (
              <Turnstile action="login" resetKey={turnstileKey} onToken={setTurnstileToken} />
            ) : null}
            <GlassButton
              type="submit"
              variant="primary"
              block
              loading={formState.isSubmitting}
              disabled={captchaRequired && turnstileToken === null}
            >
              {strings.login.submit}
            </GlassButton>

            {providers !== null && (providers.google || providers.telegram.enabled) ? (
              <div className="oauth-block">
                <div className="oauth-divider">
                  <span>{strings.login.or}</span>
                </div>
                {providers.google ? (
                  <a className="oauth-button" href={googleSignInUrl(paths.chats)}>
                    <GoogleMark />
                    {strings.login.google}
                  </a>
                ) : null}
                {providers.telegram.enabled && providers.telegram.botUsername !== null && providers.telegram.state !== null ? (
                  <TelegramLoginWidget botUsername={providers.telegram.botUsername} state={providers.telegram.state} />
                ) : null}
              </div>
            ) : null}

            <div className="login-alt">
              <Link to={paths.reset}>{strings.login.forgot}</Link>
              <span>
                {strings.login.noAccount} <Link to={paths.register}>{strings.login.register}</Link>
              </span>
            </div>
          </form>
        ) : (
          <div className="register-form">
            <div className="register-title">
              <h1 className="title-3">{strings.twoFactorLogin.title}</h1>
              <p className="text-secondary">{strings.twoFactorLogin.text}</p>
            </div>
            <Field label={strings.settings.codeLabel} htmlFor="login-2fa">
              <GlassInput
                id="login-2fa"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void submitCode();
                  }
                }}
              />
            </Field>
            <GlassButton
              variant="primary"
              block
              loading={verifying}
              disabled={code.length !== 6}
              onClick={() => void submitCode()}
            >
              {strings.twoFactorLogin.submit}
            </GlassButton>
            <div className="login-alt">
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  setChallenge(null);
                  setCode("");
                }}
              >
                {strings.twoFactorLogin.back}
              </button>
            </div>
          </div>
        )}
      </GlassPanel>
    </div>
  );
};
