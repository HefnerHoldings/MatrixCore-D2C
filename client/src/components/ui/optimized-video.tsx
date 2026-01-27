import { useState, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";

interface OptimizedVideoProps extends React.VideoHTMLAttributes<HTMLVideoElement> {
  src: string;
  poster?: string;
  priority?: boolean;
  onVideoLoad?: () => void;
}

export function OptimizedVideo({
  src,
  poster,
  priority = false,
  className,
  onVideoLoad,
  ...props
}: OptimizedVideoProps) {
  const [isInView, setIsInView] = useState(priority);
  const [isLoaded, setIsLoaded] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (priority) {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      {
        rootMargin: "100px",
        threshold: 0,
      }
    );

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => observer.disconnect();
  }, [priority]);

  useEffect(() => {
    if (isInView && videoRef.current) {
      videoRef.current.load();
      if (props.autoPlay) {
        videoRef.current.play().catch(() => {});
      }
    }
  }, [isInView, props.autoPlay]);

  const handleLoadedData = () => {
    setIsLoaded(true);
    onVideoLoad?.();
  };

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      {isInView ? (
        <video
          ref={videoRef}
          poster={poster}
          preload={priority ? "metadata" : "none"}
          onLoadedData={handleLoadedData}
          className={cn(
            "w-full h-full object-cover transition-opacity duration-500",
            isLoaded ? "opacity-100" : "opacity-0"
          )}
          {...props}
        >
          <source src={src} type="video/mp4" />
        </video>
      ) : poster ? (
        <img
          src={poster}
          alt=""
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="w-full h-full bg-stone-800 animate-pulse" />
      )}
    </div>
  );
}

export function BackgroundVideo({
  src,
  poster,
  className,
  children,
  overlayClassName,
}: {
  src: string;
  poster?: string;
  className?: string;
  children?: React.ReactNode;
  overlayClassName?: string;
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  }, []);

  return (
    <div className={cn("relative overflow-hidden", className)}>
      {poster && !isLoaded && (
        <img
          src={poster}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        poster={poster}
        onLoadedData={() => setIsLoaded(true)}
        className={cn(
          "absolute inset-0 w-full h-full object-cover transition-opacity duration-700",
          isLoaded ? "opacity-100" : "opacity-0"
        )}
      >
        <source src={src} type="video/mp4" />
      </video>
      {overlayClassName && <div className={cn("absolute inset-0", overlayClassName)} />}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
