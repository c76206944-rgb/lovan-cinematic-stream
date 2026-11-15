import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { fallbackImage } from "@/data/titles";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src?: string | null;
  titleId: string;
};

/** Keeps catalogue cards readable when a remote poster URL expires or fails. */
export function PosterImage({ src, titleId, alt = "", ...props }: Props) {
  const fallback = fallbackImage(titleId);
  const [imageSrc, setImageSrc] = useState(src || fallback);

  useEffect(() => {
    setImageSrc(src || fallback);
  }, [src, fallback]);

  return (
    <img
      {...props}
      src={imageSrc}
      alt={alt}
      onError={() => {
        if (imageSrc !== fallback) setImageSrc(fallback);
      }}
    />
  );
}
