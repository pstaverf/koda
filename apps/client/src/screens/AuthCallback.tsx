import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { refreshSession } from "../api/http.js";
import { KodaLogo } from "../components/KodaLogo.js";
import { Spinner } from "../components/Spinner.js";
import { paths } from "../routes.js";
import { asErrorCode, errorText, strings } from "../strings.js";
import { useSessionStore } from "../store/session.js";
import { toast } from "../store/toasts.js";

const nextTarget = (value: string | null): string => {
  if (value === null || !value.startsWith("/") || value.startsWith("//")) {
    return paths.chats;
  }
  return value;
};

export const AuthCallback = () => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(location.search);
    const failure = params.get("error");
    if (failure !== null) {
      const code = asErrorCode(failure);
      toast.error(code === undefined ? strings.oauth.failed : errorText(code));
      navigate(paths.login, { replace: true });
      return () => {
        active = false;
      };
    }
    const target = nextTarget(params.get("next"));
    void refreshSession().then((ok) => {
      if (!active) {
        return;
      }
      if (!ok) {
        toast.error(strings.oauth.failed);
        navigate(paths.login, { replace: true });
        return;
      }
      const user = useSessionStore.getState().user;
      navigate(user !== null && user.displayName === null ? paths.registerPhoto : target, { replace: true });
    });
    return () => {
      active = false;
    };
  }, [location.search, navigate]);

  return (
    <div className="screen-center" aria-busy="true">
      <KodaLogo size={56} />
      <p className="text-secondary">{strings.oauth.processing}</p>
      <Spinner size={24} label={strings.oauth.processing} />
    </div>
  );
};
