import type { PhotoSize } from "./cache";
import styles from "./photos.module.css";
import { usePhotoUrl } from "./usePhoto";

/**
 * A recipe photo (phase D2). Its box keeps the photo's shape while it loads, so the page doesn't
 * jump; if it can't be shown (offline and not kept here), the box says so quietly.
 */
export function PhotoImage({
  hash,
  size,
  width,
  height,
  alt,
  className,
  fit = "cover",
  framed = false,
  quickFirst = false,
}: {
  hash: string;
  size: PhotoSize;
  width: number;
  height: number;
  /** Empty for a photo that only decorates (the list's covers). */
  alt: string;
  className?: string | undefined;
  fit?: "cover" | "contain";
  /**
   * The class's frame sets the shape (the recipe page's cover): the box waiting for the photo
   * takes that frame, not the photo's own shape, so the page doesn't move when it loads (U29).
   */
  framed?: boolean;
  /**
   * Shows the small copy (always on this device) until the full photo is here (U34: the recipe
   * page's cover never waits empty), in the same frame, so nothing moves when it's swapped.
   */
  quickFirst?: boolean;
}) {
  const url = usePhotoUrl(hash, size);
  const quick = usePhotoUrl(quickFirst && size === "full" && !url ? hash : null, "thumb");
  const shape = framed ? undefined : { aspectRatio: `${width} / ${height}` };
  if (url === "failed") {
    return (
      <span
        className={`${styles.missing} ${className ?? ""}`}
        style={shape}
        role={alt ? "img" : undefined}
        aria-label={alt ? `${alt} (not available offline)` : undefined}
      >
        {alt ? "Photo not available offline" : null}
      </span>
    );
  }
  if (!url && quick && quick !== "failed") {
    return (
      <img
        src={quick}
        alt={alt}
        width={width}
        height={height}
        className={`${styles.image} ${fit === "contain" ? styles.contain : ""} ${className ?? ""}`}
        data-photo-quick=""
      />
    );
  }
  if (!url)
    return (
      <span
        className={`${styles.loading} ${className ?? ""}`}
        style={shape}
        aria-hidden="true"
        data-photo-loading=""
      />
    );
  return (
    <img
      src={url}
      alt={alt}
      width={width}
      height={height}
      className={`${styles.image} ${fit === "contain" ? styles.contain : ""} ${className ?? ""}`}
    />
  );
}
