import type { PrivacySettings } from "@koda/shared/privacy";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, CircleCheck, Download, KeyRound, LifeBuoy, Moon, ShieldCheck, Sun, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { fetchNewsChannel } from "../api/chats.js";
import { fetchPushConfig, removePushSubscription, savePushSubscription } from "../api/push.js";
import { fetchPrivacy, updatePrivacy } from "../api/privacy.js";
import { ApiError } from "../api/http.js";
import { logoutAll } from "../api/auth.js";
import { disableTwoFactor, enableTwoFactor, fetchTwoFactorState, startTwoFactorSetup } from "../api/security.js";
import { AdminBadge } from "../components/AdminBadge.js";
import { Avatar } from "../components/Avatar.js";
import { GlassButton } from "../components/GlassButton.js";
import { GlassPanel } from "../components/GlassPanel.js";
import { GlassToggle } from "../components/GlassToggle.js";
import { paths } from "../routes.js";
import { errorText, strings, type ClientErrorCode } from "../strings.js";
import { useAppearanceStore, type ThemePreference } from "../store/appearance.js";
import { usePwaStore } from "../store/pwa.js";
import { useSessionStore } from "../store/session.js";
import { toast } from "../store/toasts.js";

type Audience = "all" | "friends" | "nobody";

const failureCode = (failure: Error): ClientErrorCode => (failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR");

type PushState = "unknown" | "off" | "on" | "blocked" | "unsupported";

const pushSupported = (): boolean =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

const applicationServerKey = (value: string): Uint8Array<ArrayBuffer> => {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = window.atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
};

const themeOptions: { value: ThemePreference; label: string }[] = [
  { value: "system", label: strings.settings.themeSystem },
  { value: "dark", label: strings.settings.themeDark },
  { value: "light", label: strings.settings.themeLight }
];

const audiences = (includeFriends: boolean): { value: Audience; label: string }[] =>
  [
    { value: "all" as const, label: strings.settings.everyone },
    ...(includeFriends ? [{ value: "friends" as const, label: strings.settings.friends }] : []),
    { value: "nobody" as const, label: strings.settings.nobody }
  ];

const Segmented = <T extends string>({
  value,
  options,
  onChange
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) => (
  <div className="segmented" role="group">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        className={["segmented-item", option.value === value ? "is-active" : null].filter(Boolean).join(" ")}
        aria-pressed={option.value === value}
        onClick={() => onChange(option.value)}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const PrivacyRow = ({
  title,
  value,
  options,
  onChange,
  disabled
}: {
  title: string;
  value: Audience;
  options: { value: Audience; label: string }[];
  onChange: (value: Audience) => void;
  disabled: boolean;
}) => (
  <div className="settings-row">
    <span className="settings-row-label">{title}</span>
    <Segmented value={value} options={options} onChange={disabled ? () => undefined : onChange} />
  </div>
);

export const Settings = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useSessionStore((state) => state.user);
  const theme = useAppearanceStore((state) => state.theme);
  const transparency = useAppearanceStore((state) => state.transparency);
  const motion = useAppearanceStore((state) => state.motion);
  const textScale = useAppearanceStore((state) => state.textScale);
  const setTheme = useAppearanceStore((state) => state.setTheme);
  const setTransparency = useAppearanceStore((state) => state.setTransparency);
  const setMotion = useAppearanceStore((state) => state.setMotion);
  const setTextScale = useAppearanceStore((state) => state.setTextScale);
  const installed = usePwaStore((state) => state.installed);
  const installAvailable = usePwaStore((state) => state.installAvailable);
  const offline = usePwaStore((state) => state.offline);
  const install = usePwaStore((state) => state.install);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [pushState, setPushState] = useState<PushState>("unknown");
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) {
      setPushState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setPushState("blocked");
      return;
    }
    void navigator.serviceWorker.ready
      .then(async (worker) => {
        const subscription = await worker.pushManager.getSubscription();
        setPushState(subscription === null ? "off" : "on");
      })
      .catch(() => setPushState("off"));
  }, []);

  const pushConfig = useQuery({ queryKey: ["push-config"], queryFn: fetchPushConfig });
  const privacy = useQuery({ queryKey: ["privacy"], queryFn: fetchPrivacy });
  const news = useQuery({ queryKey: ["news"], queryFn: fetchNewsChannel });
  const twoFactor = useQuery({ queryKey: ["two-factor"], queryFn: fetchTwoFactorState });

  const savePrivacy = useMutation({
    mutationFn: (changes: Partial<PrivacySettings>) => updatePrivacy(changes),
    onSuccess: (settings) => queryClient.setQueryData(["privacy"], settings),
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const setup = useMutation({
    mutationFn: startTwoFactorSetup,
    onSuccess: (result) => {
      setSecret(result.secret);
      setCode("");
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const enable = useMutation({
    mutationFn: (value: string) => enableTwoFactor(value),
    onSuccess: async () => {
      setSecret(null);
      setCode("");
      await queryClient.invalidateQueries({ queryKey: ["two-factor"] });
      toast.success(strings.settings.twoFactorEnabled);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const disable = useMutation({
    mutationFn: (value: string) => disableTwoFactor(value),
    onSuccess: async () => {
      setSecret(null);
      setCode("");
      await queryClient.invalidateQueries({ queryKey: ["two-factor"] });
      toast.success(strings.settings.twoFactorDisabled);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const endAllSessions = async (): Promise<void> => {
    try {
      await logoutAll();
      toast.success(strings.settings.loggedOutAll);
      navigate(paths.login, { replace: true });
    } catch (failure) {
      toast.error(errorText(failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR"));
    }
  };

  const installApp = async (): Promise<void> => {
    const outcome = await install();
    if (outcome === "accepted") {
      toast.success(strings.pwa.installAccepted);
    }
    if (outcome === "dismissed") {
      toast.info(strings.pwa.installDismissed);
    }
  };

  const enablePush = async (): Promise<void> => {
    if (!pushSupported()) {
      setPushState("unsupported");
      return;
    }
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState(permission === "denied" ? "blocked" : "off");
        toast.error(strings.push.denied);
        return;
      }
      const config = pushConfig.data ?? (await fetchPushConfig());
      if (!config.enabled || config.publicKey === null) {
        toast.error(strings.push.unavailable);
        return;
      }
      const worker = await navigator.serviceWorker.ready;
      const existing = await worker.pushManager.getSubscription();
      const subscription =
        existing ??
        (await worker.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(config.publicKey)
        }));
      const json = subscription.toJSON();
      if (json.endpoint === undefined || json.keys?.p256dh === undefined || json.keys.auth === undefined) {
        throw new Error("invalid subscription");
      }
      await savePushSubscription({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth });
      setPushState("on");
      toast.success(strings.push.enabled);
    } catch (failure) {
      toast.error(errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR"));
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async (): Promise<void> => {
    setPushBusy(true);
    try {
      const worker = await navigator.serviceWorker.ready;
      const subscription = await worker.pushManager.getSubscription();
      if (subscription !== null) {
        await removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setPushState("off");
      toast.info(strings.push.disabled);
    } catch (failure) {
      toast.error(errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR"));
    } finally {
      setPushBusy(false);
    }
  };

  const settings = privacy.data;
  const enabled = twoFactor.data?.enabled ?? false;
  const pushReady = pushConfig.data?.enabled === true && pushConfig.data.publicKey !== null;
  const pushHint = pushConfig.isLoading
    ? strings.push.checking
    : pushConfig.isError
      ? strings.push.configUnknown
      : !pushReady
        ? strings.push.notConfigured
        : pushState === "blocked"
          ? strings.push.blocked
          : pushState === "unsupported"
            ? strings.push.unsupported
            : strings.push.hint;

  return (
    <div className="page settings-page">
      <header className="settings-head glass-flat">
        <button type="button" className="icon-button" aria-label={strings.common.back} onClick={() => navigate(-1)}>
          <ArrowLeft size={20} strokeWidth={1.9} />
        </button>
        <div className="settings-head-user">
          <Avatar name={user?.displayName ?? null} publicId={user?.publicId ?? "#KODA"} url={user?.avatarUrl ?? null} size={44} />
          <div>
            <span className="settings-head-name">
              {user?.displayName ?? user?.publicId}
              {user?.isAdmin === true ? <AdminBadge /> : null}
            </span>
            <span className="text-tertiary text-mono">{user?.publicId}</span>
          </div>
        </div>
      </header>
      <h1 className="title-2 settings-title">{strings.settings.title}</h1>

      <GlassPanel className="settings-section">
        <h2 className="title-3">
          <Sun size={18} strokeWidth={1.9} aria-hidden="true" /> {strings.settings.appearance}
        </h2>
        <div className="settings-row">
          <span className="settings-row-label">{strings.settings.theme}</span>
          <Segmented value={theme} options={themeOptions} onChange={setTheme} />
        </div>
        <GlassToggle
          checked={transparency === "on"}
          label={strings.settings.transparency}
          description={strings.settings.transparencyHint}
          onChange={(checked) => setTransparency(checked ? "on" : "off")}
        />
        <GlassToggle
          checked={motion === "on"}
          label={strings.settings.motion}
          description={strings.settings.motionHint}
          onChange={(checked) => setMotion(checked ? "on" : "off")}
        />
        <GlassToggle
          checked={textScale === "large"}
          label={strings.settings.largeText}
          description={strings.settings.largeTextHint}
          onChange={(checked) => setTextScale(checked ? "large" : "normal")}
        />
        <div className="settings-note">
          {theme === "light" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          <span>{strings.settings.subtitle}</span>
        </div>
      </GlassPanel>

      <GlassPanel className="settings-section">
        <h2 className="title-3">
          <Download size={18} strokeWidth={1.9} aria-hidden="true" /> {strings.pwa.title}
        </h2>
        {installed ? (
          <div className="settings-row">
            <span className="settings-row-label">
              {strings.pwa.installed}
              <span className="settings-row-hint text-tertiary">{strings.pwa.installedHint}</span>
            </span>
            <CircleCheck size={20} strokeWidth={1.9} className="settings-ok" aria-hidden="true" />
          </div>
        ) : (
          <div className="settings-row">
            <span className="settings-row-label">
              {strings.pwa.install}
              <span className="settings-row-hint text-tertiary">
                {installAvailable ? strings.pwa.installHint : strings.pwa.unavailableHint}
              </span>
            </span>
            {installAvailable ? (
              <GlassButton variant="ghost" onClick={() => void installApp()}>
                {strings.pwa.installAction}
              </GlassButton>
            ) : null}
          </div>
        )}
        <GlassToggle
          checked={pushState === "on"}
          disabled={
            pushBusy || pushState === "unknown" || pushState === "blocked" || pushState === "unsupported" || (!pushReady && pushState !== "on")
          }
          label={strings.push.title}
          description={pushHint}
          onChange={(checked) => {
            if (checked) {
              void enablePush();
            } else {
              void disablePush();
            }
          }}
        />
        <div className="settings-note">
          {pushState === "on" ? <Bell size={15} aria-hidden="true" /> : <WifiOff size={15} aria-hidden="true" />}
          <span>{offline ? strings.pwa.offline : strings.pwa.offlineHint}</span>
        </div>
      </GlassPanel>

      <GlassPanel className="settings-section">
        <h2 className="title-3">
          <KeyRound size={18} strokeWidth={1.9} aria-hidden="true" /> {strings.settings.privacy}
        </h2>
        {settings === undefined ? (
          <p className="text-secondary">{strings.settings.privacyHint}</p>
        ) : (
          <>
            <PrivacyRow
              title={strings.settings.lastSeen}
              value={settings.lastSeenAudience}
              options={audiences(true)}
              disabled={savePrivacy.isPending}
              onChange={(value) => savePrivacy.mutate({ lastSeenAudience: value })}
            />
            <GlassToggle
              checked={settings.lastSeenFormat === "exact"}
              label={strings.settings.exactTime}
              description={strings.settings.exactTimeHint}
              disabled={savePrivacy.isPending}
              onChange={(checked) => savePrivacy.mutate({ lastSeenFormat: checked ? "exact" : "recent" })}
            />
            <GlassToggle
              checked={settings.lastSeenReciprocal}
              label={strings.settings.reciprocal}
              description={strings.settings.reciprocalHint}
              disabled={savePrivacy.isPending}
              onChange={(checked) => savePrivacy.mutate({ lastSeenReciprocal: checked })}
            />
            <PrivacyRow
              title={strings.settings.requests}
              value={settings.friendRequestsAudience}
              options={[
                { value: "all", label: strings.settings.everyone },
                { value: "nobody", label: strings.settings.nobody }
              ]}
              disabled={savePrivacy.isPending}
              onChange={(value) => savePrivacy.mutate({ friendRequestsAudience: value === "all" ? "all" : "nobody" })}
            />
            <PrivacyRow
              title={strings.settings.bioAudience}
              value={settings.bioAudience}
              options={audiences(true)}
              disabled={savePrivacy.isPending}
              onChange={(value) => savePrivacy.mutate({ bioAudience: value })}
            />
            <PrivacyRow
              title={strings.settings.bannerAudience}
              value={settings.bannerAudience}
              options={audiences(true)}
              disabled={savePrivacy.isPending}
              onChange={(value) => savePrivacy.mutate({ bannerAudience: value })}
            />
          </>
        )}
      </GlassPanel>

      <GlassPanel className="settings-section">
        <h2 className="title-3">
          <ShieldCheck size={18} strokeWidth={1.9} aria-hidden="true" /> {strings.settings.security}
        </h2>
        <div className="settings-row">
          <span className="settings-row-label">
            {strings.settings.twoFactor}
            <span className="settings-row-hint text-tertiary">
              {enabled ? strings.settings.twoFactorOn : strings.settings.twoFactorOff} · {strings.settings.twoFactorHint}
            </span>
          </span>
          {secret === null ? (
            enabled ? (
              <GlassButton variant="ghost" onClick={() => setSecret("")}>
                {strings.settings.disable}
              </GlassButton>
            ) : (
              <GlassButton variant="ghost" loading={setup.isPending} onClick={() => setup.mutate()}>
                {strings.settings.setup}
              </GlassButton>
            )
          ) : null}
        </div>
        {secret === null ? null : (
          <div className="two-factor-box">
            {secret.length > 0 ? (
              <>
                <p className="text-secondary">{strings.settings.secretHint}</p>
                <code className="two-factor-secret">{secret}</code>
                <GlassButton
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard.writeText(secret).then(() => toast.success(strings.settings.secretCopied));
                  }}
                >
                  {strings.settings.copySecret}
                </GlassButton>
              </>
            ) : null}
            <label className="settings-code-label" htmlFor="two-factor-code">
              {strings.settings.codeLabel}
            </label>
            <input
              id="two-factor-code"
              className="settings-code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <div className="settings-actions">
              {enabled ? (
                <GlassButton
                  variant="danger"
                  loading={disable.isPending}
                  disabled={code.length !== 6}
                  onClick={() => disable.mutate(code)}
                >
                  {strings.settings.disable}
                </GlassButton>
              ) : (
                <GlassButton
                  variant="primary"
                  loading={enable.isPending}
                  disabled={code.length !== 6}
                  onClick={() => enable.mutate(code)}
                >
                  {strings.settings.confirm}
                </GlassButton>
              )}
              <GlassButton variant="ghost" onClick={() => setSecret(null)}>
                {strings.common.cancel}
              </GlassButton>
            </div>
          </div>
        )}
        <div className="settings-row">
          <span className="settings-row-label">{strings.settings.sessions}</span>
          <GlassButton variant="ghost" onClick={() => void endAllSessions()}>
            {strings.settings.logoutAll}
          </GlassButton>
        </div>
      </GlassPanel>

      <GlassPanel className="settings-section">
        <h2 className="title-3">
          <LifeBuoy size={18} strokeWidth={1.9} aria-hidden="true" /> {strings.settings.help}
        </h2>
        <p className="text-secondary">{strings.settings.helpText}</p>
        <div className="settings-faq">
          {strings.settings.helpFaq.map((item) => (
            <details key={item.q} className="settings-faq-item">
              <summary>{item.q}</summary>
              <p className="text-secondary">{item.a}</p>
            </details>
          ))}
        </div>
        <div className="settings-actions">
          <GlassButton
            disabled={news.data === undefined || news.data === null}
            onClick={() => navigate(`${paths.chats}?c=${news.data?.id ?? ""}`)}
          >
            {strings.news.open}
          </GlassButton>
        </div>
      </GlassPanel>
    </div>
  );
};
