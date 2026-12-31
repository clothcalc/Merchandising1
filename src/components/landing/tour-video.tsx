'use client';

import { useState } from 'react';
import { Play } from 'lucide-react';

export function TourVideo() {
  const [playing, setPlaying] = useState(false);

  return (
    <div className="ld-video-shell">
      {playing ? (
        <video
          controls
          autoPlay
          playsInline
          preload="metadata"
          poster="/videos/how-to-add-inquiry-poster.jpg"
          aria-label="GMMS walkthrough: add an inquiry, edit it, and move it to Under Review"
        >
          <source src="/videos/how-to-add-inquiry-gmms.mp4" type="video/mp4" />
          Your browser cannot play this video. <a href="/videos/how-to-add-inquiry-gmms.mp4">Download the walkthrough</a>.
        </video>
      ) : (
        <>
          <img
            src="/videos/how-to-add-inquiry-poster.webp"
            alt="GMMS inquiry NL-2026-121 after editing quantity and target FOB, ready to move to Under Review"
            width={1920}
            height={1080}
            loading="lazy"
            decoding="async"
          />
          <button
            type="button"
            className="ld-video-cover"
            onClick={() => setPlaying(true)}
            aria-label="Play the 1 minute 36 second GMMS inquiry walkthrough"
          >
            <span className="ld-play-btn" aria-hidden="true">
              <Play className="ml-1 h-8 w-8 fill-current" strokeWidth={0} />
            </span>
          </button>
        </>
      )}
    </div>
  );
}
