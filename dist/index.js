/**
 * Basketball Shot Form Analysis Module
 *
 * A TypeScript module that uses MediaPipe pose detection to analyze
 * basketball shooting form from video input.
 */
export { LANDMARK_INDICES, TOTAL_LANDMARKS } from "./types";
export { validateConfig, safeValidateConfig, createConfig, createDefaultConfig, getHandednessMapping, DEFAULT_CONFIG, analysisConfigSchema, shootingHandSchema, timingUnitSchema, formProfileSchema, metricTargetSchema, metricPrioritySchema, numericRangeSchema, } from "./config";
// Utility exports
export { 
// Geometry utilities
calculateAngle, calculateDistance, calculateDistance2D, 
// Coordinate normalization utilities
normalizeToBodyScale, calculateRelativePosition, 
// Smoothing utilities
movingAverage, movingAveragePoint3D, smoothLandmarkSequence, } from "./utils";
export { 
// Video file provider (Node.js)
VideoFileProvider, createVideoFileProvider, VideoFileNotFoundError, VideoFileCorruptedError, UnsupportedVideoFormatError, 
// Media stream provider (browser)
MediaStreamProvider, createMediaStreamProvider, MediaStreamEndedError, MediaStreamInactiveError, NoVideoTrackError, 
// Video element provider (browser - for file uploads)
VideoElementProvider, createVideoElementProvider, VideoLoadError, 
// Shared errors
InvalidFpsError, } from "./providers";
export { ShotAnalyzer, createShotAnalyzer, ShotAnalyzerNotInitializedError, ShotAnalyzerAlreadyInitializedError, } from "./analyzer";
export { createEmptyMetricValue, createEmptyShotAnalysis, createEmptyVideoMetadata, createEmptyAnalysisResult, isSuccessfulMetricResult, getAverageMetricConfidence, filterMetricsByConfidence, } from "./metrics/types";
export { DEFAULT_FEEDBACK_MESSAGES, createEmptyComparisonSummary, createEmptyProfileComparison, isNumericTarget, isCategoricalTarget, getFeedbackMessage, } from "./profiles/types";
export { ProfileRegistry, getProfileRegistry } from "./profiles/registry";
export { ProfileComparisonEngine, } from "./profiles/comparison";
// Built-in profiles
export { youthFundamentalsProfile, highSchoolProfile, proFormProfile, builtInProfiles, allBuiltInProfiles, getBuiltInProfile, } from "./profiles";
// Detection types exports
export { ShotPhase as DetectionShotPhase, SHOT_PHASES, TOTAL_SHOT_PHASES, } from "./detection/types";
// Detection pipeline exports (public API for consumers that drive the
// pipeline directly, e.g. replaying recorded pose sequences)
export { ShotDetector, createShotDetector, } from "./detection";
export { detectOrientation } from "./detection/pose-shot-detector";
// Metrics pipeline exports
export { MetricOrchestrator, createShootingArmCalculators, createGuideArmCalculators, createBallMetricCalculators, createLowerBodyCalculators, createPostureCalculators, createTimingCalculators, } from "./metrics";
// Recorded pose-sequence (fixture) types + schema, for replay consumers
export { poseDataSchema, frameSchema } from "./testing/types";
// Pose detector factory (used by the app's analysis worker with
// locally-hosted assets)
export { createPoseDetector, } from "./pose/factory";
// v2 metrics (Sequencing / Structure overhaul) — extraction + measurement types
export { extractShotMetrics, metricsForShot, keyframeFramesFromPoseData, computeSequencing, computeStructure, } from "./metrics/v2";
export { detectKeyframesFromFrames, poseLandmarksToFrames, } from "./detection/keyframe-phases";
export { deriveThresholds } from "./metrics/v2";
export { scoreShot } from "./scoring/v2";
// v2 flattening + id helpers — the flat `{ id, value, reliable }` shape that
// thresholds and the live deviation targets are keyed by.
export { flattenMetrics, categoryOf, labelFor, categoryLabel, } from "./metrics/v2";
// v3 (in progress): aspect-correct signals + sub-frame events / phase windows.
export { computeSignals, detectEvents, phaseWindows, frameAt, timeAt, LABEL_FOR_EVENT, EVENT_PAD_BEFORE, EVENT_PAD_AFTER, isClippedStartLabel, computeShotMetricsV3, metricsFromSignals, flattenMetricsV3, METRICS_V3_SCHEMA_VERSION, DEFAULT_WORDING, wordingFor, buildTargetsV3, effectiveBand, scoreValue, NEGLIGIBLE_SCORE, LIVE_TARGETS_V3_VERSION, labeledEventFrames, sampleAt, overrideEvents, estimateCameraAngle, widthRatios, DEFAULT_FRONTAL, OPEN_DISAGREEMENT, estimateProportions, } from "./metrics/v3";
// Keyframe checks (docs/keyframe-review-plan.md): positions at six keyframes.
export { KEYFRAMES, CHECKS, BODY_PARTS, CHECK_DEFS, KEYFRAME_NAME, SHOWN_KEYFRAMES, KEYFRAME_LEAD_IN, BODY_PART_NAME, ALL_CHECK_KEYS, checkKey, checkKind, STANDARD_CHECK_KEYS, parseCheckKey, computeShotKeyframes, keyframesFromSignals, keyframeSamples, riseMoment, ballPathAt, resampleUniform, KEYFRAME_SCHEMA_VERSION, KEYFRAME_JOINTS, RISE_HEIGHT, BALL_MOVING_SPEED, ballWaitMs, ballWaitSplit, ballRiseSpeed, legsState, LEGS_RISING, LEGS_STRAIGHT, RISING_WEIGHT, TURNAROUND_MS, buildKeyframeTargets, scoreCheck, KEYFRAME_TARGETS_VERSION, MIN_RAMP, applyCoachTargets, releaseHandsMin, } from "./metrics/keyframes";
// Sequencing checks (docs/feedback-v2-plan.md): hand events vs leg events.
export { SEQUENCING_CHECKS, SEQUENCING_DEFS, TOGETHER_MS, HOLD_MS, BOTTOM_MS, DRIVE_MS, computeShotSequencing, sequencingFromSignals, scoreSequencingCheck, checkSequencingZones, zoneValue, ballArrival, legDriveAt, legDrive, legHeightAt, hipsLowest, legHeightSeries, shotSpanMs, SLOWDOWN_FRACTION, RED_SCORE, } from "./metrics/sequencing";
// Faults (docs/feedback-v2-plan.md, Form changes): amounts and thresholds.
export { FAULTS, faultMeasures, faultFails, checkFaultThresholds, } from "./metrics/faults";
// Camera view check (docs/feedback-v2-plan.md, Camera view).
export { MAX_VIEW_ANGLE, NEAR_ARM_MARGIN, VIEW_WINDOW_S, checkSideOnView, viewWindow, } from "./metrics/view";
//# sourceMappingURL=index.js.map