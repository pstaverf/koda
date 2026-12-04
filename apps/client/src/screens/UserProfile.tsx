import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, MessageCircle, UserMinus, UserPlus, X } from "lucide-react";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { openDm } from "../api/chats.js";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  removeFriend,
  sendFriendRequest
} from "../api/friends.js";
import { ApiError } from "../api/http.js";
import { fetchUserProfile } from "../api/profile.js";
import { Avatar } from "../components/Avatar.js";
import { Banner } from "../components/Banner.js";
import { GlassButton } from "../components/GlassButton.js";
import { GlassPanel } from "../components/GlassPanel.js";
import { Spinner } from "../components/Spinner.js";
import { paths } from "../routes.js";
import { errorText, strings, type ClientErrorCode } from "../strings.js";
import { useFriendsStore } from "../store/friends.js";
import { useProfileStore } from "../store/profile.js";
import { toast } from "../store/toasts.js";
import { useWsStore } from "../ws/store.js";

const hiddenBanner = { bannerUrl: null, bannerStyle: null };

const failureCode = (failure: Error): ClientErrorCode =>
  failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR";

const FriendActions = ({ relation, publicId }: { relation: string; publicId: string }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const action = useMutation({
    mutationFn: (input: { run: () => Promise<unknown>; message: string }) => input.run(),
    onSuccess: async (_result, input) => {
      toast.success(input.message);
      await queryClient.invalidateQueries({ queryKey: ["users", publicId] });
      await useFriendsStore.getState().load().catch(() => undefined);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const openChat = useMutation({
    mutationFn: () => openDm(publicId),
    onSuccess: (conversation) => navigate(`/chats?c=${encodeURIComponent(conversation.id)}`),
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  if (relation === "friends") {
    return (
      <div className="profile-actions">
        <GlassButton variant="primary" icon={MessageCircle} loading={openChat.isPending} onClick={() => openChat.mutate()}>
          {strings.user.message}
        </GlassButton>
        <GlassButton
          variant="ghost"
          icon={UserMinus}
          loading={action.isPending}
          onClick={() =>
            action.mutate({ run: () => removeFriend(publicId), message: strings.friends.removed })
          }
        >
          {strings.user.removeFriend}
        </GlassButton>
      </div>
    );
  }
  if (relation === "incoming") {
    return (
      <div className="profile-actions">
        <GlassButton
          variant="primary"
          icon={Check}
          loading={action.isPending}
          onClick={() => action.mutate({ run: () => acceptFriendRequest(publicId), message: strings.friends.accepted })}
        >
          {strings.user.accept}
        </GlassButton>
        <GlassButton
          variant="ghost"
          icon={X}
          onClick={() => action.mutate({ run: () => declineFriendRequest(publicId), message: strings.friends.declined })}
        >
          {strings.user.decline}
        </GlassButton>
      </div>
    );
  }
  if (relation === "outgoing") {
    return (
      <div className="profile-actions">
        <GlassButton
          variant="ghost"
          icon={X}
          loading={action.isPending}
          onClick={() => action.mutate({ run: () => cancelFriendRequest(publicId), message: strings.friends.cancelled })}
        >
          {strings.user.cancel}
        </GlassButton>
      </div>
    );
  }
  return (
    <div className="profile-actions">
      <GlassButton
        variant="primary"
        icon={UserPlus}
        loading={action.isPending}
        onClick={() => action.mutate({ run: () => sendFriendRequest(publicId), message: strings.user.friendRequestSent })}
      >
        {strings.user.addFriend}
      </GlassButton>
    </div>
  );
};

export const UserProfile = () => {
  const navigate = useNavigate();
  const params = useParams();
  const publicId = params["publicId"] ?? "";
  const setViewed = useProfileStore((state) => state.setViewed);
  const view = useProfileStore((state) => state.viewed[publicId]);
  const query = useQuery({
    queryKey: ["users", publicId],
    queryFn: () => fetchUserProfile(publicId),
    enabled: publicId.length > 0
  });

  useEffect(() => {
    if (query.data !== undefined) {
      setViewed(query.data);
      useWsStore.getState().watch([query.data.user.id]);
    }
  }, [query.data, setViewed]);

  if (query.isError) {
    return (
      <GlassPanel variant="strong" className="profile-view">
        <h1 className="title-3">{strings.user.notFound}</h1>
        <p className="text-secondary">
          {errorText(query.error instanceof ApiError ? query.error.code : "NOT_FOUND")}
        </p>
        <GlassButton variant="primary" onClick={() => navigate(paths.friends)}>
          {strings.user.toFriends}
        </GlassButton>
      </GlassPanel>
    );
  }

  const data = query.data ?? view ?? null;

  if (data === null) {
    return (
      <div className="screen-center">
        <Spinner size={24} label={strings.common.loading} />
      </div>
    );
  }

  const online = data.presence.status === "online";
  const presenceText = online
    ? strings.user.online
    : data.presence.lastSeen.hidden
      ? strings.user.lastSeenHidden
      : (data.presence.lastSeen.text ?? strings.user.offline);

  return (
    <div className="page">
      <GlassButton variant="ghost" icon={ArrowLeft} onClick={() => navigate(-1)}>
        {strings.common.back}
      </GlassButton>
      <section className="profile-card glass-flat">
        <Banner user={data.bannerVisible ? data.user : hiddenBanner} height={160} />
        <div className="profile-card-body">
          <Avatar
            name={data.user.displayName}
            publicId={data.user.publicId}
            url={data.user.avatarUrl}
            size={96}
            online={online}
            className="profile-avatar"
          />
          <div className="profile-card-text">
            <h1 className="title-2">{data.user.displayName ?? data.user.publicId}</h1>
            <span className="text-tertiary text-mono">{data.user.publicId}</span>
          </div>
        </div>
      </section>
      <GlassPanel className="profile-view">
        <p className="profile-status">
          <span className={["status-dot", online ? "is-online" : null].filter(Boolean).join(" ")} />
          {presenceText}
        </p>
        {data.blockedByMe ? (
          <p className="profile-note">{strings.user.blocked}</p>
        ) : data.bioVisible ? (
          data.user.bio === null ? null : <p>{data.user.bio}</p>
        ) : (
          <p className="text-tertiary">{strings.user.bioHidden}</p>
        )}
        <p className="text-secondary">{strings.user.relations[data.relation]}</p>
        {data.blockedByMe ? null : <FriendActions relation={data.relation} publicId={data.user.publicId} />}
      </GlassPanel>
    </div>
  );
};
