import { useLayoutEffect, useRef } from "react";

/*
 * A picture the learner chose, drawn from its file. Its address goes straight
 * on the image and is freed with it: when another file takes its place, or
 * when it is no longer shown.
 */
export function FileImage({ file, alt, className }) {
  const imageRef = useRef(null);
  useLayoutEffect(() => {
    const url = URL.createObjectURL(file);
    imageRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={imageRef} alt={alt} className={className} />;
}
