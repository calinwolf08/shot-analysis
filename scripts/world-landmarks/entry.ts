/**
 * Browser side of scripts/extract-pro-poses.ts: MediaPipe pose extraction
 * with the app's settings — full model, VIDEO running mode, the app's
 * confidence thresholds, frames sampled at 30 fps by the shared
 * video-element provider — except that up to `numPoses` people are returned
 * per frame. Pro clips often have a coach or rebounder in the picture, and a
 * single-person tracker can latch onto them for whole shots; the node side
 * picks the shooter's track from the candidates.
 */
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { createVideoElementProvider } from "../../src/providers/video-element";

interface Landmark {
  x: number;
  y: number;
  z?: number;
  visibility: number;
}

async function extract(
  videoUrl: string,
  opts: { fps: number; numPoses: number; mode: "VIDEO" | "IMAGE" },
): Promise<unknown> {
  const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
  const landmarker = await PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "/mediapipe/pose_landmarker_full.task",
      delegate: "CPU",
    },
    runningMode: opts.mode,
    numPoses: opts.numPoses,
    // The app's defaults (src/pose/mediapipe-browser.ts).
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
  });
  const blob = await (await fetch(videoUrl)).blob();
  const provider = await createVideoElementProvider(blob, { fps: opts.fps });
  const total = provider.getTotalFrames();
  const frames: {
    frameIndex: number;
    timestamp: number;
    candidates: Landmark[][]; world: Landmark[][];
  }[] = [];
  let frame = await provider.getNextFrame();
  while (frame !== null) {
    let candidates: Landmark[][] = [];
    let world: Landmark[][] = [];
    try {
      const r =
        opts.mode === "VIDEO"
          ? landmarker.detectForVideo(frame.canvas!, frame.timestamp)
          : landmarker.detect(frame.canvas!);
      candidates = (r.landmarks ?? []).map((pose) =>
        pose.map((l) => ({
          x: l.x,
          y: l.y,
          z: l.z,
          visibility: l.visibility ?? 0,
        })),
      );
      world = (r.worldLandmarks ?? []).map((pose) => pose.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 0 })));
    } catch {
      /* no pose */
    }
    frames.push({
      frameIndex: frame.frameIndex,
      timestamp: frame.timestamp,
      candidates,
      world,
    });
    (window as unknown as { progress: number }).progress = frames.length;
    frame = await provider.getNextFrame();
  }
  const meta = provider.getMetadata();
  provider.dispose();
  landmarker.close();
  return {
    fps: provider.getFps(),
    totalFrames: total,
    width: meta.width,
    height: meta.height,
    frames,
  };
}

(window as unknown as { extract: typeof extract }).extract = extract;
