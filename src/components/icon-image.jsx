import Image from "next/image";
import { useState } from "react";

const dashboardIcons = "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons";
const selfHostedIcons = "https://cdn.jsdelivr.net/gh/selfhst/icons@main";
const dashboardIconPath =
  /^https?:\/\/(?:cdn\.jsdelivr\.net\/gh\/homarr-labs\/dashboard-icons(?:@main)?|raw\.githubusercontent\.com\/homarr-labs\/dashboard-icons\/main)\/(png|svg|webp)\/([a-z0-9][a-z0-9_.-]*)\.\1(?:[?#].*)?$/i;

export function dashboardIconURL(icon) {
  const extension = icon.match(/\.(svg|webp|png)$/)?.[1] || "png";
  const name = icon.replace(/\.(svg|webp|png)$/, "");
  return `${dashboardIcons}/${extension}/${name}.${extension}`;
}

function RetryableIcon({ as: ImageComponent, sources, ...props }) {
  const [index, setIndex] = useState(0);
  const src = sources[index];

  return (
    <ImageComponent
      {...props}
      key={src}
      src={src}
      onError={
        index < sources.length - 1 ? () => setIndex((current) => (current === index ? index + 1 : current)) : undefined
      }
    />
  );
}

export default function IconImage({ as: ImageComponent = Image, src, ...props }) {
  const match = dashboardIconPath.exec(src);
  if (!match) return <ImageComponent {...props} src={src} />;

  const [, format, name] = match;
  const extension = format.toLowerCase();
  const sources = [src, `${selfHostedIcons}/${extension}/${name}.${extension}`];
  if (extension !== "png") sources.push(`${selfHostedIcons}/png/${name}.png`);

  return <RetryableIcon {...props} key={src} as={ImageComponent} sources={sources} />;
}
