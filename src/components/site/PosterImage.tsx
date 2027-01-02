import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { fallbackImage } from "@/data/titles";
import { posterUrl, nextPosterSource } from "@/lib/poster-url";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src?: string | null;
  titleId: string;
};

/** Keeps catalogue cards readable when a remote poster URL expires or fails. */
export function PosterImage({ src, titleId, alt = "", ...props }: Props) {
  const fallback = fallbackImage(titleId);
  const recovery = posterUrl(null, titleId);
  const [imageSrc, setImageSrc] = useState(src || recovery);

  useEffect(() => {
    setImageSrc(src || recovery);
  }, [src, recovery]);

  return (
    <img
      {...props}
      src={imageSrc}
      alt={alt}
      onError={() => {
        setImageSrc(nextPosterSource(imageSrc, recovery, fallback));
      }}
    />
  );
}
