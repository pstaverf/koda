import type { BannerStyle, PublicUser } from "@koda/shared/profile";

type BannerProps = {
  user: Pick<PublicUser, "bannerUrl" | "bannerStyle">;
  height?: number;
  rounded?: boolean;
};

const fallbackGradient = "linear-gradient(135deg, #2c2c34 0%, #1a1a20 55%, #101014 100%)";

export const bannerBackground = (style: BannerStyle): string => {
  if (style === null || style.type === "image") {
    return fallbackGradient;
  }
  if (style.type === "color") {
    return style.value;
  }
  return `linear-gradient(${style.angle}deg, ${style.from}, ${style.to})`;
};

export const Banner = ({ user, height = 180, rounded = false }: BannerProps) => {
  const background = user.bannerUrl === null ? bannerBackground(user.bannerStyle) : undefined;
  return (
    <div
      className={["banner", rounded ? "is-rounded" : null].filter(Boolean).join(" ")}
      style={{ height: `${height}px`, background }}
    >
      {user.bannerUrl === null ? null : (
        <img
          src={user.bannerUrl}
          alt=""
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      )}
    </div>
  );
};
